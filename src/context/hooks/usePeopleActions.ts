import React from 'react';
import {
  BulkCreateMemberRowResult,
  bulkCreateInvitedMembers,
  createInvitedMember,
} from '../../lib/adminMemberService';
import { dbService } from '../../lib/dbService';
import { validateMemberEmail } from '../../lib/memberEmail';
import { PERMISSIONS } from '../../lib/permissions';
import { realtimeSync } from '../../lib/realtimeSync';
import {
  Applicant,
  GroupId,
  SecurityAuditLog,
  SiteContent,
  SplitOverride,
  User,
  UserRole,
  UserRoleTier,
  UserStatus,
} from '../../types';
import { newClientId } from '../contextUtils';
import type { ShowToastFn } from './useToast';

interface UsePeopleActionsParams {
  users: User[];
  setUsers: React.Dispatch<React.SetStateAction<User[]>>;
  applicants: Applicant[];
  setApplicants: React.Dispatch<React.SetStateAction<Applicant[]>>;
  setAuditLogs: React.Dispatch<React.SetStateAction<SecurityAuditLog[]>>;
  currentUser: User | null;
  setCurrentUser: React.Dispatch<React.SetStateAction<User | null>>;
  currentTier: UserRoleTier;
  isPreviewMode: boolean;
  requestPasswordReset: (email: string) => Promise<{ success: boolean; message: string }>;
  commitSiteContent: (change: (prev: SiteContent) => SiteContent) => SiteContent | null;
  persistSiteContent: (content: SiteContent) => boolean;
  showToast: ShowToastFn;
}

export function usePeopleActions({
  users,
  setUsers,
  applicants,
  setApplicants,
  setAuditLogs,
  currentUser,
  setCurrentUser,
  currentTier,
  isPreviewMode,
  requestPasswordReset,
  commitSiteContent,
  persistSiteContent,
  showToast,
}: UsePeopleActionsParams) {
  // LOGIC-005: record audit log with DB-generated UUID primary key.
  const recordAuditLog = (entry: Omit<SecurityAuditLog, 'id' | 'timestamp'>) => {
    const timestamp = new Date().toISOString();
    const tempId = newClientId('audit-tmp');
    const optimistic: SecurityAuditLog = { id: tempId, timestamp, ...entry };
    setAuditLogs((prev) => [optimistic, ...prev]);
    dbService.insertAuditLog({ timestamp, ...entry }).then((res) => {
      if (res.success && res.log) {
        setAuditLogs((prev) => prev.map((a) => (a.id === tempId ? res.log! : a)));
      }
    });
  };

  const createUserAccount = async (
    userData: Omit<User, 'id' | 'completedProjectsCount' | 'totalEarnings' | 'rating' | 'statusHistory' | 'notes' | 'documents'>
  ): Promise<{ success: boolean; newUser?: User; error?: string }> => {
    if (!currentUser || (!PERMISSIONS.canCreateUserAccount(currentTier) && currentUser.role !== 'management')) {
      return { success: false, error: 'Access Denied: Only CEO Master or Management authority can create user accounts.' };
    }
    if (isPreviewMode) {
      return { success: false, error: 'Disabled in UI Preview Mode (read-only backend).' };
    }

    const emailCheck = validateMemberEmail(userData.email || '');
    if (!emailCheck.valid) {
      return { success: false, error: emailCheck.error };
    }

    const res = await createInvitedMember({
      name: userData.name,
      email: emailCheck.email,
      role: userData.role,
      roleTier: userData.roleTier,
      groupId: userData.groupId,
      title: userData.title,
      phone: userData.phone,
      bio: userData.bio,
      specialties: userData.specialties,
      avatarUrl: userData.avatarUrl,
      status: userData.status,
      joinYear: userData.joinYear,
    });

    if (!res.success || !res.user) {
      return { success: false, error: res.error || 'Failed to invite member.' };
    }

    const createdUser = res.user;
    setUsers((prev) => {
      const nextUsers = [createdUser, ...prev];
      realtimeSync.broadcast('USERS_UPDATED', nextUsers);
      return nextUsers;
    });

    showToast(`Invitation sent to ${createdUser.email} (${createdUser.memberId}).`, 'success', 'Member Invited');
    return { success: true, newUser: createdUser };
  };

  const deleteUserAccount = (
    targetUserId: string,
    reason: string = 'Account removed by Management'
  ): { success: boolean; error?: string } => {
    if (!currentUser || (!PERMISSIONS.canDeleteUserAccount(currentTier) && currentUser.role !== 'management')) {
      return { success: false, error: 'Access Denied: Only CEO Master or Management authority can remove user accounts.' };
    }

    const targetUser = users.find((u) => u.id === targetUserId);
    if (!targetUser) return { success: false, error: 'User not found.' };

    if (targetUser.id === currentUser.id) {
      return { success: false, error: 'Cannot remove the active logged-in master administrator account.' };
    }

    setUsers((prev) => prev.filter((u) => u.id !== targetUserId));
    realtimeSync.broadcast('USERS_UPDATED', users.filter((u) => u.id !== targetUserId));
    dbService.deleteUser(targetUserId);

    const targetName = targetUser.name.toLowerCase().trim();
    const updatedSiteContent = commitSiteContent((prev) => {
      const team = prev.teamMembers || [];
      const updatedTeamMembers = team.filter(
        (tm) => tm.id !== targetUserId && tm.name.toLowerCase().trim() !== targetName
      );
      return updatedTeamMembers.length === team.length ? prev : { ...prev, teamMembers: updatedTeamMembers };
    });
    if (updatedSiteContent && persistSiteContent(updatedSiteContent)) {
      realtimeSync.broadcast('CMS_UPDATED', updatedSiteContent);
    }

    recordAuditLog({
      actorId: currentUser.id,
      actorName: currentUser.name,
      actorRole: currentTier,
      action: 'ACCOUNT_SUSPENDED',
      targetId: targetUser.id,
      targetName: targetUser.name,
      details: `Permanently removed account for ${targetUser.name} (${targetUser.memberId}). Reason: ${reason}`,
    });

    showToast(`Removed member ${targetUser.name} from the platform database.`, 'success', 'Member Deleted');
    return { success: true };
  };

  const resetUserPasswordByCeo = async (targetUserId: string): Promise<{ success: boolean; error?: string }> => {
    if (!currentUser || !PERMISSIONS.canResetAnyPassword(currentTier)) {
      return { success: false, error: 'Access Denied: Only CEO Master authority can reset user credentials.' };
    }

    const targetUser = users.find((u) => u.id === targetUserId);
    if (!targetUser) return { success: false, error: 'User not found.' };

    const emailCheck = validateMemberEmail(targetUser.email || '');
    if (!emailCheck.valid) {
      return { success: false, error: 'Member does not have a valid email address for password recovery.' };
    }

    const resetRes = await requestPasswordReset(emailCheck.email);
    if (!resetRes.success) {
      return { success: false, error: resetRes.message };
    }

    recordAuditLog({
      actorId: currentUser.id,
      actorName: currentUser.name,
      actorRole: currentTier,
      action: 'PASSWORD_RESET',
      targetId: targetUser.id,
      targetName: targetUser.name,
      details: `CEO dispatched Supabase password recovery email for ${targetUser.name} (${targetUser.memberId}).`,
    });

    return { success: true };
  };

  const toggleUserAccountStatus = (targetUserId: string, reason: string): { success: boolean; error?: string } => {
    if (!PERMISSIONS.canDistributeRoles(currentTier)) {
      return { success: false, error: 'Access Denied: Only CEO Master authority can alter user account status.' };
    }

    const targetUser = users.find((u) => u.id === targetUserId);
    if (!targetUser) return { success: false, error: 'User not found.' };

    const newStatus: UserStatus = targetUser.status === 'active' ? 'suspended' : 'active';
    const updatedUser: User = { ...targetUser, status: newStatus };
    setUsers((prev) => prev.map((u) => (u.id === targetUserId ? updatedUser : u)));
    dbService.updateUser(updatedUser);

    recordAuditLog({
      actorId: currentUser?.id || '',
      actorName: currentUser?.name || 'System',
      actorRole: currentTier,
      action: newStatus === 'suspended' ? 'ACCOUNT_SUSPENDED' : 'ROLE_MODIFIED',
      targetId: targetUser.id,
      targetName: targetUser.name,
      details: `Changed account status to ${newStatus}. Reason: ${reason}`,
    });

    return { success: true };
  };

  const setDelegatedPermissions = (targetUserId: string, permissions: string[]): { success: boolean; error?: string } => {
    if (!PERMISSIONS.canDistributeRoles(currentTier)) {
      return { success: false, error: 'Access Denied: Only CEO Master authority can assign delegated permissions.' };
    }

    const targetUser = users.find((u) => u.id === targetUserId);
    if (!targetUser) return { success: false, error: 'User not found.' };

    const updatedUser: User = { ...targetUser, delegatedPermissions: permissions };
    setUsers((prev) => prev.map((u) => (u.id === targetUserId ? updatedUser : u)));
    dbService.updateUser(updatedUser);

    recordAuditLog({
      actorId: currentUser?.id || '',
      actorName: currentUser?.name || 'System',
      actorRole: currentTier,
      action: 'PERMISSIONS_UPDATED',
      targetId: targetUserId,
      targetName: targetUser.name,
      details: `Delegated permissions updated: ${permissions.join(', ')}`,
    });

    return { success: true };
  };

  const updateUserProfile = async (
    userId: string,
    updates: Partial<User>
  ): Promise<{ success: boolean; error?: string }> => {
    let normalizedUpdates = updates;
    if (updates.email !== undefined) {
      const emailCheck = validateMemberEmail(updates.email);
      if (!emailCheck.valid) {
        return { success: false, error: emailCheck.error || 'Please enter a valid email address.' };
      }
      normalizedUpdates = { ...updates, email: emailCheck.email };
    }

    const base = users.find((u) => u.id === userId) || (currentUser?.id === userId ? currentUser : undefined);

    setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, ...normalizedUpdates } : u)));
    realtimeSync.broadcast('USERS_UPDATED', users.map((u) => (u.id === userId ? { ...u, ...normalizedUpdates } : u)));

    if (currentUser && currentUser.id === userId) {
      setCurrentUser((prev) => (prev ? { ...prev, ...normalizedUpdates } : null));
    }

    realtimeSync.broadcast('PROFILE_UPDATED', { userId, updates: normalizedUpdates });

    if (!base) return { success: false, error: 'User not found.' };
    const isAdmin = currentTier === 'ceo' || currentTier === 'manager' || currentUser?.role === 'management';
    if (!isAdmin) {
      return dbService.updateOwnProfile(userId, normalizedUpdates);
    }
    return dbService.updateUser({ ...base, ...normalizedUpdates });
  };

  const saveUserChange = (userId: string, change: (u: User) => User) => {
    const current = users.find((u) => u.id === userId);
    if (!current) return;
    const updated = change(current);
    setUsers((prev) => prev.map((u) => (u.id === userId ? updated : u)));
    dbService.updateUser(updated);
  };

  const changeUserStatus = (userId: string, newStatus: UserStatus, reason: string, changedBy: string) => {
    saveUserChange(userId, (u) => {
      const log = {
        timestamp: new Date().toISOString(),
        from: u.status,
        to: newStatus,
        reason,
        changedBy,
      };
      return {
        ...u,
        status: newStatus,
        statusHistory: [log, ...(u.statusHistory || [])],
      };
    });
  };

  const addUserNote = (userId: string, text: string, authorId: string, authorName: string) => {
    const newNote = { id: newClientId('note'), timestamp: new Date().toISOString(), authorId, authorName, text };
    saveUserChange(userId, (u) => ({ ...u, notes: [newNote, ...(u.notes || [])] }));
  };

  const deleteUserNote = (userId: string, noteId: string) => {
    saveUserChange(userId, (u) => ({ ...u, notes: (u.notes || []).filter((n) => n.id !== noteId) }));
  };

  const setUserSplitOverride = (userId: string, splitOverride?: SplitOverride) => {
    saveUserChange(userId, (u) => ({ ...u, splitOverride }));
  };

  const reassignUserSquad = (userId: string, newGroupId?: GroupId) => {
    saveUserChange(userId, (u) => ({ ...u, groupId: newGroupId }));
  };

  const changeUserRole = (userId: string, newRole: UserRole) => {
    const newTier: UserRoleTier =
      newRole === 'management' ? 'manager' : newRole === 'group_leader' ? 'group_leader' : 'member';
    saveUserChange(userId, (u) => ({ ...u, role: newRole, roleTier: newTier }));
  };

  const updateUserRoleWithAuth = (
    targetUserId: string,
    newRoleTier: UserRoleTier,
    reason: string
  ): { success: boolean; error?: string } => {
    if (!PERMISSIONS.canDistributeRoles(currentTier)) {
      return { success: false, error: 'Access Denied: Only Executive CEO authority can distribute roles.' };
    }

    const targetUser = users.find((u) => u.id === targetUserId);
    if (!targetUser) return { success: false, error: 'User not found.' };

    const mappedRole: UserRole =
      newRoleTier === 'ceo' || newRoleTier === 'manager'
        ? 'management'
        : newRoleTier === 'group_leader'
        ? 'group_leader'
        : 'freelancer';

    saveUserChange(targetUserId, (u) => ({ ...u, roleTier: newRoleTier, role: mappedRole }));

    recordAuditLog({
      actorId: currentUser?.id || '',
      actorName: currentUser?.name || 'System',
      actorRole: currentTier,
      action: 'ROLE_MODIFIED',
      targetId: targetUser.id,
      targetName: targetUser.name,
      details: `Changed role tier from ${targetUser.roleTier || targetUser.role} to ${newRoleTier}. Reason: ${reason}`,
    });

    return { success: true };
  };

  const updateUserSquadWithAuth = (targetUserId: string, newGroupId?: GroupId): { success: boolean; error?: string } => {
    if (!PERMISSIONS.canReassignSquad(currentTier)) {
      return { success: false, error: 'Access Denied: Only Executive CEO authority can reassign squads.' };
    }

    const targetUser = users.find((u) => u.id === targetUserId);
    if (!targetUser) return { success: false, error: 'User not found.' };

    saveUserChange(targetUserId, (u) => ({ ...u, groupId: newGroupId }));

    recordAuditLog({
      actorId: currentUser?.id || '',
      actorName: currentUser?.name || 'System',
      actorRole: currentTier,
      action: 'SQUAD_REASSIGNED',
      targetId: targetUser.id,
      targetName: targetUser.name,
      details: `Reassigned squad to ${newGroupId || 'None'}.`,
    });

    return { success: true };
  };

  const quickInviteUser = async (
    userData: Omit<User, 'id' | 'completedProjectsCount' | 'totalEarnings' | 'rating' | 'statusHistory' | 'notes' | 'documents'>
  ): Promise<{ success: boolean; newUser?: User; error?: string }> => {
    return createUserAccount(userData);
  };

  const bulkImportMembers = async (
    importedRows: Partial<User>[]
  ): Promise<{
    count: number;
    skippedCount: number;
    newUsers: User[];
    results: BulkCreateMemberRowResult[];
    error?: string;
  }> => {
    if (!currentUser || (!PERMISSIONS.canCreateUserAccount(currentTier) && currentUser.role !== 'management')) {
      return {
        count: 0,
        skippedCount: importedRows.length,
        newUsers: [],
        results: [],
        error: 'Access Denied: Only CEO Master or Management authority can import members.',
      };
    }
    if (isPreviewMode) {
      return {
        count: 0,
        skippedCount: importedRows.length,
        newUsers: [],
        results: [],
        error: 'Disabled in UI Preview Mode (read-only backend).',
      };
    }

    const payload = importedRows.map((row) => ({
      name: row.name || '',
      email: row.email || '',
      role: row.role,
      roleTier: row.roleTier,
      groupId: row.groupId || 'tech',
      title: row.title || 'Domain Specialist',
      phone: row.phone || '',
      avatarUrl: row.avatarUrl || '',
      specialties: row.specialties || ['Digital Delivery'],
      joinYear: row.joinYear || new Date().getFullYear(),
      status: row.status || 'active',
    }));

    const res = await bulkCreateInvitedMembers(payload);
    if (!res.success) {
      return {
        count: 0,
        skippedCount: importedRows.length,
        newUsers: [],
        results: res.results,
        error: res.error || 'Bulk import failed.',
      };
    }

    if (res.created.length > 0) {
      setUsers((prev) => {
        const nextUsers = [...res.created, ...prev];
        realtimeSync.broadcast('USERS_UPDATED', nextUsers);
        return nextUsers;
      });
    }

    return {
      count: res.createdCount,
      skippedCount: res.skippedCount,
      newUsers: res.created,
      results: res.results,
    };
  };

  const sendBatchCredentials = (): { count: number; memberNames: string[] } => {
    const pendingMembers = users.filter((u) => u.credentialsSentAt === null || u.credentialsSentAt === undefined);
    const timestamp = new Date().toISOString();
    const names = pendingMembers.map((u) => `${u.name} (${u.memberId})`);

    const sentUsers = new Map(pendingMembers.map((u) => [u.id, { ...u, credentialsSentAt: timestamp }]));
    setUsers((prev) => prev.map((u) => sentUsers.get(u.id) || u));
    realtimeSync.broadcast('USERS_UPDATED', users.map((u) => sentUsers.get(u.id) || u));
    dbService.updateUsers(Array.from(sentUsers.values()));

    return { count: pendingMembers.length, memberNames: names };
  };

  const submitApplication = async (
    applicantData: Omit<Applicant, 'id' | 'appliedAt' | 'status'>
  ): Promise<{ success: boolean; error?: string }> => {
    const applicantDraft: Omit<Applicant, 'id'> = {
      ...applicantData,
      appliedAt: new Date().toISOString(),
      status: 'pending',
    };
    const tempId = newClientId('app-tmp');
    const optimisticApplicant: Applicant = { ...applicantDraft, id: tempId };
    setApplicants((prev) => [optimisticApplicant, ...prev]);
    const result = await dbService.insertApplicant(applicantDraft);
    if (!result.success) {
      setApplicants((prev) => prev.filter((a) => a.id !== tempId));
    }
    return result;
  };

  const approveApplicant = async (
    applicantId: string,
    role: UserRole = 'freelancer',
    targetGroupId?: GroupId
  ): Promise<{ success: boolean; error?: string }> => {
    const applicant = applicants.find((a) => a.id === applicantId);
    if (!applicant) return { success: false, error: 'Applicant not found.' };

    const emailCheck = validateMemberEmail(applicant.email || '');
    if (!emailCheck.valid) {
      const msg = emailCheck.error || 'Applicant must have a valid email before approval.';
      showToast(msg, 'error', 'Invalid Applicant Email');
      return { success: false, error: msg };
    }

    const roleTier: UserRoleTier =
      role === 'management' ? 'manager' : role === 'group_leader' ? 'group_leader' : role === 'intern' ? 'intern' : 'member';
    const inviteRes = await createUserAccount({
      name: applicant.name,
      email: emailCheck.email,
      phone: applicant.phone,
      avatarUrl: '',
      role,
      roleTier,
      groupId: targetGroupId || applicant.preferredGroupId,
      title: applicant.specialties[0] ? `${applicant.specialties[0]} Specialist` : 'Domain Specialist',
      specialties: applicant.specialties,
      bio: applicant.bio,
      digiskillBatch: applicant.digiskillId,
      status: 'active',
      joinYear: new Date().getFullYear(),
      joinedAt: new Date().toISOString().split('T')[0],
      credentialsSentAt: null,
      forcePasswordChange: true,
    });

    if (!inviteRes.success) {
      showToast(inviteRes.error || 'Failed to invite applicant.', 'error', 'Approval Failed');
      return { success: false, error: inviteRes.error };
    }

    const updated = { ...applicant, status: 'approved' as const };
    setApplicants((prev) => prev.map((a) => (a.id === applicantId ? updated : a)));
    dbService.updateApplicantStatus(applicantId, 'approved');
    return { success: true };
  };

  const rejectApplicant = (applicantId: string, reason?: string) => {
    setApplicants((prev) =>
      prev.map((a) => (a.id === applicantId ? { ...a, status: 'rejected', rejectionReason: reason } : a))
    );
    dbService.updateApplicantStatus(applicantId, 'rejected', { rejectionReason: reason });
  };

  const requestMoreInfoApplicant = (applicantId: string, followUpNotes?: string) => {
    setApplicants((prev) =>
      prev.map((a) => (a.id === applicantId ? { ...a, status: 'more_info_requested', followUpNotes } : a))
    );
    dbService.updateApplicantStatus(applicantId, 'more_info_requested', { followUpNotes });
  };

  return {
    recordAuditLog,
    createUserAccount,
    deleteUserAccount,
    resetUserPasswordByCeo,
    toggleUserAccountStatus,
    setDelegatedPermissions,
    updateUserProfile,
    changeUserStatus,
    addUserNote,
    deleteUserNote,
    setUserSplitOverride,
    reassignUserSquad,
    changeUserRole,
    updateUserRoleWithAuth,
    updateUserSquadWithAuth,
    quickInviteUser,
    bulkImportMembers,
    sendBatchCredentials,
    submitApplication,
    approveApplicant,
    rejectApplicant,
    requestMoreInfoApplicant,
  };
}

import React, { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import { ToastContainer } from '../components/common/ToastContainer';
import { BulkCreateMemberRowResult } from '../lib/adminMemberService';
import { DataResource, PaginatedResource, ResourcePaginationState } from '../lib/dataScope';
import { createDebouncedStorageWriter } from '../lib/debouncedStorage';
import {
  Announcement,
  Applicant,
  Assignment,
  Certificate,
  CertificateTemplate,
  CertificateType,
  GlobalAdminSettings,
  Group,
  GroupId,
  Lead,
  Payout,
  PipelineStage,
  Project,
  ProjectAssignment,
  SecurityAuditLog,
  SiteContent,
  SplitOverride,
  User,
  UserRole,
  UserRoleTier,
  UserStatus,
} from '../types';
import { AuthProvider, useAuth } from './AuthContext';
import { sanitizeSiteContent } from './contextUtils';
import { useAnnouncementActions } from './hooks/useAnnouncementActions';
import { useAssignmentActions } from './hooks/useAssignmentActions';
import { useCertificateActions } from './hooks/useCertificateActions';
import { usePeopleActions } from './hooks/usePeopleActions';
import { usePipelineActions } from './hooks/usePipelineActions';
import { CloudSyncStatus, useScopedDataSync } from './hooks/useScopedDataSync';
import { SiteContentArrayElement, useSiteContentActions } from './hooks/useSiteContentActions';
import { ShowToastFn, useToast } from './hooks/useToast';

export { sanitizeSiteContent, useAuth };
export type { CloudSyncStatus };

export interface AppContextType {
  // Auth & Session
  isAuthenticated: boolean;
  authLoading: boolean;
  authError: string | null;
  isPreviewMode: boolean;
  currentUser: User | null;
  currentTier: UserRoleTier;
  users: User[];
  publicTeam: User[];
  groups: Group[];
  leads: Lead[];
  projects: Project[];
  assignments: Assignment[];
  certificates: Certificate[];
  announcements: Announcement[];
  payouts: Payout[];
  applicants: Applicant[];
  settings: GlobalAdminSettings;
  siteContent: SiteContent;
  auditLogs: SecurityAuditLog[];

  // Cloud sync & scoped pagination state (LOGIC-009 / PERF-001)
  cloudSyncStatus: CloudSyncStatus;
  retryCloudSync: () => void;
  resourcePagination: Partial<Record<PaginatedResource, ResourcePaginationState>>;
  loadMoreResource: (resource: PaginatedResource) => Promise<void>;
  registerDataScope: (resources: DataResource[]) => () => void;

  // Real Auth Actions (Supabase Auth)
  loginWithEmail: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  enterPreviewRole: (tier: UserRoleTier) => void;
  exitPreviewMode: () => void;
  logout: () => Promise<void>;
  changePassword: (newPassword: string) => Promise<{ success: boolean; error?: string }>;
  requestPasswordReset: (email: string) => Promise<{ success: boolean; message: string }>;

  // Master CEO User & Security Governance Actions
  createUserAccount: (
    userData: Omit<User, 'id' | 'completedProjectsCount' | 'totalEarnings' | 'rating' | 'statusHistory' | 'notes' | 'documents'>
  ) => Promise<{ success: boolean; newUser?: User; error?: string }>;
  deleteUserAccount: (targetUserId: string, reason?: string) => { success: boolean; error?: string };
  resetUserPasswordByCeo: (targetUserId: string) => Promise<{ success: boolean; error?: string }>;
  toggleUserAccountStatus: (targetUserId: string, reason: string) => { success: boolean; error?: string };
  updateUserRoleWithAuth: (targetUserId: string, newRoleTier: UserRoleTier, reason: string) => { success: boolean; error?: string };
  updateUserSquadWithAuth: (targetUserId: string, newGroupId?: GroupId) => { success: boolean; error?: string };
  setDelegatedPermissions: (targetUserId: string, permissions: string[]) => { success: boolean; error?: string };

  // Pipeline & Project Actions
  submitLead: (leadData: Omit<Lead, 'id' | 'createdAt' | 'status' | 'submittedByUserId' | 'submittedByUserName'>) => Promise<{ success: boolean; error?: string }>;
  updateLeadStatus: (leadId: string, newStatus: PipelineStage) => Promise<{ success: boolean; error?: string }>;
  deleteLead: (leadId: string) => Promise<{ success: boolean; error?: string }>;
  reviewLeadToProject: (
    leadId: string,
    groupId: GroupId,
    assignedLeaderId: string,
    totalValue: number,
    externalFee: number,
    isLeadGenIndependent: boolean,
    leadGenUserPct: number,
    splitMgmtPct: number,
    splitLeaderPct: number,
    splitFreelancerPct: number
  ) => Promise<{ success: boolean; error?: string }>;
  assignProjectTeam: (projectId: string, assignments: ProjectAssignment[]) => Promise<{ success: boolean; error?: string }>;
  updateProjectStatus: (projectId: string, newStatus: PipelineStage) => Promise<{ success: boolean; error?: string }>;
  deleteProject: (projectId: string) => Promise<{ success: boolean; error?: string }>;
  addDeliverable: (projectId: string, title: string, linkUrl?: string, notes?: string) => Promise<{ success: boolean; error?: string }>;
  addComment: (projectId: string, text: string) => void;
  releaseProjectPayout: (projectId: string) => void;

  // Assignment Workspace Actions
  createAssignment: (assignmentData: Omit<Assignment, 'id' | 'createdAt' | 'subTasks' | 'milestones' | 'deliverables' | 'comments'>) => void;
  updateAssignmentStatus: (assignmentId: string, newStatus: PipelineStage) => void;
  deleteAssignment: (assignmentId: string) => void;
  addSubTask: (assignmentId: string, title: string, assignedMemberId: string, dueDate?: string) => void;
  toggleSubTask: (assignmentId: string, subTaskId: string) => void;
  addMilestone: (assignmentId: string, title: string, targetDate: string) => void;
  toggleMilestone: (assignmentId: string, milestoneId: string) => void;
  addAssignmentDeliverable: (assignmentId: string, title: string, linkUrl?: string, notes?: string) => void;
  addAssignmentComment: (assignmentId: string, text: string) => void;

  // Certificate & Template Actions
  certificateTemplates: CertificateTemplate[];
  issueCertificate: (certData: Omit<Certificate, 'id' | 'issuedDate' | 'status' | 'qrCodeUrl'>) => Promise<Certificate | null>;
  generateMemberCertificate: (memberId: string, templateId: string, overrides?: Partial<Certificate>) => Promise<Certificate | null>;
  attachMemberDriveDocument: (memberUserId: string, data: { type: CertificateType; documentTitle: string; driveUrl: string; isLocked?: boolean; isHidden?: boolean; durationText?: string; notes?: string }) => Promise<Certificate | null>;
  toggleCertificateLock: (certId: string, isLocked: boolean) => void;
  toggleCertificateHidden: (certId: string, isHidden: boolean) => void;
  updateCertificateDriveUrl: (certId: string, driveUrl: string, documentTitle?: string, isLocked?: boolean, isHidden?: boolean) => void;
  createCertificateTemplate: (templateData: Omit<CertificateTemplate, 'id' | 'createdAt'>) => CertificateTemplate;
  updateCertificateTemplate: (templateId: string, updates: Partial<CertificateTemplate>) => void;
  deleteCertificateTemplate: (templateId: string) => void;
  revokeCertificate: (certId: string, reason?: string) => void;
  restoreCertificate: (certId: string) => void;
  deleteCertificate: (certId: string) => void;

  // Announcement Actions
  postAnnouncement: (announcementData: Omit<Announcement, 'id' | 'postedBy' | 'postedByName' | 'postedByRole' | 'postedAt'>) => void;
  deleteAnnouncement: (announcementId: string) => void;

  // People & Community Management Actions
  updateUserProfile: (userId: string, updates: Partial<User>) => Promise<{ success: boolean; error?: string }>;
  changeUserStatus: (userId: string, newStatus: UserStatus, reason: string, changedBy: string) => void;
  addUserNote: (userId: string, text: string, authorId: string, authorName: string) => void;
  deleteUserNote: (userId: string, noteId: string) => void;
  setUserSplitOverride: (userId: string, splitOverride?: SplitOverride) => void;
  reassignUserSquad: (userId: string, newGroupId?: GroupId) => void;
  changeUserRole: (userId: string, newRole: UserRole) => void;
  quickInviteUser: (
    userData: Omit<User, 'id' | 'completedProjectsCount' | 'totalEarnings' | 'rating' | 'statusHistory' | 'notes' | 'documents'>
  ) => Promise<{ success: boolean; newUser?: User; error?: string }>;
  bulkImportMembers: (importedRows: Partial<User>[]) => Promise<{
    count: number;
    skippedCount: number;
    newUsers: User[];
    results: BulkCreateMemberRowResult[];
    error?: string;
  }>;
  sendBatchCredentials: () => { count: number; memberNames: string[] };

  updateSiteContent: <K extends keyof SiteContent>(section: K | Partial<SiteContent>, data?: SiteContent[K]) => void;
  addItemToSiteContent: <K extends keyof SiteContent>(section: K, item: Partial<SiteContentArrayElement<K>>) => void;
  removeItemFromSiteContent: <K extends keyof SiteContent>(section: K, itemId: string, targetIndex?: number) => void;
  updateItemInSiteContent: <K extends keyof SiteContent>(section: K, itemId: string, updatedItem: Partial<SiteContentArrayElement<K>>, targetIndex?: number) => void;
  resetSiteContent: () => void;

  // Applicant Workflow Actions
  submitApplication: (applicantData: Omit<Applicant, 'id' | 'appliedAt' | 'status'>) => Promise<{ success: boolean; error?: string }>;
  approveApplicant: (applicantId: string, role?: UserRole, targetGroupId?: GroupId) => Promise<{ success: boolean; error?: string }>;
  rejectApplicant: (applicantId: string, reason?: string) => void;
  requestMoreInfoApplicant: (applicantId: string, followUpNotes?: string) => void;

  // Platform & Settings Actions
  updateGlobalSettings: (newSettings: GlobalAdminSettings) => void;
  resetToDefaultData: () => void;

  // Pin Member Management (Persisted to Supabase for cross-device sync)
  updatePinnedMembers: (pinnedIds: string[]) => void;

  // Global Custom Notification Toast Box
  showToast: ShowToastFn;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

interface AppDataProviderProps {
  children: React.ReactNode;
  showToast: ShowToastFn;
  cacheWriter: ReturnType<typeof createDebouncedStorageWriter>;
  registerSignedOutHandler: (fn: () => void) => void;
}

const AppDataProvider: React.FC<AppDataProviderProps> = ({
  children,
  showToast,
  cacheWriter,
  registerSignedOutHandler,
}) => {
  const auth = useAuth();
  const data = useScopedDataSync({
    isAuthenticated: auth.isAuthenticated,
    isPreviewMode: auth.isPreviewMode,
    setCurrentUser: auth.setCurrentUser,
    cacheWriter,
    registerSignedOutHandler,
  });

  // Bridge mutual dependency cleanly without circular hook order:
  // useSiteContentActions logs CMS edits -> usePeopleActions owns recordAuditLog & updates pinned CMS members.
  const recordAuditLogRef = useRef<(entry: Omit<SecurityAuditLog, 'id' | 'timestamp'>) => void>(() => {});

  const siteContentActions = useSiteContentActions({
    siteContent: data.siteContent,
    setSiteContent: data.setSiteContent,
    isAuthenticated: auth.isAuthenticated,
    currentTier: auth.currentTier,
    currentUser: auth.currentUser,
    loadedResourcesRef: data.loadedResourcesRef,
    isPreviewModeRef: data.isPreviewModeRef,
    recordAuditLog: (entry) => recordAuditLogRef.current(entry),
    showToast,
  });

  const peopleActions = usePeopleActions({
    users: data.users,
    setUsers: data.setUsers,
    applicants: data.applicants,
    setApplicants: data.setApplicants,
    setAuditLogs: data.setAuditLogs,
    currentUser: auth.currentUser,
    setCurrentUser: auth.setCurrentUser,
    currentTier: auth.currentTier,
    isPreviewMode: auth.isPreviewMode,
    requestPasswordReset: auth.requestPasswordReset,
    commitSiteContent: siteContentActions.commitSiteContent,
    persistSiteContent: siteContentActions.persistSiteContent,
    showToast,
  });
  recordAuditLogRef.current = peopleActions.recordAuditLog;

  const pipelineActions = usePipelineActions({
    leads: data.leads,
    setLeads: data.setLeads,
    projects: data.projects,
    setProjects: data.setProjects,
    setPayouts: data.setPayouts,
    settings: data.settings,
    setSettings: data.setSettings,
    users: data.users,
    groups: data.groups,
    currentUser: auth.currentUser,
    showToast,
  });

  const assignmentActions = useAssignmentActions({
    assignments: data.assignments,
    setAssignments: data.setAssignments,
    users: data.users,
    currentUser: auth.currentUser,
    currentTier: auth.currentTier,
    showToast,
  });

  const certificateActions = useCertificateActions({
    certificates: data.certificates,
    setCertificates: data.setCertificates,
    users: data.users,
    siteContent: data.siteContent,
    currentUser: auth.currentUser,
    currentTier: auth.currentTier,
    commitSiteContent: siteContentActions.commitSiteContent,
    persistSiteContent: siteContentActions.persistSiteContent,
    recordAuditLog: peopleActions.recordAuditLog,
    showToast,
  });

  const announcementActions = useAnnouncementActions({
    setAnnouncements: data.setAnnouncements,
    currentUser: auth.currentUser,
    showToast,
  });

  const value: AppContextType = {
    isAuthenticated: auth.isAuthenticated,
    authLoading: auth.authLoading,
    authError: auth.authError,
    isPreviewMode: auth.isPreviewMode,
    currentUser: auth.currentUser,
    currentTier: auth.currentTier,
    loginWithEmail: auth.loginWithEmail,
    enterPreviewRole: auth.enterPreviewRole,
    exitPreviewMode: auth.exitPreviewMode,
    logout: auth.logout,
    changePassword: auth.changePassword,
    requestPasswordReset: auth.requestPasswordReset,

    users: data.users,
    publicTeam: data.publicTeam,
    groups: data.groups,
    leads: data.leads,
    projects: data.projects,
    assignments: data.assignments,
    certificates: data.certificates,
    announcements: data.announcements,
    payouts: data.payouts,
    applicants: data.applicants,
    settings: data.settings,
    siteContent: data.siteContent,
    auditLogs: data.auditLogs,

    cloudSyncStatus: data.cloudSyncStatus,
    retryCloudSync: data.retryCloudSync,
    resourcePagination: data.resourcePagination,
    loadMoreResource: data.loadMoreResource,
    registerDataScope: data.registerDataScope,
    resetToDefaultData: data.resetToDefaultData,
    showToast,

    ...peopleActions,
    ...pipelineActions,
    ...assignmentActions,
    ...certificateActions,
    ...announcementActions,
    updateSiteContent: siteContentActions.updateSiteContent,
    addItemToSiteContent: siteContentActions.addItemToSiteContent,
    removeItemFromSiteContent: siteContentActions.removeItemFromSiteContent,
    updateItemInSiteContent: siteContentActions.updateItemInSiteContent,
    resetSiteContent: siteContentActions.resetSiteContent,
    updatePinnedMembers: siteContentActions.updatePinnedMembers,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { toasts, dismissToast, showToast } = useToast();
  const cacheWriterRef = useRef(createDebouncedStorageWriter(500));
  const signedOutHandlerRef = useRef<() => void>(() => {});

  const registerSignedOutHandler = useCallback((fn: () => void) => {
    signedOutHandlerRef.current = fn;
  }, []);

  return (
    <AuthProvider
      showToast={showToast}
      cancelCacheWriter={() => cacheWriterRef.current.cancel()}
      onSignedOut={() => signedOutHandlerRef.current()}
    >
      <AppDataProvider
        showToast={showToast}
        cacheWriter={cacheWriterRef.current}
        registerSignedOutHandler={registerSignedOutHandler}
      >
        {children}
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </AppDataProvider>
    </AuthProvider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};

export const useDataScope = (resources: DataResource[]) => {
  const { registerDataScope } = useApp();
  const key = Array.from(new Set(resources)).sort().join(',');

  useEffect(() => {
    if (!key) return;
    return registerDataScope(key.split(',') as DataResource[]);
  }, [key, registerDataScope]);
};

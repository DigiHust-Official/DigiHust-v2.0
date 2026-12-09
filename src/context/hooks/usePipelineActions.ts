import React from 'react';
import { PUBLIC_LEAD_ASSIGNED_TO } from '../../config/siteConfig';
import { dbService } from '../../lib/dbService';
import {
  Comment,
  Deliverable,
  GlobalAdminSettings,
  Group,
  GroupId,
  Lead,
  Payout,
  PipelineStage,
  Project,
  ProjectAssignment,
  User,
} from '../../types';
import { newClientId } from '../contextUtils';
import type { ShowToastFn } from './useToast';

interface UsePipelineActionsParams {
  leads: Lead[];
  setLeads: React.Dispatch<React.SetStateAction<Lead[]>>;
  projects: Project[];
  setProjects: React.Dispatch<React.SetStateAction<Project[]>>;
  setPayouts: React.Dispatch<React.SetStateAction<Payout[]>>;
  settings: GlobalAdminSettings;
  setSettings: React.Dispatch<React.SetStateAction<GlobalAdminSettings>>;
  users: User[];
  groups: Group[];
  currentUser: User | null;
  showToast: ShowToastFn;
}

export function usePipelineActions({
  leads,
  setLeads,
  projects,
  setProjects,
  setPayouts,
  settings,
  setSettings,
  users,
  groups,
  currentUser,
  showToast,
}: UsePipelineActionsParams) {
  const submitLead = async (
    leadData: Omit<Lead, 'id' | 'createdAt' | 'status' | 'submittedByUserId' | 'submittedByUserName'>
  ) => {
    const leadDraft: Omit<Lead, 'id'> = {
      ...leadData,
      status: settings.autoApproveLeads ? 'under_review' : 'new_lead',
      submittedByUserId: PUBLIC_LEAD_ASSIGNED_TO ?? '',
      submittedByUserName: 'Website Visitor',
      createdAt: new Date().toISOString(),
    };
    const tempId = newClientId('lead-tmp');
    const optimisticLead: Lead = { ...leadDraft, id: tempId };
    setLeads((prev) => [optimisticLead, ...prev]);
    const result = await dbService.insertLead(leadDraft);
    if (!result.success) {
      setLeads((prev) => prev.filter((l) => l.id !== tempId));
    }
    return result;
  };

  const updateLeadStatus = async (leadId: string, newStatus: PipelineStage): Promise<{ success: boolean; error?: string }> => {
    const previousStatus = leads.find((l) => l.id === leadId)?.status;
    setLeads((prev) => prev.map((l) => (l.id === leadId ? { ...l, status: newStatus } : l)));
    const result = await dbService.updateLead(leadId, { status: newStatus });
    if (!result.success) {
      if (previousStatus !== undefined) {
        setLeads((prev) => prev.map((l) => (l.id === leadId ? { ...l, status: previousStatus } : l)));
      }
      showToast(result.error || 'The inquiry status could not be saved. Please try again.', 'error', 'Update Failed');
      return result;
    }
    showToast(`Inquiry status updated to ${newStatus.replace('_', ' ').toUpperCase()}`, 'info', 'Status Updated');
    return result;
  };

  const deleteLead = async (leadId: string): Promise<{ success: boolean; error?: string }> => {
    const index = leads.findIndex((l) => l.id === leadId);
    const removed = index >= 0 ? leads[index] : undefined;
    setLeads((prev) => prev.filter((l) => l.id !== leadId));
    const result = await dbService.deleteLead(leadId);
    if (!result.success) {
      if (removed) {
        setLeads((prev) => {
          if (prev.some((l) => l.id === leadId)) return prev;
          const next = [...prev];
          next.splice(Math.min(index, next.length), 0, removed);
          return next;
        });
      }
      showToast(result.error || 'The lead could not be deleted. Please try again.', 'error', 'Delete Failed');
      return result;
    }
    showToast('Lead deleted from pipeline.', 'info', 'Lead Removed');
    return result;
  };

  const reviewLeadToProject = async (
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
  ): Promise<{ success: boolean; error?: string }> => {
    const lead = leads.find((l) => l.id === leadId);
    if (!lead) {
      showToast('This lead no longer exists. Refresh and try again.', 'error', 'Conversion Failed');
      return { success: false, error: 'Lead not found.' };
    }
    const previousLeadStatus = lead.status;

    const leader = users.find((u) => u.id === assignedLeaderId);
    const netRevenue = totalValue - externalFee;

    const projectDraft: Omit<Project, 'id'> = {
      leadId: lead.id,
      title: lead.title,
      clientName: lead.clientName,
      clientEmail: lead.clientEmail,
      clientCompany: lead.clientCompany,
      groupId,
      assignedLeaderId,
      assignedLeaderName: leader ? leader.name : 'Assigned Leader',
      brief: lead.brief,
      totalValue,
      externalFee,
      netRevenue,
      isLeadGenIndependent,
      leadGenUserPct,
      splitManagementPct: splitMgmtPct,
      splitLeaderPct: splitLeaderPct,
      splitFreelancerPct: splitFreelancerPct,
      assignments: [],
      status: 'assigned',
      deliverables: [],
      comments: [],
      createdAt: new Date().toISOString(),
    };
    const tempId = newClientId('proj-tmp');
    const optimisticProject: Project = { ...projectDraft, id: tempId };

    setProjects((prev) => [optimisticProject, ...prev]);
    setLeads((prev) => prev.map((l) => (l.id === leadId ? { ...l, status: 'assigned' } : l)));

    const projectResult = await dbService.insertProject(projectDraft);
    if (!projectResult.success || !projectResult.project) {
      setProjects((prev) => prev.filter((p) => p.id !== tempId));
      setLeads((prev) => prev.map((l) => (l.id === leadId ? { ...l, status: previousLeadStatus } : l)));
      showToast(projectResult.error || 'The project could not be created. Please try again.', 'error', 'Conversion Failed');
      return { success: false, error: projectResult.error || 'Project could not be created.' };
    }

    const savedProject: Project = {
      ...optimisticProject,
      id: projectResult.project.id,
      createdAt: projectResult.project.createdAt,
    };
    setProjects((prev) => prev.map((p) => (p.id === tempId ? savedProject : p)));

    const leadResult = await dbService.updateLead(leadId, { status: 'assigned' });
    if (!leadResult.success) {
      setLeads((prev) => prev.map((l) => (l.id === leadId ? { ...l, status: previousLeadStatus } : l)));
      showToast(
        'The project was created, but the lead status could not be updated. Set it to "Converted to Sprint" manually.',
        'warning',
        'Lead Not Updated'
      );
    }
    return { success: true };
  };

  const persistProjectChange = async (
    projectId: string,
    change: (p: Project) => Project,
    errorTitle: string,
    errorMessage: string
  ): Promise<{ success: boolean; error?: string }> => {
    const previous = projects.find((p) => p.id === projectId);
    if (!previous) {
      showToast('This project no longer exists. Refresh and try again.', 'error', errorTitle);
      return { success: false, error: 'Project not found.' };
    }
    const updated = change(previous);
    setProjects((prev) => prev.map((p) => (p.id === projectId ? updated : p)));
    const result = await dbService.updateProject(updated);
    if (!result.success) {
      setProjects((prev) => prev.map((p) => (p === updated ? previous : p)));
      showToast(result.error || errorMessage, 'error', errorTitle);
    }
    return result;
  };

  const assignProjectTeam = (projectId: string, projectAssignments: ProjectAssignment[]) =>
    persistProjectChange(
      projectId,
      (p) => ({ ...p, assignments: projectAssignments, status: 'in_progress' as PipelineStage }),
      'Team Not Saved',
      'The project team could not be saved. Please try again.'
    );

  const updateProjectStatus = (projectId: string, newStatus: PipelineStage) =>
    persistProjectChange(
      projectId,
      (p) => ({
        ...p,
        status: newStatus,
        completedAt: newStatus === 'completed' ? new Date().toISOString() : p.completedAt,
        paidAt: newStatus === 'paid' ? new Date().toISOString() : p.paidAt,
      }),
      'Update Failed',
      'The project status could not be saved. Please try again.'
    );

  const deleteProject = async (projectId: string): Promise<{ success: boolean; error?: string }> => {
    const index = projects.findIndex((p) => p.id === projectId);
    const removed = index >= 0 ? projects[index] : undefined;
    setProjects((prev) => prev.filter((p) => p.id !== projectId));
    const result = await dbService.deleteProject(projectId);
    if (!result.success) {
      if (removed) {
        setProjects((prev) => {
          if (prev.some((p) => p.id === projectId)) return prev;
          const next = [...prev];
          next.splice(Math.min(index, next.length), 0, removed);
          return next;
        });
      }
      showToast(result.error || 'The project could not be deleted. Please try again.', 'error', 'Delete Failed');
      return result;
    }
    showToast('Project removed from delivery ledger.', 'info', 'Project Deleted');
    return result;
  };

  const addDeliverable = (projectId: string, title: string, linkUrl?: string, notes?: string) => {
    const newDeliverable: Deliverable = {
      id: newClientId('del'),
      title,
      linkUrl,
      submittedByUserId: currentUser?.id || '',
      submittedByUserName: currentUser?.name || 'System',
      submittedAt: new Date().toISOString(),
      status: 'pending',
      notes,
    };

    return persistProjectChange(
      projectId,
      (p) => ({ ...p, deliverables: [newDeliverable, ...p.deliverables] }),
      'Deliverable Not Saved',
      'The deliverable could not be saved. Please try again.'
    );
  };

  const addComment = (projectId: string, text: string) => {
    const newComment: Comment = {
      id: newClientId('c'),
      userId: currentUser?.id || '',
      userName: currentUser?.name || 'System',
      userAvatar: currentUser?.avatarUrl,
      userRole: currentUser?.roleTier || currentUser?.role || 'member',
      text,
      timestamp: new Date().toISOString(),
    };

    const current = projects.find((p) => p.id === projectId);
    if (!current) return;
    const updated = { ...current, comments: [...current.comments, newComment] };
    setProjects((prev) => prev.map((p) => (p.id === projectId ? updated : p)));
    dbService.updateProject(updated);
  };

  const releaseProjectPayout = (projectId: string) => {
    const project = projects.find((p) => p.id === projectId);
    if (!project || project.status === 'paid') return;

    const group = groups.find((g) => g.id === project.groupId);
    const groupName = group ? group.name : 'Squad';

    const netRev = project.netRevenue;
    const mgmtAmount = (netRev * project.splitManagementPct) / 100;
    const leaderAmount = (netRev * project.splitLeaderPct) / 100;
    const freelancerPool = (netRev * project.splitFreelancerPct) / 100;
    const paidAt = new Date().toISOString();

    const payoutDrafts: Array<Omit<Payout, 'id'>> = [];

    payoutDrafts.push({
      projectId: project.id,
      projectTitle: project.title,
      userId: currentUser?.id || '',
      userName: 'DigiHust Operations',
      userRole: 'management',
      groupName: 'Platform Reserve',
      roleDescription: 'Platform Management & SLA Margin',
      amount: Math.round(mgmtAmount),
      sharePct: project.splitManagementPct,
      paidAt,
    });

    payoutDrafts.push({
      projectId: project.id,
      projectTitle: project.title,
      userId: project.assignedLeaderId,
      userName: project.assignedLeaderName,
      userRole: 'group_leader',
      groupName,
      roleDescription: 'Squad Lead Oversight & QA',
      amount: Math.round(leaderAmount),
      sharePct: project.splitLeaderPct,
      paidAt,
    });

    project.assignments.forEach((asgn) => {
      const memberAmount = (freelancerPool * asgn.sharePct) / 100;
      payoutDrafts.push({
        projectId: project.id,
        projectTitle: project.title,
        userId: asgn.freelancerId,
        userName: asgn.freelancerName,
        userRole: 'freelancer',
        groupName,
        roleDescription: asgn.roleTitle,
        amount: Math.round(memberAmount),
        sharePct: asgn.sharePct,
        paidAt,
      });
    });

    const optimisticPayouts: Payout[] = payoutDrafts.map((draft) => ({
      ...draft,
      id: newClientId('pay-tmp'),
    }));
    const tempIds = new Set(optimisticPayouts.map((p) => p.id));

    setPayouts((prev) => [...optimisticPayouts, ...prev]);
    dbService.insertPayouts(payoutDrafts).then((res) => {
      if (res.success && res.payouts) {
        setPayouts((prev) => [...res.payouts!, ...prev.filter((p) => !tempIds.has(p.id))]);
      } else {
        setPayouts((prev) => prev.filter((p) => !tempIds.has(p.id)));
        showToast(res.error || 'Failed to record payouts.', 'error', 'Payout Failed');
      }
    });
    updateProjectStatus(projectId, 'paid');
  };

  const updateGlobalSettings = (newSettings: GlobalAdminSettings) => {
    setSettings(newSettings);
    dbService.saveSettings(newSettings);
    showToast('Platform settings saved and synced to cloud.', 'success', 'Settings Saved');
  };

  return {
    submitLead,
    updateLeadStatus,
    deleteLead,
    reviewLeadToProject,
    assignProjectTeam,
    updateProjectStatus,
    deleteProject,
    addDeliverable,
    addComment,
    releaseProjectPayout,
    updateGlobalSettings,
  };
}

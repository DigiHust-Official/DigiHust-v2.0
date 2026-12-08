import React, { createContext, useContext, useState, useEffect, ReactNode, useCallback, useRef } from 'react';
import {
  User, Group, Lead, Project, Payout, Applicant, GlobalAdminSettings, PipelineStage,
  Deliverable, Comment, ProjectAssignment, GroupId, UserRole, UserRoleTier, UserStatus,
  SplitOverride, Assignment, SubTask, Milestone, Certificate, CertificateType, CertificateStatus,
  CertificateTemplate, Announcement, AnnouncementScope, SiteContent, SecurityAuditLog,
  SiteCaseStudy, SiteTestimonial, SiteServiceItem, SitePackage, SiteTeamMember, SiteFAQ, SiteValueProp, SiteBlogPost
} from '../types';
import {
  INITIAL_GROUPS, INITIAL_USERS, INITIAL_LEADS, INITIAL_PROJECTS, INITIAL_PAYOUTS,
  INITIAL_APPLICANTS, INITIAL_SETTINGS, INITIAL_ASSIGNMENTS, INITIAL_CERTIFICATES,
  INITIAL_ANNOUNCEMENTS, DEFAULT_SITE_CONTENT, INITIAL_AUDIT_LOGS, DEFAULT_CASE_STUDIES
} from '../services/mockData';
import { syncIdCounter } from '../lib/memberIdGenerator';
import { getUserRoleTier, PERMISSIONS } from '../lib/permissions';
import {
  dbService,
  setDbPreviewReadOnly,
  mapUserFromDb,
  mapLeadFromDb,
  mapProjectFromDb,
  mapAssignmentFromDb,
  mapCertFromDb,
  mapAnnouncementFromDb,
  mapAuditLogFromDb,
  mapPayoutFromDb,
  mapApplicantFromDb,
  mapSettingsFromDb,
} from '../lib/dbService';
import {
  DataResource,
  PaginatedResource,
  RealtimeTable,
  RealtimeRowPayload,
  ResourcePaginationState,
  DEFAULT_PAGE_SIZE,
  PUBLIC_ALLOWED_RESOURCES,
  PAGINATED_RESOURCES,
  resourceToRealtimeTable,
  applyRealtimeRowChange,
  mergeUniqueById,
} from '../lib/dataScope';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { realtimeSync } from '../lib/realtimeSync';
import { isPreviewReadOnlySession } from '../lib/previewAccounts';
import { validatePassword, GENERIC_RESET_MESSAGE, requestSupabasePasswordReset } from '../lib/passwordPolicy';
import { validateMemberEmail } from '../lib/memberEmail';
import { createInvitedMember, bulkCreateInvitedMembers, BulkCreateMemberRowResult } from '../lib/adminMemberService';
import { createDebouncedStorageWriter } from '../lib/debouncedStorage';
import { PUBLIC_LEAD_ASSIGNED_TO, SESSION_INACTIVITY_TIMEOUT_MS } from '../config/siteConfig';
import { clearSensitiveBrowserStorage, scrubLegacySensitiveStorage } from '../lib/sessionStorageCleanup';
import { createInactivityTimer } from '../lib/inactivityTimer';
import {
  PREVIEW_STORAGE_KEY,
  getPreviewUserByTier,
  isLocalPreviewAllowed,
} from '../lib/previewAccounts';
import { ToastContainer, ToastMessage } from '../components/common/ToastContainer';

interface AppContextType {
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

  updateSiteContent: (section: keyof SiteContent | Partial<SiteContent>, data?: any) => void;
  addItemToSiteContent: <K extends keyof SiteContent>(section: K, item: any) => void;
  removeItemFromSiteContent: <K extends keyof SiteContent>(section: K, itemId: string, targetIndex?: number) => void;
  updateItemInSiteContent: <K extends keyof SiteContent>(section: K, itemId: string, updatedItem: any, targetIndex?: number) => void;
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
  showToast: (message: string, type?: 'success' | 'error' | 'warning' | 'info', title?: string, duration?: number) => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

const LOCAL_STORAGE_KEY = 'digihust_clean_v6';

// LOGIC-009: demo seed records (users, announcements, audit logs) only in dev builds.
// Production starts empty until the cloud data loads.
const DEV_SEED = import.meta.env.DEV;

// LOGIC-005: UUID generator for UI/nested items and temporary optimistic keys.
const newClientId = (prefix?: string): string => {
  const uid =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  return prefix ? `${prefix}-${uid}` : uid;
};

export type CloudSyncStatus = 'syncing' | 'ok' | 'error';

// Helper to guarantee every item in any CMS array has a distinct, unique ID and default case studies are preserved
export const sanitizeSiteContent = (raw: SiteContent | null | undefined): SiteContent => {
  const content = raw ? { ...raw } : { ...DEFAULT_SITE_CONTENT };

  const arraySections: (keyof SiteContent)[] = [
    'services', 'caseStudies', 'valueProps', 'testimonials',
    'teamMembers', 'blogPosts', 'faqs', 'packages'
  ];

  arraySections.forEach((sectionKey) => {
    const arr = content[sectionKey];
    if (Array.isArray(arr)) {
      const seenIds = new Set<string>();
      (content as any)[sectionKey] = arr.map((item: any, idx: number) => {
        if (!item || typeof item !== 'object') return item;
        let id = item.id;
        // If id is missing, blank, or duplicate
        if (!id || typeof id !== 'string' || id.trim() === '' || seenIds.has(id)) {
          id = item.slug ? `${item.slug}` : `${String(sectionKey).slice(0, 4)}-${idx + 1}`;
          if (seenIds.has(id)) {
            id = `${id}-${idx + 1}`;
          }
        }
        seenIds.add(id);
        return {
          ...item,
          id
        };
      });
    }
  });

  if (!content.caseStudies || content.caseStudies.length === 0) {
    content.caseStudies = DEFAULT_CASE_STUDIES;
  } else {
    content.caseStudies = content.caseStudies.map((cs, idx) => ({
      ...cs,
      id: cs.id || cs.slug || `cs-${idx + 1}`
    }));
  }

  return content;
};

export const AppProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [isPreviewMode, setIsPreviewMode] = useState<boolean>(() => {
    if (!isLocalPreviewAllowed() || typeof window === 'undefined') return false;
    const savedTier = window.sessionStorage.getItem(PREVIEW_STORAGE_KEY) as UserRoleTier | null;
    const active = Boolean(savedTier && getPreviewUserByTier(savedTier));
    setDbPreviewReadOnly(active);
    return active;
  });

  const [authLoading, setAuthLoading] = useState<boolean>(isSupabaseConfigured && !isPreviewMode);
  const [authError, setAuthError] = useState<string | null>(null);

  // Private/PII datasets stay strictly in memory (SEC-013); never initialized from localStorage.
  const [users, setUsers] = useState<User[]>(() => (DEV_SEED ? INITIAL_USERS : []));
  const [publicTeam, setPublicTeam] = useState<User[]>(() => (DEV_SEED ? INITIAL_USERS : []));

  // SEC-001: session and currentUser come exclusively from Supabase Auth (never localStorage).
  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    if (isLocalPreviewAllowed() && typeof window !== 'undefined') {
      const savedTier = window.sessionStorage.getItem(PREVIEW_STORAGE_KEY) as UserRoleTier | null;
      const previewUser = savedTier ? getPreviewUserByTier(savedTier) : null;
      if (previewUser) return previewUser;
    }
    return null;
  });

  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    if (isLocalPreviewAllowed() && typeof window !== 'undefined') {
      const savedTier = window.sessionStorage.getItem(PREVIEW_STORAGE_KEY) as UserRoleTier | null;
      if (savedTier && getPreviewUserByTier(savedTier)) return true;
    }
    return false;
  });

  const [groups] = useState<Group[]>(INITIAL_GROUPS);

  const [leads, setLeads] = useState<Lead[]>(() => INITIAL_LEADS);

  const [projects, setProjects] = useState<Project[]>(() => INITIAL_PROJECTS);

  const [assignments, setAssignments] = useState<Assignment[]>(() => INITIAL_ASSIGNMENTS);

  const [certificates, setCertificates] = useState<Certificate[]>(() => INITIAL_CERTIFICATES);

  const [announcements, setAnnouncements] = useState<Announcement[]>(() =>
    DEV_SEED ? INITIAL_ANNOUNCEMENTS : []
  );

  const [payouts, setPayouts] = useState<Payout[]>(() => INITIAL_PAYOUTS);

  const [applicants, setApplicants] = useState<Applicant[]>(() => INITIAL_APPLICANTS);

  const [settings, setSettings] = useState<GlobalAdminSettings>(() => INITIAL_SETTINGS);

  const [siteContent, setSiteContent] = useState<SiteContent>(() => {
    const saved = localStorage.getItem(`${LOCAL_STORAGE_KEY}_site_content`);
    return sanitizeSiteContent(saved ? JSON.parse(saved) : DEFAULT_SITE_CONTENT);
  });

  const [auditLogs, setAuditLogs] = useState<SecurityAuditLog[]>(() =>
    DEV_SEED ? INITIAL_AUDIT_LOGS : []
  );

  // LOGIC-009 / PERF-001: result of the last scoped cloud fetch, so the portal can show "can't sync" + retry.
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>('ok');
  const [resourcePagination, setResourcePagination] = useState<Partial<Record<PaginatedResource, ResourcePaginationState>>>({});
  const [activeRealtimeTables, setActiveRealtimeTables] = useState<RealtimeTable[]>([]);
  const authReqIdRef = useRef<number>(0);

  const loadedResourcesRef = useRef<Set<DataResource>>(new Set());
  const inFlightResourcesRef = useRef<Set<DataResource>>(new Set());
  const failedResourcesRef = useRef<Set<DataResource>>(new Set());
  const scopeCountsRef = useRef<Map<DataResource, number>>(new Map());
  const isAuthenticatedRef = useRef<boolean>(isAuthenticated);
  const isPreviewModeRef = useRef<boolean>(isPreviewMode);
  isAuthenticatedRef.current = isAuthenticated;
  isPreviewModeRef.current = isPreviewMode;

  // ── GLOBAL CUSTOM TOAST NOTIFICATION SYSTEM ─────────────────────────────────
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const showToast = useCallback((
    message: string,
    type: 'success' | 'error' | 'warning' | 'info' = 'info',
    title?: string,
    duration: number = 3500
  ) => {
    const id = newClientId('toast');
    const newToast: ToastMessage = { id, message, type, title, duration };
    setToasts(prev => [...prev, newToast]);

    if (duration > 0) {
      setTimeout(() => {
        dismissToast(id);
      }, duration);
    }
  }, [dismissToast]);

  // PERF-003: public CMS cache is written debounced (serialized once per burst of changes)
  // and flushed when the page is hidden or closed. Private datasets never write to localStorage.
  const cacheWriterRef = useRef(createDebouncedStorageWriter(500));
  const cacheWriter = cacheWriterRef.current;
  const logoutRef = useRef<() => Promise<void>>(async () => {});

  const resetPrivatePortalState = useCallback(() => {
    cacheWriter.cancel();
    setDbPreviewReadOnly(false);
    setIsPreviewMode(false);
    setCurrentUser(null);
    setIsAuthenticated(false);
    setUsers([]);
    setLeads([]);
    setProjects([]);
    setAssignments([]);
    setCertificates([]);
    setAnnouncements([]);
    setPayouts([]);
    setApplicants([]);
    setAuditLogs([]);
    setSettings(INITIAL_SETTINGS);
    setResourcePagination({});
    failedResourcesRef.current.clear();
    for (const key of Array.from(loadedResourcesRef.current)) {
      if (!PUBLIC_ALLOWED_RESOURCES.has(key)) {
        loadedResourcesRef.current.delete(key);
      }
    }
    for (const key of Array.from(inFlightResourcesRef.current)) {
      if (!PUBLIC_ALLOWED_RESOURCES.has(key)) {
        inFlightResourcesRef.current.delete(key);
      }
    }
  }, [cacheWriter]);
  useEffect(() => {
    const flushOnHide = () => {
      if (document.visibilityState === 'hidden') cacheWriter.flush();
    };
    window.addEventListener('pagehide', cacheWriter.flush);
    document.addEventListener('visibilitychange', flushOnHide);
    return () => {
      window.removeEventListener('pagehide', cacheWriter.flush);
      document.removeEventListener('visibilitychange', flushOnHide);
      cacheWriter.flush();
    };
  }, [cacheWriter]);

  // ── PERF-001: Scoped Per-Page Data Loader, Pagination & Targeted Realtime ──
  const ensureResources = useCallback(
    async (
      resources: DataResource[],
      options?: { force?: boolean; authenticatedOverride?: boolean }
    ) => {
      if (!isSupabaseConfigured || !supabase || isPreviewModeRef.current) return;
      const authed = options?.authenticatedOverride ?? isAuthenticatedRef.current;
      const force = Boolean(options?.force);

      const needed = Array.from(new Set(resources)).filter((res) => {
        if (!authed && !PUBLIC_ALLOWED_RESOURCES.has(res)) return false;
        if (res === 'pinned_members' && loadedResourcesRef.current.has('site_content') && !force) {
          return false;
        }
        if (inFlightResourcesRef.current.has(res)) return false;
        if (!force && loadedResourcesRef.current.has(res)) return false;
        return true;
      });

      if (needed.length === 0) return;

      needed.forEach((res) => inFlightResourcesRef.current.add(res));
      setCloudSyncStatus('syncing');

      try {
        await Promise.all(
          needed.map(async (res) => {
            try {
              if (res === 'site_content') {
                const { data, error } = await dbService.fetchSiteContent();
                if (error) {
                  failedResourcesRef.current.add(res);
                  return;
                }
                failedResourcesRef.current.delete(res);
                loadedResourcesRef.current.add(res);
                if (data) {
                  setSiteContent(sanitizeSiteContent({ ...DEFAULT_SITE_CONTENT, ...data }));
                }
                return;
              }

              if (res === 'pinned_members') {
                const { ids, error } = await dbService.fetchPinnedMemberIds();
                if (error) {
                  failedResourcesRef.current.add(res);
                  return;
                }
                failedResourcesRef.current.delete(res);
                loadedResourcesRef.current.add(res);
                if (ids) {
                  setSiteContent((prev) => ({ ...prev, pinnedMemberIds: ids }));
                }
                return;
              }

              if (res === 'public_team') {
                const data = await dbService.fetchPublicTeamMembers();
                if (!data) {
                  failedResourcesRef.current.add(res);
                  return;
                }
                failedResourcesRef.current.delete(res);
                loadedResourcesRef.current.add(res);
                setPublicTeam(data);
                return;
              }

              if (res === 'settings') {
                const { data, error } = await dbService.fetchSettings();
                if (error) {
                  failedResourcesRef.current.add(res);
                  return;
                }
                failedResourcesRef.current.delete(res);
                loadedResourcesRef.current.add(res);
                if (data) setSettings(data);
                return;
              }

              if (PAGINATED_RESOURCES.has(res as PaginatedResource)) {
                const pRes = res as PaginatedResource;
                const result = await dbService.fetchTablePage(pRes, {
                  page: 0,
                  pageSize: DEFAULT_PAGE_SIZE,
                });
                if (result.error || !result.items) {
                  failedResourcesRef.current.add(res);
                  return;
                }
                failedResourcesRef.current.delete(res);
                loadedResourcesRef.current.add(res);
                setResourcePagination((prev) => ({
                  ...prev,
                  [pRes]: {
                    page: result.page,
                    pageSize: result.pageSize,
                    hasMore: result.hasMore,
                    loadingMore: false,
                    totalCount: result.totalCount,
                  },
                }));

                switch (pRes) {
                  case 'users':
                    setUsers(result.items);
                    syncIdCounter(result.items);
                    break;
                  case 'leads':
                    setLeads(result.items);
                    break;
                  case 'projects':
                    setProjects(result.items);
                    break;
                  case 'assignments':
                    setAssignments(result.items);
                    break;
                  case 'certificates':
                    setCertificates(result.items);
                    break;
                  case 'announcements':
                    setAnnouncements(result.items);
                    break;
                  case 'audit_logs':
                    setAuditLogs(result.items);
                    break;
                  case 'payouts':
                    setPayouts(result.items);
                    break;
                  case 'applicants':
                    setApplicants(result.items);
                    break;
                }
              }
            } finally {
              inFlightResourcesRef.current.delete(res);
            }
          })
        );
      } finally {
        setCloudSyncStatus(failedResourcesRef.current.size > 0 ? 'error' : 'ok');
      }
    },
    []
  );

  const loadMoreResource = useCallback(async (resource: PaginatedResource) => {
    if (!isSupabaseConfigured || !supabase || !isAuthenticatedRef.current || isPreviewModeRef.current) {
      return;
    }
    const currentMeta = resourcePagination[resource];
    if (!currentMeta || !currentMeta.hasMore || currentMeta.loadingMore) return;

    const nextPage = currentMeta.page + 1;
    setResourcePagination((prev) => ({
      ...prev,
      [resource]: { ...currentMeta, loadingMore: true },
    }));

    const result = await dbService.fetchTablePage(resource, {
      page: nextPage,
      pageSize: currentMeta.pageSize,
    });

    if (result.error || !result.items) {
      setResourcePagination((prev) => ({
        ...prev,
        [resource]: { ...currentMeta, loadingMore: false },
      }));
      return;
    }

    const incoming = result.items;
    switch (resource) {
      case 'users':
        setUsers((prev) => {
          const merged = mergeUniqueById(prev, incoming);
          syncIdCounter(merged);
          return merged;
        });
        break;
      case 'leads':
        setLeads((prev) => mergeUniqueById(prev, incoming));
        break;
      case 'projects':
        setProjects((prev) => mergeUniqueById(prev, incoming));
        break;
      case 'assignments':
        setAssignments((prev) => mergeUniqueById(prev, incoming));
        break;
      case 'certificates':
        setCertificates((prev) => mergeUniqueById(prev, incoming));
        break;
      case 'announcements':
        setAnnouncements((prev) => mergeUniqueById(prev, incoming));
        break;
      case 'audit_logs':
        setAuditLogs((prev) => mergeUniqueById(prev, incoming));
        break;
      case 'payouts':
        setPayouts((prev) => mergeUniqueById(prev, incoming));
        break;
      case 'applicants':
        setApplicants((prev) => mergeUniqueById(prev, incoming));
        break;
    }

    setResourcePagination((prev) => ({
      ...prev,
      [resource]: {
        page: result.page,
        pageSize: result.pageSize,
        hasMore: result.hasMore,
        loadingMore: false,
        totalCount: result.totalCount,
      },
    }));
  }, [resourcePagination]);

  const recomputeRealtimeTables = useCallback(() => {
    const tables = new Set<RealtimeTable>();
    for (const [res, count] of scopeCountsRef.current.entries()) {
      if (count <= 0) continue;
      const tbl = resourceToRealtimeTable(res);
      if (tbl) tables.add(tbl);
    }
    const sorted = Array.from(tables).sort();
    setActiveRealtimeTables((prev) =>
      prev.length === sorted.length && prev.every((t, i) => t === sorted[i]) ? prev : sorted
    );
  }, []);

  const registerDataScope = useCallback(
    (resources: DataResource[]) => {
      const unique = Array.from(new Set(resources));
      if (unique.length === 0) return () => {};

      unique.forEach((res) => {
        scopeCountsRef.current.set(res, (scopeCountsRef.current.get(res) || 0) + 1);
      });
      recomputeRealtimeTables();
      void ensureResources(unique);

      return () => {
        unique.forEach((res) => {
          const next = (scopeCountsRef.current.get(res) || 1) - 1;
          if (next <= 0) {
            scopeCountsRef.current.delete(res);
          } else {
            scopeCountsRef.current.set(res, next);
          }
        });
        recomputeRealtimeTables();
      };
    },
    [ensureResources, recomputeRealtimeTables]
  );

  // When auth transitions to signed-in on an already-mounted route, load any scoped resources immediately.
  useEffect(() => {
    if (!isAuthenticated || isPreviewMode) return;
    const activeResources = Array.from(scopeCountsRef.current.keys());
    if (activeResources.length > 0) {
      void ensureResources(activeResources, { authenticatedOverride: true });
    }
  }, [isAuthenticated, isPreviewMode, ensureResources]);

  // ── Cross-tab BroadcastChannel Mesh (no DB refetch on mount) ──────────────
  useEffect(() => {
    const unsubscribeMesh = realtimeSync.subscribe((payload) => {
      if (payload.type === 'USERS_UPDATED' && Array.isArray(payload.data)) {
        setUsers(payload.data);
        setCurrentUser((prev) => {
          if (!prev) return prev;
          const updated = payload.data.find((u: any) => u.id === prev.id);
          return updated || prev;
        });
      } else if (payload.type === 'PROFILE_UPDATED' && payload.data) {
        const { userId, updates } = payload.data;
        setUsers((prev) =>
          prev.map((u) => (u.id === userId ? { ...u, ...updates } : u))
        );
        setCurrentUser((prev) =>
          prev && prev.id === userId ? { ...prev, ...updates } : prev
        );
      } else if (payload.type === 'CMS_UPDATED' && payload.data) {
        setSiteContent((prev) => ({ ...prev, ...payload.data }));
      } else if (payload.type === 'LOGOUT') {
        clearSensitiveBrowserStorage();
        resetPrivatePortalState();
        setAuthLoading(false);
      }
    });

    return () => {
      unsubscribeMesh();
    };
  }, [resetPrivatePortalState]);

  const applyRealtimeTableEvent = useCallback((table: RealtimeTable, payload: RealtimeRowPayload) => {
    const eventType = String(payload?.eventType || '').toUpperCase();
    switch (table) {
      case 'users':
        setUsers((prev) => applyRealtimeRowChange(prev, payload, mapUserFromDb));
        if ((eventType === 'INSERT' || eventType === 'UPDATE') && payload?.new?.id) {
          const mapped = mapUserFromDb(payload.new);
          setCurrentUser((prev) => (prev && prev.id === mapped.id ? mapped : prev));
        }
        break;
      case 'leads':
        setLeads((prev) => applyRealtimeRowChange(prev, payload, mapLeadFromDb));
        break;
      case 'projects':
        setProjects((prev) => applyRealtimeRowChange(prev, payload, mapProjectFromDb));
        break;
      case 'assignments':
        setAssignments((prev) => applyRealtimeRowChange(prev, payload, mapAssignmentFromDb));
        break;
      case 'certificates':
        setCertificates((prev) => applyRealtimeRowChange(prev, payload, mapCertFromDb));
        break;
      case 'announcements':
        setAnnouncements((prev) => applyRealtimeRowChange(prev, payload, mapAnnouncementFromDb));
        break;
      case 'audit_logs':
        setAuditLogs((prev) => applyRealtimeRowChange(prev, payload, mapAuditLogFromDb));
        break;
      case 'payouts':
        setPayouts((prev) => applyRealtimeRowChange(prev, payload, mapPayoutFromDb));
        break;
      case 'applicants':
        setApplicants((prev) => applyRealtimeRowChange(prev, payload, mapApplicantFromDb));
        break;
      case 'site_content':
        if (
          (eventType === 'INSERT' || eventType === 'UPDATE') &&
          payload?.new?.id === 'primary_cms' &&
          payload?.new?.data
        ) {
          setSiteContent(sanitizeSiteContent({ ...DEFAULT_SITE_CONTENT, ...payload.new.data }));
        }
        break;
      case 'settings':
        if (
          (eventType === 'INSERT' || eventType === 'UPDATE') &&
          payload?.new?.id === 'global'
        ) {
          setSettings(mapSettingsFromDb(payload.new));
        }
        break;
    }
  }, []);

  // Subscribe to Supabase Realtime ONLY when authenticated AND ONLY for tables the active page uses.
  const realtimeTablesKey = activeRealtimeTables.join(',');
  useEffect(() => {
    const sb = supabase;
    if (!isSupabaseConfigured || !sb || !isAuthenticated || isPreviewMode || !realtimeTablesKey) {
      return;
    }
    const tables = realtimeTablesKey.split(',') as RealtimeTable[];
    let channel = sb.channel(`portal-rt-${realtimeTablesKey}`);
    for (const table of tables) {
      channel = channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table },
        (payload) => {
          applyRealtimeTableEvent(table, payload as RealtimeRowPayload);
        }
      );
    }
    channel.subscribe();

    return () => {
      sb.removeChannel(channel);
    };
  }, [isAuthenticated, isPreviewMode, realtimeTablesKey, applyRealtimeTableEvent]);

  // SEC-001 / SEC-013: Single source of truth for auth session & cross-tab sign-out via Supabase Auth
  useEffect(() => {
    scrubLegacySensitiveStorage();

    if (isPreviewMode) {
      setAuthLoading(false);
      return;
    }

    const sb = supabase;
    if (!isSupabaseConfigured || !sb) {
      setCurrentUser(null);
      setIsAuthenticated(false);
      setAuthLoading(false);
      return;
    }

    let active = true;
    const resolveSession = async (session: { user?: { id: string } } | null, clearStorageOnSignOut = false) => {
      const reqId = ++authReqIdRef.current;
      if (!session?.user?.id) {
        if (!active || reqId !== authReqIdRef.current) return;
        if (clearStorageOnSignOut) {
          clearSensitiveBrowserStorage();
          resetPrivatePortalState();
        } else {
          setCurrentUser(null);
          setIsAuthenticated(false);
        }
        setAuthLoading(false);
        return;
      }

      const { user: profile, error: fetchErr } = await dbService.fetchUserByAuthId(session.user.id);
      if (!active || reqId !== authReqIdRef.current) return;

      if (!profile) {
        await sb.auth.signOut().catch(() => {});
        clearSensitiveBrowserStorage();
        resetPrivatePortalState();
        if (!active || reqId !== authReqIdRef.current) return;
        setAuthError(fetchErr ? 'Unable to load account profile. Please try again.' : 'Account not set up, contact admin');
        setAuthLoading(false);
        return;
      }

      if (profile.status === 'suspended') {
        await sb.auth.signOut().catch(() => {});
        clearSensitiveBrowserStorage();
        resetPrivatePortalState();
        if (!active || reqId !== authReqIdRef.current) return;
        setAuthError('This account has been suspended by Executive Management.');
        setAuthLoading(false);
        return;
      }

      setAuthError(null);
      setCurrentUser(profile);
      setIsAuthenticated(true);
      setAuthLoading(false);
    };

    sb.auth.getSession().then(({ data }) => {
      resolveSession(data.session, false);
    });

    const { data: { subscription } } = sb.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || !session) {
        resolveSession(null, true);
        return;
      }
      resolveSession(session, false);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [isPreviewMode, resetPrivatePortalState]);

  const retryCloudSync = useCallback(() => {
    const activeResources = Array.from(scopeCountsRef.current.keys());
    if (activeResources.length === 0) return;
    void ensureResources(activeResources, { force: true });
  }, [ensureResources]);

  // SEC-013: Only cache non-sensitive public CMS content locally (never users, leads, payouts, applicants, or audit logs).
  useEffect(() => {
    if (isPreviewMode) return;
    cacheWriter.schedule(`${LOCAL_STORAGE_KEY}_site_content`, siteContent);
  }, [siteContent, cacheWriter, isPreviewMode]);

  // PERF-003: latest CMS content, so CMS writes can be built outside state updaters without
  // ever persisting an older copy (which could roll back newer edits in the database).
  const siteContentRef = useRef<SiteContent>(siteContent);
  useEffect(() => {
    siteContentRef.current = siteContent;
  }, [siteContent]);

  // Applies a pure CMS change to the latest content. Returns the new content, or null if unchanged.
  // The caller persists / broadcasts the result (never inside the updater).
  const commitSiteContent = (change: (prev: SiteContent) => SiteContent): SiteContent | null => {
    const base = siteContentRef.current;
    const next = change(base);
    if (next === base) return null;
    siteContentRef.current = next;
    // If state moved on since `base` (e.g. a realtime update), apply the same change to it.
    setSiteContent(prev => (prev === base ? next : change(prev)));
    return next;
  };

  // Auth Handlers
  const currentTier = getUserRoleTier(currentUser);

  // ── SINGLE GATE FOR ALL site_content WRITES ──
  // Only a logged-in admin (ceo / manager / role==='management') may persist CMS
  // content (case studies included). Must be logged in: when logged out,
  // currentUser falls back to the CEO seed account, so the role check alone is not enough.
  // NOTE: client-side only; the database must enforce the same rule
  // (docs/ui-changes/sql/case-study-rls.sql).
  const canWriteSiteContent = (): boolean =>
    isAuthenticated && PERMISSIONS.canEditWebsiteContent(currentTier, currentUser);

  const persistSiteContent = (content: SiteContent): boolean => {
    if (!canWriteSiteContent()) {
      console.warn('[CMS] Blocked site_content write: current user is not an admin.');
      return false;
    }
    dbService.saveSiteContent(content).then((res) => {
      if (!res.success) {
        showToast(
          `Your changes were not saved to the database (${res.error || 'permission denied'}). Reload and try again, or contact an administrator.`,
          'error',
          'Save failed',
          8000
        );
      }
    });
    return true;
  };

  const loginWithEmail = async (email: string, password: string): Promise<{ success: boolean; error?: string }> => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      return { success: false, error: 'Please enter your registered email address.' };
    }
    if (!password) {
      return { success: false, error: 'Password is required to authenticate.' };
    }
    if (!isSupabaseConfigured || !supabase) {
      return { success: false, error: 'Authentication service is not configured.' };
    }

    setAuthError(null);
    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });

    if (error || !data?.session?.user) {
      return { success: false, error: 'Email or password is incorrect.' };
    }

    const { user: profile, error: fetchErr } = await dbService.fetchUserByAuthId(data.session.user.id);
    if (!profile) {
      await supabase.auth.signOut();
      const msg = fetchErr ? 'Unable to load account profile. Please try again.' : 'Account not set up, contact admin';
      setAuthError(msg);
      return { success: false, error: msg };
    }

    if (profile.status === 'suspended') {
      await supabase.auth.signOut();
      const msg = 'This account has been suspended by Executive Management.';
      setAuthError(msg);
      return { success: false, error: msg };
    }

    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(PREVIEW_STORAGE_KEY);
    }
    setDbPreviewReadOnly(false);
    setIsPreviewMode(false);
    setAuthError(null);
    setCurrentUser(profile);
    setIsAuthenticated(true);
    return { success: true };
  };

  const enterPreviewRole = (tier: UserRoleTier) => {
    if (!isLocalPreviewAllowed()) return;
    const previewUser = getPreviewUserByTier(tier);
    if (!previewUser) return;
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(PREVIEW_STORAGE_KEY, tier);
    }
    setDbPreviewReadOnly(true);
    setIsPreviewMode(true);
    setCurrentUser(previewUser);
    setIsAuthenticated(true);
  };

  const exitPreviewMode = () => {
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(PREVIEW_STORAGE_KEY);
    }
    setDbPreviewReadOnly(false);
    setIsPreviewMode(false);
    setIsAuthenticated(false);
    setCurrentUser(null);
  };


  // LOGIC-007: Single inactivity timer for authenticated portal sessions only.
  useEffect(() => {
    if (!isAuthenticated || !currentUser) return;
    const timer = createInactivityTimer({
      timeoutMs: SESSION_INACTIVITY_TIMEOUT_MS,
      onTimeout: () => {
        void logoutRef.current().then(() => {
          showToast('You have been logged out due to inactivity.', 'info', 'Session Expired');
        });
      },
    });
    return () => {
      timer.stop();
    };
  }, [isAuthenticated, currentUser, showToast]);

  const logout = async () => {
    cacheWriter.cancel();
    if (isPreviewMode) {
      exitPreviewMode();
      clearSensitiveBrowserStorage();
      resetPrivatePortalState();
      realtimeSync.broadcast('LOGOUT', null);
      return;
    }
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
    clearSensitiveBrowserStorage();
    resetPrivatePortalState();
    realtimeSync.broadcast('LOGOUT', null);
  };
  logoutRef.current = logout;

  const changePassword = async (newPassword: string): Promise<{ success: boolean; error?: string }> => {
    const check = validatePassword(newPassword);
    if (!check.valid) {
      return { success: false, error: check.error || 'Invalid password.' };
    }
    if (!isSupabaseConfigured || !supabase || !currentUser) {
      return { success: false, error: 'No active authenticated session.' };
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      return { success: false, error: error.message || 'Failed to update password.' };
    }
    const updatedUser = { ...currentUser, forcePasswordChange: false };
    setUsers(prev => prev.map(u => u.id === currentUser.id ? updatedUser : u));
    setCurrentUser(updatedUser);
    await dbService.clearFirstLoginFlag(currentUser.id);
    return { success: true };
  };

  const requestPasswordReset = async (email: string): Promise<{ success: boolean; message: string }> => {
    if (isPreviewReadOnlySession() || isPreviewMode) {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return { success: false, message: 'Please enter a valid email address.' };
      }
      return {
        success: true,
        message: GENERIC_RESET_MESSAGE
      };
    }

    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://www.digihust.tech';
    return requestSupabasePasswordReset(isSupabaseConfigured ? supabase : null, email, `${origin}/reset-password`);
  };

  // ── CEO MASTER USER & SECURITY GOVERNANCE ─────────────────────────────────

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
    setUsers(prev => {
      const nextUsers = [createdUser, ...prev];
      realtimeSync.broadcast('USERS_UPDATED', nextUsers);
      return nextUsers;
    });

    showToast(`Invitation sent to ${createdUser.email} (${createdUser.memberId}).`, 'success', 'Member Invited');
    return { success: true, newUser: createdUser };
  };

  // LOGIC-005: record audit log with DB-generated UUID primary key.
  const recordAuditLog = (entry: Omit<SecurityAuditLog, 'id' | 'timestamp'>) => {
    const timestamp = new Date().toISOString();
    const tempId = newClientId('audit-tmp');
    const optimistic: SecurityAuditLog = { id: tempId, timestamp, ...entry };
    setAuditLogs(prev => [optimistic, ...prev]);
    dbService.insertAuditLog({ timestamp, ...entry }).then((res) => {
      if (res.success && res.log) {
        setAuditLogs(prev => prev.map(a => (a.id === tempId ? res.log! : a)));
      }
    });
  };

  const deleteUserAccount = (targetUserId: string, reason: string = 'Account removed by Management'): { success: boolean; error?: string } => {
    if (!currentUser || (!PERMISSIONS.canDeleteUserAccount(currentTier) && currentUser.role !== 'management')) {
      return { success: false, error: 'Access Denied: Only CEO Master or Management authority can remove user accounts.' };
    }

    const targetUser = users.find(u => u.id === targetUserId);
    if (!targetUser) return { success: false, error: 'User not found.' };

    if (targetUser.id === currentUser.id) {
      return { success: false, error: 'Cannot remove the active logged-in master administrator account.' };
    }

    setUsers(prev => prev.filter(u => u.id !== targetUserId));
    realtimeSync.broadcast('USERS_UPDATED', users.filter(u => u.id !== targetUserId));
    dbService.deleteUser(targetUserId);

    // Also remove from CMS team members showcase if present
    const targetName = targetUser.name.toLowerCase().trim();
    const updatedSiteContent = commitSiteContent((prev) => {
      const team = prev.teamMembers || [];
      const updatedTeamMembers = team.filter(
        tm => tm.id !== targetUserId && tm.name.toLowerCase().trim() !== targetName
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
      details: `Permanently removed account for ${targetUser.name} (${targetUser.memberId}). Reason: ${reason}`
    });

    showToast(`Removed member ${targetUser.name} from the platform database.`, 'success', 'Member Deleted');
    return { success: true };
  };

  const resetUserPasswordByCeo = async (targetUserId: string): Promise<{ success: boolean; error?: string }> => {
    if (!currentUser || !PERMISSIONS.canResetAnyPassword(currentTier)) {
      return { success: false, error: 'Access Denied: Only CEO Master authority can reset user credentials.' };
    }

    const targetUser = users.find(u => u.id === targetUserId);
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
      details: `CEO dispatched Supabase password recovery email for ${targetUser.name} (${targetUser.memberId}).`
    });

    return { success: true };
  };

  const toggleUserAccountStatus = (targetUserId: string, reason: string): { success: boolean; error?: string } => {
    if (!PERMISSIONS.canDistributeRoles(currentTier)) {
      return { success: false, error: 'Access Denied: Only CEO Master authority can alter user account status.' };
    }

    const targetUser = users.find(u => u.id === targetUserId);
    if (!targetUser) return { success: false, error: 'User not found.' };

    const newStatus: UserStatus = targetUser.status === 'active' ? 'suspended' : 'active';
    const updatedUser: User = { ...targetUser, status: newStatus };
    setUsers(prev => prev.map(u => u.id === targetUserId ? updatedUser : u));
    dbService.updateUser(updatedUser);

    recordAuditLog({
      actorId: currentUser?.id || '',
      actorName: currentUser?.name || 'System',
      actorRole: currentTier,
      action: newStatus === 'suspended' ? 'ACCOUNT_SUSPENDED' : 'ROLE_MODIFIED',
      targetId: targetUser.id,
      targetName: targetUser.name,
      details: `Changed account status to ${newStatus}. Reason: ${reason}`
    });

    return { success: true };
  };

  const setDelegatedPermissions = (targetUserId: string, permissions: string[]): { success: boolean; error?: string } => {
    if (!PERMISSIONS.canDistributeRoles(currentTier)) {
      return { success: false, error: 'Access Denied: Only CEO Master authority can assign delegated permissions.' };
    }

    const targetUser = users.find(u => u.id === targetUserId);
    if (!targetUser) return { success: false, error: 'User not found.' };

    const updatedUser: User = { ...targetUser, delegatedPermissions: permissions };
    setUsers(prev => prev.map(u => u.id === targetUserId ? updatedUser : u));
    dbService.updateUser(updatedUser);

    recordAuditLog({
      actorId: currentUser?.id || '',
      actorName: currentUser?.name || 'System',
      actorRole: currentTier,
      action: 'PERMISSIONS_UPDATED',
      targetId: targetUserId,
      targetName: targetUser.name,
      details: `Delegated permissions updated: ${permissions.join(', ')}`
    });

    return { success: true };
  };

  // Lead Submission
  const submitLead = async (leadData: Omit<Lead, 'id' | 'createdAt' | 'status' | 'submittedByUserId' | 'submittedByUserName'>) => {
    const leadDraft: Omit<Lead, 'id'> = {
      ...leadData,
      status: settings.autoApproveLeads ? 'under_review' : 'new_lead',
      // LOGIC-006: public submission, never attributed to the device's current user
      submittedByUserId: PUBLIC_LEAD_ASSIGNED_TO ?? '',
      submittedByUserName: 'Website Visitor',
      createdAt: new Date().toISOString()
    };
    const tempId = newClientId('lead-tmp');
    const optimisticLead: Lead = { ...leadDraft, id: tempId };
    setLeads(prev => [optimisticLead, ...prev]);
    const result = await dbService.insertLead(leadDraft);
    if (!result.success) {
      // LOGIC-002: roll back the optimistic row; the caller shows the error
      setLeads(prev => prev.filter(l => l.id !== tempId));
    }
    return result;
  };

  const updateLeadStatus = async (leadId: string, newStatus: PipelineStage): Promise<{ success: boolean; error?: string }> => {
    const previousStatus = leads.find(l => l.id === leadId)?.status;
    setLeads(prev => prev.map(l => l.id === leadId ? { ...l, status: newStatus } : l));
    const result = await dbService.updateLead(leadId, { status: newStatus });
    if (!result.success) {
      // LOGIC-002: roll back and report
      if (previousStatus !== undefined) {
        setLeads(prev => prev.map(l => l.id === leadId ? { ...l, status: previousStatus } : l));
      }
      showToast(result.error || 'The inquiry status could not be saved. Please try again.', 'error', 'Update Failed');
      return result;
    }
    showToast(`Inquiry status updated to ${newStatus.replace('_', ' ').toUpperCase()}`, 'info', 'Status Updated');
    return result;
  };

  const deleteLead = async (leadId: string): Promise<{ success: boolean; error?: string }> => {
    const index = leads.findIndex(l => l.id === leadId);
    const removed = index >= 0 ? leads[index] : undefined;
    setLeads(prev => prev.filter(l => l.id !== leadId));
    const result = await dbService.deleteLead(leadId);
    if (!result.success) {
      // LOGIC-002: put the row back where it was and report
      if (removed) {
        setLeads(prev => {
          if (prev.some(l => l.id === leadId)) return prev;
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
    const lead = leads.find(l => l.id === leadId);
    if (!lead) {
      showToast('This lead no longer exists. Refresh and try again.', 'error', 'Conversion Failed');
      return { success: false, error: 'Lead not found.' };
    }
    const previousLeadStatus = lead.status;

    const leader = users.find(u => u.id === assignedLeaderId);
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
      createdAt: new Date().toISOString()
    };
    const tempId = newClientId('proj-tmp');
    const optimisticProject: Project = { ...projectDraft, id: tempId };

    setProjects(prev => [optimisticProject, ...prev]);
    setLeads(prev => prev.map(l => l.id === leadId ? { ...l, status: 'assigned' } : l));

    const projectResult = await dbService.insertProject(projectDraft);
    if (!projectResult.success || !projectResult.project) {
      // LOGIC-002: nothing was saved; undo both optimistic changes and report
      setProjects(prev => prev.filter(p => p.id !== tempId));
      setLeads(prev => prev.map(l => l.id === leadId ? { ...l, status: previousLeadStatus } : l));
      showToast(projectResult.error || 'The project could not be created. Please try again.', 'error', 'Conversion Failed');
      return { success: false, error: projectResult.error || 'Project could not be created.' };
    }

    const savedProject: Project = {
      ...optimisticProject,
      id: projectResult.project.id,
      createdAt: projectResult.project.createdAt,
    };
    setProjects(prev => prev.map(p => (p.id === tempId ? savedProject : p)));

    const leadResult = await dbService.updateLead(leadId, { status: 'assigned' });
    if (!leadResult.success) {
      // LOGIC-002: the project is saved; only the lead status is rolled back
      setLeads(prev => prev.map(l => l.id === leadId ? { ...l, status: previousLeadStatus } : l));
      showToast('The project was created, but the lead status could not be updated. Set it to "Converted to Sprint" manually.', 'warning', 'Lead Not Updated');
    }
    return { success: true };
  };

  // LOGIC-002: optimistic project change, awaited save, rollback + error toast on failure.
  // The saved row is built outside the state updater (updaters stay side-effect free).
  const persistProjectChange = async (
    projectId: string,
    change: (p: Project) => Project,
    errorTitle: string,
    errorMessage: string
  ): Promise<{ success: boolean; error?: string }> => {
    const previous = projects.find(p => p.id === projectId);
    if (!previous) {
      showToast('This project no longer exists. Refresh and try again.', 'error', errorTitle);
      return { success: false, error: 'Project not found.' };
    }
    const updated = change(previous);
    setProjects(prev => prev.map(p => (p.id === projectId ? updated : p)));
    const result = await dbService.updateProject(updated);
    if (!result.success) {
      // Roll back only if nothing replaced this project in the meantime
      setProjects(prev => prev.map(p => (p === updated ? previous : p)));
      showToast(result.error || errorMessage, 'error', errorTitle);
    }
    return result;
  };

  const assignProjectTeam = (projectId: string, projectAssignments: ProjectAssignment[]) =>
    persistProjectChange(
      projectId,
      p => ({ ...p, assignments: projectAssignments, status: 'in_progress' as PipelineStage }),
      'Team Not Saved',
      'The project team could not be saved. Please try again.'
    );

  const updateProjectStatus = (projectId: string, newStatus: PipelineStage) =>
    persistProjectChange(
      projectId,
      p => ({
        ...p,
        status: newStatus,
        completedAt: newStatus === 'completed' ? new Date().toISOString() : p.completedAt,
        paidAt: newStatus === 'paid' ? new Date().toISOString() : p.paidAt
      }),
      'Update Failed',
      'The project status could not be saved. Please try again.'
    );

  const deleteProject = async (projectId: string): Promise<{ success: boolean; error?: string }> => {
    const index = projects.findIndex(p => p.id === projectId);
    const removed = index >= 0 ? projects[index] : undefined;
    setProjects(prev => prev.filter(p => p.id !== projectId));
    const result = await dbService.deleteProject(projectId);
    if (!result.success) {
      // LOGIC-002: put the project back where it was and report
      if (removed) {
        setProjects(prev => {
          if (prev.some(p => p.id === projectId)) return prev;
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
      notes
    };

    return persistProjectChange(
      projectId,
      p => ({ ...p, deliverables: [newDeliverable, ...p.deliverables] }),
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
      timestamp: new Date().toISOString()
    };

    // PERF-003: build the saved row outside the state updater (updaters stay side-effect free)
    const current = projects.find(p => p.id === projectId);
    if (!current) return;
    const updated = { ...current, comments: [...current.comments, newComment] };
    setProjects(prev => prev.map(p => (p.id === projectId ? updated : p)));
    dbService.updateProject(updated);
  };

  const releaseProjectPayout = (projectId: string) => {
    const project = projects.find(p => p.id === projectId);
    if (!project || project.status === 'paid') return;

    const group = groups.find(g => g.id === project.groupId);
    const groupName = group ? group.name : 'Squad';

    const netRev = project.netRevenue;
    const mgmtAmount = (netRev * project.splitManagementPct) / 100;
    const leaderAmount = (netRev * project.splitLeaderPct) / 100;
    const freelancerPool = (netRev * project.splitFreelancerPct) / 100;
    const paidAt = new Date().toISOString();

    const payoutDrafts: Array<Omit<Payout, 'id'>> = [];

    // Management share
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
      paidAt
    });

    // Leader share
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
      paidAt
    });

    // Freelancer/Member shares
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
        paidAt
      });
    });

    const optimisticPayouts: Payout[] = payoutDrafts.map((draft) => ({
      ...draft,
      id: newClientId('pay-tmp'),
    }));
    const tempIds = new Set(optimisticPayouts.map((p) => p.id));

    setPayouts(prev => [...optimisticPayouts, ...prev]);
    // Persist every payout to Supabase cloud (PERF-003: one request; LOGIC-005: DB assigns IDs)
    dbService.insertPayouts(payoutDrafts).then((res) => {
      if (res.success && res.payouts) {
        setPayouts(prev => [...res.payouts!, ...prev.filter(p => !tempIds.has(p.id))]);
      } else {
        setPayouts(prev => prev.filter(p => !tempIds.has(p.id)));
        showToast(res.error || 'Failed to record payouts.', 'error', 'Payout Failed');
      }
    });
    updateProjectStatus(projectId, 'paid');
  };

  // ── ASSIGNMENT WORKSPACE ACTIONS ───────────────────────────────────────────

  // PERF-003: build the saved row outside the state updater (updaters stay side-effect free)
  const saveAssignmentChange = (assignmentId: string, change: (a: Assignment) => Assignment) => {
    const current = assignments.find(a => a.id === assignmentId);
    if (!current) return;
    const updated = change(current);
    setAssignments(prev => prev.map(a => (a.id === assignmentId ? updated : a)));
    const isAdmin = currentTier === 'ceo' || currentTier === 'manager' || currentUser?.role === 'management';
    dbService.updateAssignment(updated, { isAdmin });
  };

  const createAssignment = (assignmentData: Omit<Assignment, 'id' | 'createdAt' | 'subTasks' | 'milestones' | 'deliverables' | 'comments'>) => {
    const assignmentDraft: Omit<Assignment, 'id'> = {
      ...assignmentData,
      subTasks: [],
      milestones: [],
      deliverables: [],
      comments: [],
      createdAt: new Date().toISOString()
    };
    const tempId = newClientId('asgn-tmp');
    const optimisticAssignment: Assignment = { ...assignmentDraft, id: tempId };
    setAssignments(prev => [optimisticAssignment, ...prev]);
    dbService.insertAssignment(assignmentDraft).then((res) => {
      if (res.success && res.assignment) {
        setAssignments(prev => prev.map(a => (a.id === tempId ? res.assignment! : a)));
      } else {
        setAssignments(prev => prev.filter(a => a.id !== tempId));
        showToast(res.error || 'Could not create assignment.', 'error', 'Assignment Failed');
      }
    });
  };

  const updateAssignmentStatus = (assignmentId: string, newStatus: PipelineStage) => {
    saveAssignmentChange(assignmentId, a => ({ ...a, status: newStatus }));
  };

  const deleteAssignment = (assignmentId: string) => {
    setAssignments(prev => prev.filter(a => a.id !== assignmentId));
    dbService.deleteAssignment(assignmentId);
    showToast('Sprint assignment removed from workspace.', 'info', 'Assignment Deleted');
  };

  const addSubTask = (assignmentId: string, title: string, assignedMemberId: string, dueDate?: string) => {
    const member = users.find(u => u.id === assignedMemberId);
    const newSubTask: SubTask = {
      id: newClientId('st'),
      title,
      assignedMemberId,
      assignedMemberName: member ? member.name : 'Assigned Member',
      status: 'todo',
      dueDate
    };
    saveAssignmentChange(assignmentId, a => ({ ...a, subTasks: [...a.subTasks, newSubTask] }));
  };

  const toggleSubTask = (assignmentId: string, subTaskId: string) => {
    saveAssignmentChange(assignmentId, a => ({
      ...a,
      subTasks: a.subTasks.map(st => {
        if (st.id === subTaskId) {
          const nextStatus = st.status === 'completed' ? 'in_progress' : 'completed';
          return { ...st, status: nextStatus as any };
        }
        return st;
      })
    }));
  };

  const addMilestone = (assignmentId: string, title: string, targetDate: string) => {
    const newMilestone: Milestone = {
      id: newClientId('m'),
      title,
      targetDate,
      isCompleted: false
    };
    saveAssignmentChange(assignmentId, a => ({ ...a, milestones: [...a.milestones, newMilestone] }));
  };

  const toggleMilestone = (assignmentId: string, milestoneId: string) => {
    saveAssignmentChange(assignmentId, a => ({
      ...a,
      milestones: a.milestones.map(m => m.id === milestoneId ? { ...m, isCompleted: !m.isCompleted } : m)
    }));
  };

  const addAssignmentDeliverable = (assignmentId: string, title: string, linkUrl?: string, notes?: string) => {
    const newDeliverable: Deliverable = {
      id: newClientId('del'),
      title,
      linkUrl,
      submittedByUserId: currentUser?.id || '',
      submittedByUserName: currentUser?.name || 'System',
      submittedAt: new Date().toISOString(),
      status: 'pending',
      notes
    };
    saveAssignmentChange(assignmentId, a => ({ ...a, deliverables: [newDeliverable, ...a.deliverables] }));
  };

  const addAssignmentComment = (assignmentId: string, text: string) => {
    const newComment: Comment = {
      id: newClientId('c'),
      userId: currentUser?.id || '',
      userName: currentUser?.name || 'System',
      userAvatar: currentUser?.avatarUrl,
      userRole: currentUser?.roleTier || currentUser?.role || 'member',
      text,
      timestamp: new Date().toISOString()
    };
    saveAssignmentChange(assignmentId, a => ({ ...a, comments: [...a.comments, newComment] }));
  };

  // ── CERTIFICATE & TEMPLATE ACTIONS ────────────────────────────────────────

  const certificateTemplates = (siteContent?.certificateTemplates && siteContent.certificateTemplates.length > 0)
    ? siteContent.certificateTemplates
    : (DEFAULT_SITE_CONTENT.certificateTemplates || []);

  const defaultFallbackTemplate: CertificateTemplate = certificateTemplates[0] || {
    id: 'tpl-offer',
    name: 'Internship Offer Letter',
    type: 'offer_letter',
    documentTitle: 'Internship Offer Letter',
    badgeText: 'Official Verified Offer',
    defaultDuration: '45 Days (Remote)',
    introParagraph: 'We are pleased to offer you a 45-day internship at DigiHust as a {{roleTitle}}. This period will serve as both a learning opportunity and a practical evaluation for potential inclusion in our core managed squads.',
    bulletPoints: [
      'Quality of work',
      'Meeting deadlines',
      'Communication & teamwork',
      'Problem-solving',
      'Ability to follow client requirements'
    ],
    revenueClause: 'Successful interns may be selected for the DigiHust core team and assigned real client projects. Compensation will be project-based, with independent project contributors generally receiving 65–70% of the project budget, according to DigiHust\'s revenue-sharing policy.',
    closingParagraph: 'This internship does not guarantee permanent placement. Continued collaboration will be based on performance, reliability, professionalism, and project requirements. We look forward to having you on board.',
    signatoryName: 'Mahad Abbas',
    signatoryTitle: 'Founder & CEO',
    watermarkText: 'DigiHust',
    contactEmail: 'contact@digihust.com',
    contactPhone: '+92 300 1234567',
    contactAddress: 'Islamabad / Global Remote Operations',
    createdAt: '2026-08-20'
  };

  const createCertificateTemplate = (templateData: Omit<CertificateTemplate, 'id' | 'createdAt'>): CertificateTemplate => {
    const newTpl: CertificateTemplate = {
      ...templateData,
      id: newClientId('tpl'),
      createdAt: new Date().toISOString().split('T')[0]
    };

    const newContent = commitSiteContent((prev) => ({
      ...prev,
      certificateTemplates: [...(prev.certificateTemplates || certificateTemplates), newTpl]
    }));
    if (newContent) persistSiteContent(newContent);

    recordAuditLog({
      actorId: currentUser?.id || '',
      actorName: currentUser?.name || 'System',
      actorRole: currentTier,
      action: 'CMS_UPDATED',
      details: `Created new certificate template: ${newTpl.name}`
    });

    return newTpl;
  };

  const updateCertificateTemplate = (templateId: string, updates: Partial<CertificateTemplate>) => {
    const newContent = commitSiteContent((prev) => ({
      ...prev,
      certificateTemplates: (prev.certificateTemplates || certificateTemplates).map(t => t.id === templateId ? { ...t, ...updates } : t)
    }));
    if (newContent) persistSiteContent(newContent);
  };

  const deleteCertificateTemplate = (templateId: string) => {
    const newContent = commitSiteContent((prev) => ({
      ...prev,
      certificateTemplates: (prev.certificateTemplates || certificateTemplates).filter(t => t.id !== templateId)
    }));
    if (newContent) persistSiteContent(newContent);
  };

  const generateMemberCertificate = async (
    memberId: string,
    templateId?: string,
    overrides?: Partial<Certificate>
  ): Promise<Certificate | null> => {
    const member = users.find(u => u.id === memberId);
    const template = certificateTemplates.find(t => t.id === templateId) || certificateTemplates[0] || defaultFallbackTemplate;

    const certDraft: Omit<Certificate, 'id' | 'qrCodeUrl'> = {
      templateId: template?.id,
      memberId: member?.id || memberId,
      memberName: member?.name || overrides?.memberName || 'Specialist',
      memberDghId: member?.memberId || overrides?.memberDghId || 'DGH2600101',
      type: template?.type || overrides?.type || 'offer_letter',
      documentTitle: overrides?.documentTitle || template?.documentTitle || template?.name,
      roleTitle: overrides?.roleTitle || member?.title || 'Specialist',
      startDate: overrides?.startDate || new Date().toISOString().split('T')[0],
      endDate: overrides?.endDate,
      issuedDate: new Date().toISOString().split('T')[0],
      status: 'valid',
      clientName: overrides?.clientName || 'DigiHust Engineering Squad Core',
      projectDetails: overrides?.projectDetails || 'Assigned to enterprise trial milestones and client deliverables under managed SLA standards.',
      issuedBy: `${currentUser?.name || 'Management'}, ${currentUser?.roleTier?.toUpperCase() || 'Management'}`,
      durationText: overrides?.durationText || template?.defaultDuration || '45 Days (Remote)',
      stipendTerms: overrides?.stipendTerms || template?.revenueClause,
      evaluationCriteria: overrides?.evaluationCriteria || template?.bulletPoints,
      introParagraph: overrides?.introParagraph || template?.introParagraph,
      closingParagraph: overrides?.closingParagraph || template?.closingParagraph,
      signatoryName: overrides?.signatoryName || template?.signatoryName || 'Mahad Abbas',
      signatoryTitle: overrides?.signatoryTitle || template?.signatoryTitle || 'Founder & CEO',
      watermarkText: overrides?.watermarkText || template?.watermarkText || 'DigiHust',
      contactEmail: overrides?.contactEmail || template?.contactEmail || 'contact@digihust.com',
      contactPhone: overrides?.contactPhone || template?.contactPhone || '+92 300 1234567',
      contactAddress: overrides?.contactAddress || template?.contactAddress || 'Islamabad / Global Remote Operations',
      ...overrides
    };

    const res = await dbService.insertCertificate(certDraft);
    if (!res.success || !res.certificate) {
      showToast(res.error || 'Failed to generate certificate.', 'error', 'Certificate Failed');
      return null;
    }

    const newCert = res.certificate;
    setCertificates(prev => [newCert, ...prev]);

    recordAuditLog({
      actorId: currentUser?.id || '',
      actorName: currentUser?.name || 'System',
      actorRole: currentTier,
      action: 'CERTIFICATE_ISSUED',
      targetId: newCert.memberId,
      targetName: newCert.memberName,
      details: `Generated ${newCert.documentTitle || newCert.type} for ${newCert.memberName} (${newCert.memberDghId}) with unique QR code.`
    });

    return newCert;
  };

  const issueCertificate = async (
    certData: Omit<Certificate, 'id' | 'issuedDate' | 'status' | 'qrCodeUrl'>
  ): Promise<Certificate | null> => {
    const certDraft: Omit<Certificate, 'id' | 'qrCodeUrl'> = {
      ...certData,
      issuedDate: new Date().toISOString().split('T')[0],
      status: 'valid',
    };
    const res = await dbService.insertCertificate(certDraft);
    if (!res.success || !res.certificate) {
      showToast(res.error || 'Failed to issue certificate.', 'error', 'Certificate Failed');
      return null;
    }

    const newCert = res.certificate;
    setCertificates(prev => [newCert, ...prev]);

    recordAuditLog({
      actorId: currentUser?.id || '',
      actorName: currentUser?.name || 'System',
      actorRole: currentTier,
      action: 'CERTIFICATE_ISSUED',
      targetId: certData.memberId,
      targetName: certData.memberName,
      details: `Issued ${certData.type.replace('_', ' ')} to ${certData.memberName} (${certData.memberDghId}) for ${certData.clientName}.`
    });

    return newCert;
  };

  // PERF-003: build the saved row outside the state updater (updaters stay side-effect free)
  const saveCertificateChange = (certId: string, change: (c: Certificate) => Certificate) => {
    const current = certificates.find(c => c.id === certId);
    if (!current) return;
    const updated = change(current);
    setCertificates(prev => prev.map(c => (c.id === certId ? updated : c)));
    dbService.updateCertificate(updated);
  };

  const revokeCertificate = (certId: string, reason?: string) => {
    saveCertificateChange(certId, c => ({ ...c, status: 'revoked' as const, revocationReason: reason || 'Revoked by Executive Management' }));
    const cert = certificates.find(c => c.id === certId);
    if (cert) {
      recordAuditLog({
        actorId: currentUser?.id || '',
        actorName: currentUser?.name || 'System',
        actorRole: currentTier,
        action: 'CERTIFICATE_REVOKED',
        targetId: cert.memberId,
        targetName: cert.memberName,
        details: `Revoked certificate ${certId}. Reason: ${reason || 'Executive discretion'}`
      });
    }
  };

  const restoreCertificate = (certId: string) => {
    saveCertificateChange(certId, c => ({ ...c, status: 'valid' as const, revocationReason: undefined }));
  };

  const attachMemberDriveDocument = async (
    memberUserId: string,
    data: {
      type: CertificateType;
      documentTitle: string;
      driveUrl: string;
      isLocked?: boolean;
      isHidden?: boolean;
      durationText?: string;
      notes?: string;
    }
  ): Promise<Certificate | null> => {
    const member = users.find(u => u.id === memberUserId);

    const docDraft: Omit<Certificate, 'id' | 'qrCodeUrl'> = {
      memberId: member?.id || memberUserId,
      memberName: member?.name || 'Specialist',
      memberDghId: member?.memberId || 'DGH2600001',
      type: data.type,
      documentTitle: data.documentTitle,
      roleTitle: member?.title || 'Specialist',
      issuedDate: new Date().toISOString().split('T')[0],
      status: 'valid',
      isLocked: data.isLocked ?? true, // Locked by default until Management releases it
      isHidden: Boolean(data.isHidden), // Completely hidden or visible as pending
      releasedAt: data.isLocked === false ? new Date().toISOString() : undefined,
      driveUrl: data.driveUrl,
      durationText: data.durationText || '45 Days (Remote)',
      notes: data.notes,
      clientName: 'DigiHust Operations & Client Delivery Core',
      projectDetails: 'Official credential document verified by DigiHust Executive Management.',
      issuedBy: `${currentUser?.name || 'Management'}, ${currentUser?.roleTier?.toUpperCase() || 'Management'}`,
    };

    const res = await dbService.insertCertificate(docDraft);
    if (!res.success || !res.certificate) {
      showToast(res.error || 'Failed to attach credential document.', 'error', 'Attach Failed');
      return null;
    }

    const newDoc = res.certificate;
    setCertificates(prev => [newDoc, ...prev]);

    recordAuditLog({
      actorId: currentUser?.id || '',
      actorName: currentUser?.name || 'System',
      actorRole: currentTier,
      action: 'CERTIFICATE_ISSUED',
      targetId: newDoc.memberId,
      targetName: newDoc.memberName,
      details: `Attached ${newDoc.documentTitle} (${newDoc.isLocked ? (newDoc.isHidden ? 'Locked & Hidden' : 'Locked & Visible') : 'Released'}) for ${newDoc.memberName}.`
    });
    showToast(`${newDoc.documentTitle} linked for ${newDoc.memberName}.`, 'success', 'Credential Attached');

    return newDoc;
  };

  const toggleCertificateLock = (certId: string, isLocked: boolean) => {
    saveCertificateChange(certId, c => ({
      ...c,
      isLocked,
      releasedAt: !isLocked ? (c.releasedAt || new Date().toISOString()) : undefined
    }));

    const cert = certificates.find(c => c.id === certId);
    if (cert) {
      recordAuditLog({
        actorId: currentUser?.id || '',
        actorName: currentUser?.name || 'System',
        actorRole: currentTier,
        action: isLocked ? 'CERTIFICATE_REVOKED' : 'CMS_UPDATED',
        targetId: cert.memberId,
        targetName: cert.memberName,
        details: `${isLocked ? 'Locked / Held' : 'Released to Portal'} document ${cert.documentTitle || cert.type} for ${cert.memberName}.`
      });
      showToast(`${cert.documentTitle || 'Document'} is now ${isLocked ? 'Locked' : 'Released to Portal'}.`, isLocked ? 'info' : 'success');
    }
  };

  const toggleCertificateHidden = (certId: string, isHidden: boolean) => {
    saveCertificateChange(certId, c => ({ ...c, isHidden }));

    const cert = certificates.find(c => c.id === certId);
    if (cert) {
      recordAuditLog({
        actorId: currentUser?.id || '',
        actorName: currentUser?.name || 'System',
        actorRole: currentTier,
        action: 'CMS_UPDATED',
        targetId: cert.memberId,
        targetName: cert.memberName,
        details: `Visibility set to ${isHidden ? 'Completely Hidden' : 'Visible in Portal'} for ${cert.documentTitle || cert.type}.`
      });
      showToast(`${cert.documentTitle || 'Document'} is now ${isHidden ? 'Completely Hidden from Member' : 'Visible in Member Portal'}.`, 'info');
    }
  };

  const updateCertificateDriveUrl = (certId: string, driveUrl: string, documentTitle?: string, isLocked?: boolean, isHidden?: boolean) => {
    saveCertificateChange(certId, c => ({
      ...c,
      driveUrl,
      documentTitle: documentTitle || c.documentTitle,
      isLocked: isLocked !== undefined ? isLocked : c.isLocked,
      isHidden: isHidden !== undefined ? isHidden : c.isHidden
    }));
    showToast('Document updated and synced to cloud.', 'success');
  };

  const deleteCertificate = (certId: string) => {
    setCertificates(prev => prev.filter(c => c.id !== certId));
    dbService.deleteCertificate(certId);
    showToast('Certificate removed from registry.', 'info', 'Certificate Deleted');
  };

  // ── ANNOUNCEMENT ACTIONS ──────────────────────────────────────────────────

  const postAnnouncement = (announcementData: Omit<Announcement, 'id' | 'postedBy' | 'postedByName' | 'postedByRole' | 'postedAt'>) => {
    const announcementDraft: Omit<Announcement, 'id'> = {
      ...announcementData,
      postedBy: currentUser?.id || '',
      postedByName: currentUser?.name || 'Management',
      postedByRole: currentUser?.roleTier || (currentUser?.role === 'management' ? 'ceo' : 'group_leader'),
      postedAt: new Date().toISOString()
    };
    const tempId = newClientId('ann-tmp');
    const optimisticAnnouncement: Announcement = { ...announcementDraft, id: tempId };
    setAnnouncements(prev => [optimisticAnnouncement, ...prev]);
    dbService.insertAnnouncement(announcementDraft).then((res) => {
      if (res.success && res.announcement) {
        setAnnouncements(prev => prev.map(a => (a.id === tempId ? res.announcement! : a)));
      } else {
        setAnnouncements(prev => prev.filter(a => a.id !== tempId));
        showToast(res.error || 'Could not post announcement.', 'error', 'Announcement Failed');
      }
    });
  };

  const deleteAnnouncement = (announcementId: string) => {
    setAnnouncements(prev => prev.filter(a => a.id !== announcementId));
    dbService.deleteAnnouncement(announcementId);
  };

  // ── PEOPLE & COMMUNITY MANAGEMENT ACTIONS (STRICT EXECUTIVE GOVERNANCE) ────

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

    // Build the saved row outside the state updater (updaters must stay side-effect free)
    const base = users.find(u => u.id === userId) || (currentUser?.id === userId ? currentUser : undefined);

    setUsers(prev => prev.map(u => (u.id === userId ? { ...u, ...normalizedUpdates } : u)));
    realtimeSync.broadcast('USERS_UPDATED', users.map(u => (u.id === userId ? { ...u, ...normalizedUpdates } : u)));

    if (currentUser && currentUser.id === userId) {
      setCurrentUser(prev => (prev ? { ...prev, ...normalizedUpdates } : null));
    }

    realtimeSync.broadcast('PROFILE_UPDATED', { userId, updates: normalizedUpdates });

    if (!base) return { success: false, error: 'User not found.' };
    const isAdmin = currentTier === 'ceo' || currentTier === 'manager' || currentUser?.role === 'management';
    if (!isAdmin) {
      return dbService.updateOwnProfile(userId, normalizedUpdates);
    }
    return dbService.updateUser({ ...base, ...normalizedUpdates });
  };

  // PERF-003: build the saved row outside the state updater (updaters stay side-effect free)
  const saveUserChange = (userId: string, change: (u: User) => User) => {
    const current = users.find(u => u.id === userId);
    if (!current) return;
    const updated = change(current);
    setUsers(prev => prev.map(u => (u.id === userId ? updated : u)));
    dbService.updateUser(updated);
  };

  const changeUserStatus = (userId: string, newStatus: UserStatus, reason: string, changedBy: string) => {
    saveUserChange(userId, u => {
      const log = {
        timestamp: new Date().toISOString(),
        from: u.status,
        to: newStatus,
        reason,
        changedBy
      };
      return {
        ...u,
        status: newStatus,
        statusHistory: [log, ...(u.statusHistory || [])]
      };
    });
  };

  const addUserNote = (userId: string, text: string, authorId: string, authorName: string) => {
    const newNote = { id: newClientId('note'), timestamp: new Date().toISOString(), authorId, authorName, text };
    saveUserChange(userId, u => ({ ...u, notes: [newNote, ...(u.notes || [])] }));
  };

  const deleteUserNote = (userId: string, noteId: string) => {
    saveUserChange(userId, u => ({ ...u, notes: (u.notes || []).filter(n => n.id !== noteId) }));
  };

  const setUserSplitOverride = (userId: string, splitOverride?: SplitOverride) => {
    saveUserChange(userId, u => ({ ...u, splitOverride }));
  };

  const reassignUserSquad = (userId: string, newGroupId?: GroupId) => {
    saveUserChange(userId, u => ({ ...u, groupId: newGroupId }));
  };

  const changeUserRole = (userId: string, newRole: UserRole) => {
    const newTier: UserRoleTier = newRole === 'management' ? 'manager' : newRole === 'group_leader' ? 'group_leader' : 'member';
    saveUserChange(userId, u => ({ ...u, role: newRole, roleTier: newTier }));
  };

  // Strict Executive Authority: Only CEO can modify Role Tiers with logged audit records
  const updateUserRoleWithAuth = (targetUserId: string, newRoleTier: UserRoleTier, reason: string): { success: boolean; error?: string } => {
    if (!PERMISSIONS.canDistributeRoles(currentTier)) {
      return { success: false, error: 'Access Denied: Only Executive CEO authority can distribute roles.' };
    }

    const targetUser = users.find(u => u.id === targetUserId);
    if (!targetUser) return { success: false, error: 'User not found.' };

    const mappedRole: UserRole = (newRoleTier === 'ceo' || newRoleTier === 'manager') ? 'management' : (newRoleTier === 'group_leader' ? 'group_leader' : 'freelancer');

    saveUserChange(targetUserId, u => ({ ...u, roleTier: newRoleTier, role: mappedRole }));

    // Record Security Audit Log
    recordAuditLog({
      actorId: currentUser?.id || '',
      actorName: currentUser?.name || 'System',
      actorRole: currentTier,
      action: 'ROLE_MODIFIED',
      targetId: targetUser.id,
      targetName: targetUser.name,
      details: `Changed role tier from ${targetUser.roleTier || targetUser.role} to ${newRoleTier}. Reason: ${reason}`
    });

    return { success: true };
  };

  const updateUserSquadWithAuth = (targetUserId: string, newGroupId?: GroupId): { success: boolean; error?: string } => {
    if (!PERMISSIONS.canReassignSquad(currentTier)) {
      return { success: false, error: 'Access Denied: Only Executive CEO authority can reassign squads.' };
    }

    const targetUser = users.find(u => u.id === targetUserId);
    if (!targetUser) return { success: false, error: 'User not found.' };

    saveUserChange(targetUserId, u => ({ ...u, groupId: newGroupId }));

    recordAuditLog({
      actorId: currentUser?.id || '',
      actorName: currentUser?.name || 'System',
      actorRole: currentTier,
      action: 'SQUAD_REASSIGNED',
      targetId: targetUser.id,
      targetName: targetUser.name,
      details: `Reassigned squad to ${newGroupId || 'None'}.`
    });

    return { success: true };
  };

  const quickInviteUser = async (
    userData: Omit<User, 'id' | 'completedProjectsCount' | 'totalEarnings' | 'rating' | 'statusHistory' | 'notes' | 'documents'>
  ): Promise<{ success: boolean; newUser?: User; error?: string }> => {
    return createUserAccount(userData);
  };

  const bulkImportMembers = async (importedRows: Partial<User>[]): Promise<{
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
      setUsers(prev => {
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
    const pendingMembers = users.filter(u => u.credentialsSentAt === null || u.credentialsSentAt === undefined);
    const timestamp = new Date().toISOString();
    const names = pendingMembers.map(u => `${u.name} (${u.memberId})`);

    // PERF-003: rows built outside the state updater, saved in one request
    const sentUsers = new Map(pendingMembers.map(u => [u.id, { ...u, credentialsSentAt: timestamp }]));
    setUsers(prev => prev.map(u => sentUsers.get(u.id) || u));
    realtimeSync.broadcast('USERS_UPDATED', users.map(u => sentUsers.get(u.id) || u));
    dbService.updateUsers(Array.from(sentUsers.values()));

    return { count: pendingMembers.length, memberNames: names };
  };

  // ── FULL-SCOPE LIVE WEBSITE CMS STUDIO ACTIONS (WITH DYNAMIC ADD & REMOVE) ──

  const updateSiteContent = (section: keyof SiteContent | Partial<SiteContent>, data?: any) => {
    if (!canWriteSiteContent()) return;

    // PERF-003: persist + broadcast outside the updater; the cache effect writes localStorage
    const newContent = commitSiteContent((prev): SiteContent => typeof section === 'string'
      ? { ...prev, [section]: data }
      : { ...prev, ...section });
    if (newContent) {
      persistSiteContent(newContent);
      realtimeSync.broadcast('CMS_UPDATED', newContent);
    }

    recordAuditLog({
      actorId: currentUser?.id || '',
      actorName: currentUser?.name || 'System',
      actorRole: currentTier,
      action: 'CMS_UPDATED',
      details: `Updated website content section: ${typeof section === 'string' ? String(section) : Object.keys(section).join(', ')}`
    });
  };

  const addItemToSiteContent = <K extends keyof SiteContent>(section: K, item: any) => {
    if (!canWriteSiteContent()) return;

    const guaranteedItem = {
      ...item,
      id: item.id || item.slug || newClientId(String(section).slice(0, 4))
    };

    const newContent = commitSiteContent((prev) => {
      const currentList = Array.isArray(prev[section]) ? ([...prev[section] as any[]]) : [];
      return {
        ...prev,
        [section]: [...currentList, guaranteedItem]
      };
    });
    if (newContent) {
      persistSiteContent(newContent);
      realtimeSync.broadcast('CMS_UPDATED', newContent);
    }

    recordAuditLog({
      actorId: currentUser?.id || '',
      actorName: currentUser?.name || 'System',
      actorRole: currentTier,
      action: 'CMS_UPDATED',
      details: `Added new item to ${String(section)} (ID: ${guaranteedItem.id})`
    });
  };

  const removeItemFromSiteContent = <K extends keyof SiteContent>(
    section: K,
    itemId: string,
    targetIndex?: number
  ) => {
    if (!canWriteSiteContent()) return;

    const newContent = commitSiteContent((prev) => {
      const currentList = Array.isArray(prev[section]) ? ([...prev[section] as any[]]) : [];
      let indexToRemove = -1;
      if (typeof targetIndex === 'number' && targetIndex >= 0 && targetIndex < currentList.length) {
        indexToRemove = targetIndex;
      } else if (itemId && typeof itemId === 'string' && itemId.trim() !== '') {
        indexToRemove = currentList.findIndex(item => item && (item.id === itemId || item.slug === itemId));
      }

      if (indexToRemove === -1) return prev;

      const updatedList = currentList.filter((_, idx) => idx !== indexToRemove);
      return {
        ...prev,
        [section]: updatedList
      };
    });
    if (newContent) {
      persistSiteContent(newContent);
      realtimeSync.broadcast('CMS_UPDATED', newContent);
    }

    recordAuditLog({
      actorId: currentUser?.id || '',
      actorName: currentUser?.name || 'System',
      actorRole: currentTier,
      action: 'CMS_UPDATED',
      details: `Removed item from ${String(section)} (ID: ${itemId || targetIndex})`
    });
  };

  const updateItemInSiteContent = <K extends keyof SiteContent>(
    section: K,
    itemId: string,
    updatedItem: any,
    targetIndex?: number
  ) => {
    if (!canWriteSiteContent()) return;

    const newContent = commitSiteContent((prev) => {
      const currentList = Array.isArray(prev[section]) ? ([...prev[section] as any[]]) : [];

      let indexToUpdate = -1;
      if (typeof targetIndex === 'number' && targetIndex >= 0 && targetIndex < currentList.length) {
        indexToUpdate = targetIndex;
      } else if (itemId && typeof itemId === 'string' && itemId.trim() !== '') {
        indexToUpdate = currentList.findIndex(item => item && (item.id === itemId || item.slug === itemId));
      }

      // Strict Safeguard: If target cannot be identified, NEVER update all items!
      if (indexToUpdate === -1) {
        console.warn(`[updateItemInSiteContent] Could not locate unique target item '${itemId}' in section '${String(section)}'`);
        return prev;
      }

      const updatedList = currentList.map((item, idx) => {
        if (idx === indexToUpdate) {
          return {
            ...item,
            ...updatedItem,
            id: item.id || itemId || `${String(section)}-${idx + 1}`
          };
        }
        return item;
      });

      return {
        ...prev,
        [section]: updatedList
      };
    });
    if (newContent) {
      persistSiteContent(newContent);
      realtimeSync.broadcast('CMS_UPDATED', newContent);
    }
  };

  const resetSiteContent = () => {
    if (!canWriteSiteContent()) return;
    siteContentRef.current = DEFAULT_SITE_CONTENT;
    setSiteContent(DEFAULT_SITE_CONTENT);
    persistSiteContent(DEFAULT_SITE_CONTENT);
    realtimeSync.broadcast('CMS_UPDATED', DEFAULT_SITE_CONTENT);

    recordAuditLog({
      actorId: currentUser?.id || '',
      actorName: currentUser?.name || 'System',
      actorRole: currentTier,
      action: 'CMS_UPDATED',
      details: 'CEO performed manual reset of all website content back to default template.'
    });
  };

  // ── PINNED MEMBERS  Persisted to Supabase for cross-device sync ─────────
  const updatePinnedMembers = (pinnedIds: string[]) => {
    // Non-admins (and other tabs echoing a PINNED_UPDATED broadcast) only update
    // their local view; they never write site_content.
    const allowed = canWriteSiteContent();
    // Build on the LATEST content (commitSiteContent), not a possibly stale closure,
    // so pinning can never roll back newer CMS edits such as case studies.
    const newContent = commitSiteContent((prev) => ({ ...prev, pinnedMemberIds: pinnedIds }));
    if (!newContent || !allowed) return;

    // PERF-001: If only pinnedMemberIds was projected earlier, fetch full site_content before persisting
    // so pinning never overwrites cloud CMS sections with local defaults.
    if (!loadedResourcesRef.current.has('site_content') && isSupabaseConfigured && supabase && !isPreviewModeRef.current) {
      void dbService.fetchSiteContent().then(({ data, error }) => {
        if (error) {
          showToast(
            `Could not sync latest site content before saving pinned members (${error}).`,
            'error',
            'Save failed'
          );
          return;
        }
        if (data) loadedResourcesRef.current.add('site_content');
        const merged = sanitizeSiteContent({
          ...DEFAULT_SITE_CONTENT,
          ...(data || siteContentRef.current),
          pinnedMemberIds: pinnedIds,
        });
        siteContentRef.current = merged;
        setSiteContent(merged);
        persistSiteContent(merged);
        realtimeSync.broadcast('CMS_UPDATED', merged);
      });
      return;
    }

    persistSiteContent(newContent);
    realtimeSync.broadcast('CMS_UPDATED', newContent);
  };

  // Applicant Actions
  const submitApplication = async (
    applicantData: Omit<Applicant, 'id' | 'appliedAt' | 'status'>
  ): Promise<{ success: boolean; error?: string }> => {
    const applicantDraft: Omit<Applicant, 'id'> = {
      ...applicantData,
      appliedAt: new Date().toISOString(),
      status: 'pending'
    };
    const tempId = newClientId('app-tmp');
    const optimisticApplicant: Applicant = { ...applicantDraft, id: tempId };
    setApplicants(prev => [optimisticApplicant, ...prev]);
    const result = await dbService.insertApplicant(applicantDraft);
    if (!result.success) {
      setApplicants(prev => prev.filter(a => a.id !== tempId));
    }
    return result;
  };

  const approveApplicant = async (
    applicantId: string,
    role: UserRole = 'freelancer',
    targetGroupId?: GroupId
  ): Promise<{ success: boolean; error?: string }> => {
    const applicant = applicants.find(a => a.id === applicantId);
    if (!applicant) return { success: false, error: 'Applicant not found.' };

    const emailCheck = validateMemberEmail(applicant.email || '');
    if (!emailCheck.valid) {
      const msg = emailCheck.error || 'Applicant must have a valid email before approval.';
      showToast(msg, 'error', 'Invalid Applicant Email');
      return { success: false, error: msg };
    }

    const roleTier: UserRoleTier = role === 'management' ? 'manager' : role === 'group_leader' ? 'group_leader' : role === 'intern' ? 'intern' : 'member';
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
      forcePasswordChange: true
    });

    if (!inviteRes.success) {
      showToast(inviteRes.error || 'Failed to invite applicant.', 'error', 'Approval Failed');
      return { success: false, error: inviteRes.error };
    }

    const updated = { ...applicant, status: 'approved' as const };
    setApplicants(prev => prev.map(a => a.id === applicantId ? updated : a));
    dbService.updateApplicantStatus(applicantId, 'approved'); // persist to cloud
    return { success: true };
  };

  const rejectApplicant = (applicantId: string, reason?: string) => {
    setApplicants(prev => prev.map(a => a.id === applicantId ? { ...a, status: 'rejected', rejectionReason: reason } : a));
    dbService.updateApplicantStatus(applicantId, 'rejected', { rejectionReason: reason }); // persist to cloud
  };

  const requestMoreInfoApplicant = (applicantId: string, followUpNotes?: string) => {
    setApplicants(prev => prev.map(a => a.id === applicantId ? { ...a, status: 'more_info_requested', followUpNotes } : a));
    dbService.updateApplicantStatus(applicantId, 'more_info_requested', { followUpNotes }); // persist to cloud
  };

  const updateGlobalSettings = (newSettings: GlobalAdminSettings) => {
    setSettings(newSettings);
    dbService.saveSettings(newSettings); // persist to cloud
    showToast('Platform settings saved and synced to cloud.', 'success', 'Settings Saved');
  };

  const resetToDefaultData = () => {
    if (!DEV_SEED) return; // LOGIC-009: never load demo data in production
    setUsers(INITIAL_USERS);
    setLeads(INITIAL_LEADS);
    setProjects(INITIAL_PROJECTS);
    setAssignments(INITIAL_ASSIGNMENTS);
    setCertificates(INITIAL_CERTIFICATES);
    setAnnouncements(INITIAL_ANNOUNCEMENTS);
    setPayouts(INITIAL_PAYOUTS);
    setApplicants(INITIAL_APPLICANTS);
    setSettings(INITIAL_SETTINGS);
    setSiteContent(DEFAULT_SITE_CONTENT);
    setAuditLogs(INITIAL_AUDIT_LOGS);
  };

  return (
    <AppContext.Provider
      value={{
        isAuthenticated,
        authLoading,
        authError,
        isPreviewMode,
        currentUser,
        currentTier,
        users,
        publicTeam,
        groups,
        leads,
        projects,
        assignments,
        certificates,
        announcements,
        payouts,
        applicants,
        settings,
        siteContent,
        auditLogs,
        cloudSyncStatus,
        retryCloudSync,
        resourcePagination,
        loadMoreResource,
        registerDataScope,

        // Auth
        loginWithEmail,
        enterPreviewRole,
        exitPreviewMode,
        logout,
        changePassword,
        requestPasswordReset,

        // CEO Master User Governance
        createUserAccount,
        deleteUserAccount,
        resetUserPasswordByCeo,
        toggleUserAccountStatus,
        updateUserRoleWithAuth,
        updateUserSquadWithAuth,
        setDelegatedPermissions,

        // Pipeline & Project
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

        // Assignment Workspace
        createAssignment,
        updateAssignmentStatus,
        deleteAssignment,
        addSubTask,
        toggleSubTask,
        addMilestone,
        toggleMilestone,
        addAssignmentDeliverable,
        addAssignmentComment,

        // Certificates & Templates
        certificateTemplates,
        issueCertificate,
        generateMemberCertificate,
        attachMemberDriveDocument,
        toggleCertificateLock,
        toggleCertificateHidden,
        updateCertificateDriveUrl,
        createCertificateTemplate,
        updateCertificateTemplate,
        deleteCertificateTemplate,
        revokeCertificate,
        restoreCertificate,
        deleteCertificate,

        // Announcements
        postAnnouncement,
        deleteAnnouncement,

        // People & Roster
        updateUserProfile,
        changeUserStatus,
        addUserNote,
        deleteUserNote,
        setUserSplitOverride,
        reassignUserSquad,
        changeUserRole,
        quickInviteUser,
        bulkImportMembers,
        sendBatchCredentials,

        // CMS Studio with Add & Remove
        updateSiteContent,
        addItemToSiteContent,
        removeItemFromSiteContent,
        updateItemInSiteContent,
        resetSiteContent,

        // Applicants
        submitApplication,
        approveApplicant,
        rejectApplicant,
        requestMoreInfoApplicant,

        // Settings
        updateGlobalSettings,
        resetToDefaultData,
        updatePinnedMembers,

        // Global Custom Toast Box Notification
        showToast
      }}
    >
      {children}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </AppContext.Provider>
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

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  applyRealtimeRowChange,
  DataResource,
  DEFAULT_PAGE_SIZE,
  mergeUniqueById,
  PAGINATED_RESOURCES,
  PaginatedResource,
  PUBLIC_ALLOWED_RESOURCES,
  RealtimeRowPayload,
  RealtimeTable,
  ResourcePaginationState,
  resourceToRealtimeTable,
} from '../../lib/dataScope';
import { createDebouncedStorageWriter } from '../../lib/debouncedStorage';
import {
  AnnouncementRow,
  ApplicantRow,
  AssignmentRow,
  AuditLogRow,
  CertificateRow,
  dbService,
  LeadRow,
  mapAnnouncementFromDb,
  mapApplicantFromDb,
  mapAssignmentFromDb,
  mapAuditLogFromDb,
  mapCertFromDb,
  mapLeadFromDb,
  mapPayoutFromDb,
  mapProjectFromDb,
  mapSettingsFromDb,
  mapUserFromDb,
  PageResult,
  PaginatedResourceModelMap,
  PayoutRow,
  ProjectRow,
  SafeUserRow,
  SettingsRow,
} from '../../lib/dbService';
import { syncIdCounter } from '../../lib/memberIdGenerator';
import { realtimeSync } from '../../lib/realtimeSync';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import {
  DEFAULT_SITE_CONTENT,
  INITIAL_ANNOUNCEMENTS,
  INITIAL_APPLICANTS,
  INITIAL_ASSIGNMENTS,
  INITIAL_AUDIT_LOGS,
  INITIAL_CERTIFICATES,
  INITIAL_GROUPS,
  INITIAL_LEADS,
  INITIAL_PAYOUTS,
  INITIAL_PROJECTS,
  INITIAL_SETTINGS,
  INITIAL_USERS,
} from '../../services/mockData';
import {
  Announcement,
  Applicant,
  Assignment,
  Certificate,
  GlobalAdminSettings,
  Group,
  Lead,
  Payout,
  Project,
  SecurityAuditLog,
  SiteContent,
  User,
} from '../../types';
import { DEV_SEED, LOCAL_STORAGE_KEY, sanitizeSiteContent } from '../contextUtils';

export type CloudSyncStatus = 'syncing' | 'ok' | 'error';

interface UseScopedDataSyncParams {
  isAuthenticated: boolean;
  isPreviewMode: boolean;
  setCurrentUser: React.Dispatch<React.SetStateAction<User | null>>;
  cacheWriter: ReturnType<typeof createDebouncedStorageWriter>;
  registerSignedOutHandler: (fn: () => void) => void;
}

/**
 * Manages scoped dataset state, paginated fetching, cross-tab BroadcastChannel sync,
 * targeted Postgres Realtime subscriptions, and debounced CMS local caching.
 */
export function useScopedDataSync({
  isAuthenticated,
  isPreviewMode,
  setCurrentUser,
  cacheWriter,
  registerSignedOutHandler,
}: UseScopedDataSyncParams) {
  // Private/PII datasets stay strictly in memory (SEC-013); never initialized from localStorage.
  const [users, setUsers] = useState<User[]>(() => (DEV_SEED ? INITIAL_USERS : []));
  const [publicTeam, setPublicTeam] = useState<User[]>(() => (DEV_SEED ? INITIAL_USERS : []));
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

  // LOGIC-009 / PERF-001: scoped fetch state & targeted realtime subscriptions
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>('ok');
  const [resourcePagination, setResourcePagination] = useState<
    Partial<Record<PaginatedResource, ResourcePaginationState>>
  >({});
  const [activeRealtimeTables, setActiveRealtimeTables] = useState<RealtimeTable[]>([]);

  const loadedResourcesRef = useRef<Set<DataResource>>(new Set());
  const inFlightResourcesRef = useRef<Set<DataResource>>(new Set());
  const failedResourcesRef = useRef<Set<DataResource>>(new Set());
  const scopeCountsRef = useRef<Map<DataResource, number>>(new Map());
  const isAuthenticatedRef = useRef<boolean>(isAuthenticated);
  const isPreviewModeRef = useRef<boolean>(isPreviewMode);
  isAuthenticatedRef.current = isAuthenticated;
  isPreviewModeRef.current = isPreviewMode;

  const resetPrivatePortalState = useCallback(() => {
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
      if (!PUBLIC_ALLOWED_RESOURCES.has(key)) loadedResourcesRef.current.delete(key);
    }
    for (const key of Array.from(inFlightResourcesRef.current)) {
      if (!PUBLIC_ALLOWED_RESOURCES.has(key)) inFlightResourcesRef.current.delete(key);
    }
  }, []);

  useEffect(() => {
    registerSignedOutHandler(resetPrivatePortalState);
  }, [registerSignedOutHandler, resetPrivatePortalState]);

  // PERF-003: debounced cache flush for public CMS only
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

  useEffect(() => {
    if (isPreviewMode) return;
    cacheWriter.schedule(`${LOCAL_STORAGE_KEY}_site_content`, siteContent);
  }, [siteContent, cacheWriter, isPreviewMode]);

  const applyPagedInitial = useCallback(
    <K extends PaginatedResource>(
      pRes: K,
      result: PageResult<PaginatedResourceModelMap[K]>,
      setState: (items: PaginatedResourceModelMap[K][]) => void
    ) => {
      if (result.error || !result.items) {
        failedResourcesRef.current.add(pRes);
        return;
      }
      failedResourcesRef.current.delete(pRes);
      loadedResourcesRef.current.add(pRes);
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
      setState(result.items);
    },
    []
  );

  // PERF-001: Scoped Per-Page Data Loader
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
        if (res === 'pinned_members' && loadedResourcesRef.current.has('site_content') && !force) return false;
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
                if (error) { failedResourcesRef.current.add(res); return; }
                failedResourcesRef.current.delete(res);
                loadedResourcesRef.current.add(res);
                if (data) setSiteContent(sanitizeSiteContent({ ...DEFAULT_SITE_CONTENT, ...data }));
                return;
              }
              if (res === 'pinned_members') {
                const { ids, error } = await dbService.fetchPinnedMemberIds();
                if (error) { failedResourcesRef.current.add(res); return; }
                failedResourcesRef.current.delete(res);
                loadedResourcesRef.current.add(res);
                if (ids) setSiteContent((prev) => ({ ...prev, pinnedMemberIds: ids }));
                return;
              }
              if (res === 'public_team') {
                const data = await dbService.fetchPublicTeamMembers();
                if (!data) { failedResourcesRef.current.add(res); return; }
                failedResourcesRef.current.delete(res);
                loadedResourcesRef.current.add(res);
                setPublicTeam(data);
                return;
              }
              if (res === 'settings') {
                const { data, error } = await dbService.fetchSettings();
                if (error) { failedResourcesRef.current.add(res); return; }
                failedResourcesRef.current.delete(res);
                loadedResourcesRef.current.add(res);
                if (data) setSettings(data);
                return;
              }
              if (!PAGINATED_RESOURCES.has(res as PaginatedResource)) return;

              const opts = { page: 0, pageSize: DEFAULT_PAGE_SIZE };
              switch (res as PaginatedResource) {
                case 'users': {
                  const r = await dbService.fetchTablePage('users', opts);
                  applyPagedInitial('users', r, (items) => { setUsers(items); syncIdCounter(items); });
                  break;
                }
                case 'leads':
                  applyPagedInitial('leads', await dbService.fetchTablePage('leads', opts), setLeads);
                  break;
                case 'projects':
                  applyPagedInitial('projects', await dbService.fetchTablePage('projects', opts), setProjects);
                  break;
                case 'assignments':
                  applyPagedInitial('assignments', await dbService.fetchTablePage('assignments', opts), setAssignments);
                  break;
                case 'certificates':
                  applyPagedInitial('certificates', await dbService.fetchTablePage('certificates', opts), setCertificates);
                  break;
                case 'announcements':
                  applyPagedInitial('announcements', await dbService.fetchTablePage('announcements', opts), setAnnouncements);
                  break;
                case 'audit_logs':
                  applyPagedInitial('audit_logs', await dbService.fetchTablePage('audit_logs', opts), setAuditLogs);
                  break;
                case 'payouts':
                  applyPagedInitial('payouts', await dbService.fetchTablePage('payouts', opts), setPayouts);
                  break;
                case 'applicants':
                  applyPagedInitial('applicants', await dbService.fetchTablePage('applicants', opts), setApplicants);
                  break;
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
    [applyPagedInitial]
  );

  const loadMoreResource = useCallback(
    async (resource: PaginatedResource) => {
      if (!isSupabaseConfigured || !supabase || !isAuthenticatedRef.current || isPreviewModeRef.current) {
        return;
      }
      const currentMeta = resourcePagination[resource];
      if (!currentMeta || !currentMeta.hasMore || currentMeta.loadingMore) return;

      const opts = { page: currentMeta.page + 1, pageSize: currentMeta.pageSize };
      setResourcePagination((prev) => ({
        ...prev,
        [resource]: { ...currentMeta, loadingMore: true },
      }));

      const finish = <K extends PaginatedResource>(
        resKey: K,
        result: PageResult<PaginatedResourceModelMap[K]>,
        setList: React.Dispatch<React.SetStateAction<PaginatedResourceModelMap[K][]>>,
        onMerged?: (merged: PaginatedResourceModelMap[K][]) => void
      ) => {
        if (result.error || !result.items) {
          setResourcePagination((prev) => ({ ...prev, [resKey]: { ...currentMeta, loadingMore: false } }));
          return;
        }
        const incoming = result.items;
        setList((prev) => {
          const merged = mergeUniqueById(prev, incoming);
          onMerged?.(merged);
          return merged;
        });
        setResourcePagination((prev) => ({
          ...prev,
          [resKey]: {
            page: result.page,
            pageSize: result.pageSize,
            hasMore: result.hasMore,
            loadingMore: false,
            totalCount: result.totalCount,
          },
        }));
      };

      switch (resource) {
        case 'users':
          finish('users', await dbService.fetchTablePage('users', opts), setUsers, syncIdCounter);
          break;
        case 'leads':
          finish('leads', await dbService.fetchTablePage('leads', opts), setLeads);
          break;
        case 'projects':
          finish('projects', await dbService.fetchTablePage('projects', opts), setProjects);
          break;
        case 'assignments':
          finish('assignments', await dbService.fetchTablePage('assignments', opts), setAssignments);
          break;
        case 'certificates':
          finish('certificates', await dbService.fetchTablePage('certificates', opts), setCertificates);
          break;
        case 'announcements':
          finish('announcements', await dbService.fetchTablePage('announcements', opts), setAnnouncements);
          break;
        case 'audit_logs':
          finish('audit_logs', await dbService.fetchTablePage('audit_logs', opts), setAuditLogs);
          break;
        case 'payouts':
          finish('payouts', await dbService.fetchTablePage('payouts', opts), setPayouts);
          break;
        case 'applicants':
          finish('applicants', await dbService.fetchTablePage('applicants', opts), setApplicants);
          break;
      }
    },
    [resourcePagination]
  );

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
          if (next <= 0) scopeCountsRef.current.delete(res);
          else scopeCountsRef.current.set(res, next);
        });
        recomputeRealtimeTables();
      };
    },
    [ensureResources, recomputeRealtimeTables]
  );

  useEffect(() => {
    if (!isAuthenticated || isPreviewMode) return;
    const activeResources = Array.from(scopeCountsRef.current.keys());
    if (activeResources.length > 0) {
      void ensureResources(activeResources, { authenticatedOverride: true });
    }
  }, [isAuthenticated, isPreviewMode, ensureResources]);

  // Cross-tab BroadcastChannel mesh (excluding LOGOUT, which AuthProvider handles via onSignedOut)
  useEffect(() => {
    return realtimeSync.subscribe((payload) => {
      if (payload.type === 'USERS_UPDATED' && Array.isArray(payload.data)) {
        const incomingUsers = payload.data as User[];
        setUsers(incomingUsers);
        setCurrentUser((prev) => {
          if (!prev) return prev;
          return incomingUsers.find((u) => u.id === prev.id) || prev;
        });
      } else if (payload.type === 'PROFILE_UPDATED' && payload.data) {
        const { userId, updates } = payload.data as { userId: string; updates: Partial<User> };
        setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, ...updates } : u)));
        setCurrentUser((prev) => (prev && prev.id === userId ? { ...prev, ...updates } : prev));
      } else if (payload.type === 'CMS_UPDATED' && payload.data) {
        setSiteContent((prev) => ({ ...prev, ...(payload.data as Partial<SiteContent>) }));
      }
    });
  }, [setCurrentUser]);

  const applyRealtimeTableEvent = useCallback(
    (table: RealtimeTable, payload: RealtimeRowPayload) => {
      const eventType = String(payload?.eventType || '').toUpperCase();
      switch (table) {
        case 'users': {
          const mapSafe = (r: Record<string, unknown>) => mapUserFromDb(r as SafeUserRow);
          setUsers((prev) => applyRealtimeRowChange(prev, payload, mapSafe));
          if ((eventType === 'INSERT' || eventType === 'UPDATE') && typeof payload?.new?.id === 'string') {
            const mapped = mapSafe(payload.new);
            setCurrentUser((prev) => (prev && prev.id === mapped.id ? mapped : prev));
          }
          break;
        }
        case 'leads':
          setLeads((prev) => applyRealtimeRowChange(prev, payload, (r) => mapLeadFromDb(r as LeadRow)));
          break;
        case 'projects':
          setProjects((prev) => applyRealtimeRowChange(prev, payload, (r) => mapProjectFromDb(r as ProjectRow)));
          break;
        case 'assignments':
          setAssignments((prev) =>
            applyRealtimeRowChange(prev, payload, (r) => mapAssignmentFromDb(r as AssignmentRow))
          );
          break;
        case 'certificates':
          setCertificates((prev) =>
            applyRealtimeRowChange(prev, payload, (r) => mapCertFromDb(r as CertificateRow))
          );
          break;
        case 'announcements':
          setAnnouncements((prev) =>
            applyRealtimeRowChange(prev, payload, (r) => mapAnnouncementFromDb(r as AnnouncementRow))
          );
          break;
        case 'audit_logs':
          setAuditLogs((prev) => applyRealtimeRowChange(prev, payload, (r) => mapAuditLogFromDb(r as AuditLogRow)));
          break;
        case 'payouts':
          setPayouts((prev) => applyRealtimeRowChange(prev, payload, (r) => mapPayoutFromDb(r as PayoutRow)));
          break;
        case 'applicants':
          setApplicants((prev) =>
            applyRealtimeRowChange(prev, payload, (r) => mapApplicantFromDb(r as ApplicantRow))
          );
          break;
        case 'site_content':
          if (
            (eventType === 'INSERT' || eventType === 'UPDATE') &&
            payload?.new?.id === 'primary_cms' &&
            payload?.new?.data &&
            typeof payload.new.data === 'object'
          ) {
            setSiteContent(
              sanitizeSiteContent({ ...DEFAULT_SITE_CONTENT, ...(payload.new.data as Partial<SiteContent>) })
            );
          }
          break;
        case 'settings':
          if ((eventType === 'INSERT' || eventType === 'UPDATE') && payload?.new?.id === 'global') {
            setSettings(mapSettingsFromDb(payload.new as SettingsRow));
          }
          break;
      }
    },
    [setCurrentUser]
  );

  // Subscribe to Supabase Realtime ONLY when authenticated AND ONLY for active page tables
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

  const retryCloudSync = useCallback(() => {
    const activeResources = Array.from(scopeCountsRef.current.keys());
    if (activeResources.length === 0) return;
    void ensureResources(activeResources, { force: true });
  }, [ensureResources]);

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

  return {
    users, setUsers,
    publicTeam,
    groups,
    leads, setLeads,
    projects, setProjects,
    assignments, setAssignments,
    certificates, setCertificates,
    announcements, setAnnouncements,
    payouts, setPayouts,
    applicants, setApplicants,
    settings, setSettings,
    siteContent, setSiteContent,
    auditLogs, setAuditLogs,
    cloudSyncStatus,
    retryCloudSync,
    resourcePagination,
    loadMoreResource,
    registerDataScope,
    resetToDefaultData,
    loadedResourcesRef,
    isPreviewModeRef,
  };
}

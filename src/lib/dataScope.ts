export type DataResource =
  | 'site_content'
  | 'pinned_members'
  | 'public_team'
  | 'users'
  | 'leads'
  | 'projects'
  | 'assignments'
  | 'certificates'
  | 'announcements'
  | 'audit_logs'
  | 'payouts'
  | 'applicants'
  | 'settings';

export type PaginatedResource =
  | 'users'
  | 'leads'
  | 'projects'
  | 'assignments'
  | 'certificates'
  | 'announcements'
  | 'audit_logs'
  | 'payouts'
  | 'applicants';

export type RealtimeTable =
  | 'users'
  | 'leads'
  | 'projects'
  | 'assignments'
  | 'certificates'
  | 'announcements'
  | 'audit_logs'
  | 'payouts'
  | 'applicants'
  | 'site_content'
  | 'settings';

export interface RealtimeRowPayload {
  eventType: 'INSERT' | 'UPDATE' | 'DELETE' | string;
  new?: Record<string, unknown> | null;
  old?: Record<string, unknown> | null;
}

export interface ResourcePaginationState {
  page: number;
  pageSize: number;
  hasMore: boolean;
  loadingMore: boolean;
  totalCount: number | null;
}

export const DEFAULT_PAGE_SIZE = 50;

export const PUBLIC_ALLOWED_RESOURCES = new Set<DataResource>(['site_content', 'public_team']);

export const PAGINATED_RESOURCES = new Set<PaginatedResource>([
  'users',
  'leads',
  'projects',
  'assignments',
  'certificates',
  'announcements',
  'audit_logs',
  'payouts',
  'applicants',
]);

export function resourceToRealtimeTable(resource: DataResource): RealtimeTable | null {
  if (resource === 'public_team') return null;
  if (resource === 'pinned_members') return 'site_content';
  return resource;
}

export function getPublicRouteResources(pathname: string): DataResource[] {
  if (pathname === '/about') {
    return ['site_content', 'public_team'];
  }
  if (
    pathname === '/' ||
    pathname.startsWith('/services') ||
    pathname.startsWith('/portfolio') ||
    pathname.startsWith('/work') ||
    pathname === '/how-it-works' ||
    pathname.startsWith('/blog') ||
    pathname === '/careers' ||
    pathname === '/contact'
  ) {
    return ['site_content'];
  }
  return [];
}

export function applyRealtimeRowChange<T extends { id: string }, R = Record<string, unknown>>(
  current: T[],
  payload: RealtimeRowPayload,
  mapRow: (row: R) => T
): T[] {
  const eventType = String(payload?.eventType || '').toUpperCase();
  if (eventType === 'INSERT' || eventType === 'UPDATE') {
    const raw = payload?.new;
    if (!raw || !raw.id) return current;
    const mapped = mapRow(raw as R);
    const idx = current.findIndex((item) => item.id === mapped.id);
    if (idx >= 0) {
      const next = current.slice();
      next[idx] = mapped;
      return next;
    }
    return [mapped, ...current];
  }
  if (eventType === 'DELETE') {
    const id = typeof payload?.old?.id === 'string' ? payload.old.id : '';
    if (!id) return current;
    return current.filter((item) => item.id !== id);
  }
  return current;
}

export function mergeUniqueById<T extends { id: string }>(existing: T[], incoming: T[]): T[] {
  if (incoming.length === 0) return existing;
  const result = existing.slice();
  const indexById = new Map<string, number>();
  result.forEach((item, idx) => indexById.set(item.id, idx));

  for (const item of incoming) {
    const existingIdx = indexById.get(item.id);
    if (existingIdx !== undefined) {
      result[existingIdx] = item;
    } else {
      indexById.set(item.id, result.length);
      result.push(item);
    }
  }
  return result;
}

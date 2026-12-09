import React, { useCallback, useRef } from 'react';
import { DataResource } from '../../lib/dataScope';
import { dbService } from '../../lib/dbService';
import { PERMISSIONS } from '../../lib/permissions';
import { realtimeSync } from '../../lib/realtimeSync';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { DEFAULT_SITE_CONTENT } from '../../services/mockData';
import { SecurityAuditLog, SiteContent, User, UserRoleTier } from '../../types';
import { newClientId, sanitizeSiteContent } from '../contextUtils';
import type { ShowToastFn } from './useToast';

export type SiteContentArrayElement<K extends keyof SiteContent> = NonNullable<SiteContent[K]> extends Array<infer E>
  ? E
  : Record<string, unknown>;

type CmsItemLike = { id?: string; slug?: string };

interface UseSiteContentActionsParams {
  siteContent: SiteContent;
  setSiteContent: React.Dispatch<React.SetStateAction<SiteContent>>;
  isAuthenticated: boolean;
  currentTier: UserRoleTier;
  currentUser: User | null;
  loadedResourcesRef: React.MutableRefObject<Set<DataResource>>;
  isPreviewModeRef: React.MutableRefObject<boolean>;
  recordAuditLog: (entry: Omit<SecurityAuditLog, 'id' | 'timestamp'>) => void;
  showToast: ShowToastFn;
}

export function useSiteContentActions({
  siteContent,
  setSiteContent,
  isAuthenticated,
  currentTier,
  currentUser,
  loadedResourcesRef,
  isPreviewModeRef,
  recordAuditLog,
  showToast,
}: UseSiteContentActionsParams) {
  const siteContentRef = useRef<SiteContent>(siteContent);
  siteContentRef.current = siteContent;

  const commitSiteContent = useCallback(
    (change: (prev: SiteContent) => SiteContent): SiteContent | null => {
      const base = siteContentRef.current;
      const next = change(base);
      if (next === base) return null;
      siteContentRef.current = next;
      setSiteContent((prev) => (prev === base ? next : change(prev)));
      return next;
    },
    [setSiteContent]
  );

  const canWriteSiteContent = useCallback(
    (): boolean => isAuthenticated && PERMISSIONS.canEditWebsiteContent(currentTier, currentUser),
    [isAuthenticated, currentTier, currentUser]
  );

  const persistSiteContent = useCallback(
    (content: SiteContent): boolean => {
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
    },
    [canWriteSiteContent, showToast]
  );

  const updateSiteContent = <K extends keyof SiteContent>(
    section: K | Partial<SiteContent>,
    data?: SiteContent[K]
  ) => {
    if (!canWriteSiteContent()) return;

    const newContent = commitSiteContent((prev): SiteContent =>
      typeof section === 'string' ? { ...prev, [section]: data } : { ...prev, ...section }
    );
    if (newContent) {
      persistSiteContent(newContent);
      realtimeSync.broadcast('CMS_UPDATED', newContent);
    }

    recordAuditLog({
      actorId: currentUser?.id || '',
      actorName: currentUser?.name || 'System',
      actorRole: currentTier,
      action: 'CMS_UPDATED',
      details: `Updated website content section: ${
        typeof section === 'string' ? String(section) : Object.keys(section).join(', ')
      }`,
    });
  };

  const addItemToSiteContent = <K extends keyof SiteContent>(
    section: K,
    item: Partial<SiteContentArrayElement<K>>
  ) => {
    if (!canWriteSiteContent()) return;

    const itemLike = item as CmsItemLike;
    const guaranteedItem = {
      ...item,
      id: itemLike.id || itemLike.slug || newClientId(String(section).slice(0, 4)),
    };

    const newContent = commitSiteContent((prev) => {
      const existing = prev[section];
      const currentList: CmsItemLike[] = Array.isArray(existing) ? ([...existing] as CmsItemLike[]) : [];
      return {
        ...prev,
        [section]: [...currentList, guaranteedItem],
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
      details: `Added new item to ${String(section)} (ID: ${guaranteedItem.id})`,
    });
  };

  const removeItemFromSiteContent = <K extends keyof SiteContent>(
    section: K,
    itemId: string,
    targetIndex?: number
  ) => {
    if (!canWriteSiteContent()) return;

    const newContent = commitSiteContent((prev) => {
      const existing = prev[section];
      const currentList: CmsItemLike[] = Array.isArray(existing) ? ([...existing] as CmsItemLike[]) : [];
      let indexToRemove = -1;
      if (typeof targetIndex === 'number' && targetIndex >= 0 && targetIndex < currentList.length) {
        indexToRemove = targetIndex;
      } else if (itemId && typeof itemId === 'string' && itemId.trim() !== '') {
        indexToRemove = currentList.findIndex((item) => item && (item.id === itemId || item.slug === itemId));
      }

      if (indexToRemove === -1) return prev;

      const updatedList = currentList.filter((_, idx) => idx !== indexToRemove);
      return {
        ...prev,
        [section]: updatedList,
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
      details: `Removed item from ${String(section)} (ID: ${itemId || targetIndex})`,
    });
  };

  const updateItemInSiteContent = <K extends keyof SiteContent>(
    section: K,
    itemId: string,
    updatedItem: Partial<SiteContentArrayElement<K>>,
    targetIndex?: number
  ) => {
    if (!canWriteSiteContent()) return;

    const newContent = commitSiteContent((prev) => {
      const existing = prev[section];
      const currentList: CmsItemLike[] = Array.isArray(existing) ? ([...existing] as CmsItemLike[]) : [];

      let indexToUpdate = -1;
      if (typeof targetIndex === 'number' && targetIndex >= 0 && targetIndex < currentList.length) {
        indexToUpdate = targetIndex;
      } else if (itemId && typeof itemId === 'string' && itemId.trim() !== '') {
        indexToUpdate = currentList.findIndex((item) => item && (item.id === itemId || item.slug === itemId));
      }

      if (indexToUpdate === -1) {
        console.warn(`[updateItemInSiteContent] Could not locate unique target item '${itemId}' in section '${String(section)}'`);
        return prev;
      }

      const updatedList = currentList.map((item, idx) => {
        if (idx === indexToUpdate) {
          return {
            ...item,
            ...updatedItem,
            id: item.id || itemId || `${String(section)}-${idx + 1}`,
          };
        }
        return item;
      });

      return {
        ...prev,
        [section]: updatedList,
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
      details: 'CEO performed manual reset of all website content back to default template.',
    });
  };

  const updatePinnedMembers = (pinnedIds: string[]) => {
    const allowed = canWriteSiteContent();
    const newContent = commitSiteContent((prev) => ({ ...prev, pinnedMemberIds: pinnedIds }));
    if (!newContent || !allowed) return;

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

  return {
    siteContentRef,
    commitSiteContent,
    canWriteSiteContent,
    persistSiteContent,
    updateSiteContent,
    addItemToSiteContent,
    removeItemFromSiteContent,
    updateItemInSiteContent,
    resetSiteContent,
    updatePinnedMembers,
  };
}

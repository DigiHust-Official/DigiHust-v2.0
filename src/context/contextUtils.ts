import { DEFAULT_CASE_STUDIES, DEFAULT_SITE_CONTENT } from '../services/mockData';
import { SiteContent } from '../types';

export const LOCAL_STORAGE_KEY = 'digihust_clean_v6';

// LOGIC-009: demo seed records (users, announcements, audit logs) only in dev builds.
export const DEV_SEED = import.meta.env.DEV;

// LOGIC-005: UUID generator for UI/nested items and temporary optimistic keys.
export function newClientId(prefix?: string): string {
  const uid =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  return prefix ? `${prefix}-${uid}` : uid;
}

type CmsArraySectionKey =
  | 'services'
  | 'caseStudies'
  | 'valueProps'
  | 'testimonials'
  | 'teamMembers'
  | 'blogPosts'
  | 'faqs'
  | 'packages';

const CMS_ARRAY_SECTIONS: CmsArraySectionKey[] = [
  'services',
  'caseStudies',
  'valueProps',
  'testimonials',
  'teamMembers',
  'blogPosts',
  'faqs',
  'packages',
];

type CmsItemRecord = { id?: string; slug?: string };

// Helper to guarantee every item in any CMS array has a distinct, unique ID and default case studies are preserved
export const sanitizeSiteContent = (raw: SiteContent | null | undefined): SiteContent => {
  const content: SiteContent = raw ? { ...raw } : { ...DEFAULT_SITE_CONTENT };

  CMS_ARRAY_SECTIONS.forEach((sectionKey) => {
    const arr = content[sectionKey];
    if (Array.isArray(arr)) {
      const seenIds = new Set<string>();
      const normalized = (arr as CmsItemRecord[]).map((item, idx) => {
        if (!item || typeof item !== 'object') return item;
        let id = item.id;
        if (!id || typeof id !== 'string' || id.trim() === '' || seenIds.has(id)) {
          id = item.slug ? `${item.slug}` : `${String(sectionKey).slice(0, 4)}-${idx + 1}`;
          if (seenIds.has(id)) {
            id = `${id}-${idx + 1}`;
          }
        }
        seenIds.add(id);
        return {
          ...item,
          id,
        };
      });
      Object.assign(content, { [sectionKey]: normalized });
    }
  });

  if (!content.caseStudies || content.caseStudies.length === 0) {
    content.caseStudies = DEFAULT_CASE_STUDIES;
  } else {
    content.caseStudies = content.caseStudies.map((cs, idx) => ({
      ...cs,
      id: cs.id || cs.slug || `cs-${idx + 1}`,
    }));
  }

  return content;
};

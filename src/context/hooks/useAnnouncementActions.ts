import React from 'react';
import { dbService } from '../../lib/dbService';
import { Announcement, User } from '../../types';
import { newClientId } from '../contextUtils';
import type { ShowToastFn } from './useToast';

interface UseAnnouncementActionsParams {
  setAnnouncements: React.Dispatch<React.SetStateAction<Announcement[]>>;
  currentUser: User | null;
  showToast: ShowToastFn;
}

export function useAnnouncementActions({
  setAnnouncements,
  currentUser,
  showToast,
}: UseAnnouncementActionsParams) {
  const postAnnouncement = (
    announcementData: Omit<Announcement, 'id' | 'postedBy' | 'postedByName' | 'postedByRole' | 'postedAt'>
  ) => {
    const announcementDraft: Omit<Announcement, 'id'> = {
      ...announcementData,
      postedBy: currentUser?.id || '',
      postedByName: currentUser?.name || 'Management',
      postedByRole: currentUser?.roleTier || (currentUser?.role === 'management' ? 'ceo' : 'group_leader'),
      postedAt: new Date().toISOString(),
    };
    const tempId = newClientId('ann-tmp');
    const optimisticAnnouncement: Announcement = { ...announcementDraft, id: tempId };
    setAnnouncements((prev) => [optimisticAnnouncement, ...prev]);
    dbService.insertAnnouncement(announcementDraft).then((res) => {
      if (res.success && res.announcement) {
        setAnnouncements((prev) => prev.map((a) => (a.id === tempId ? res.announcement! : a)));
      } else {
        setAnnouncements((prev) => prev.filter((a) => a.id !== tempId));
        showToast(res.error || 'Could not post announcement.', 'error', 'Announcement Failed');
      }
    });
  };

  const deleteAnnouncement = (announcementId: string) => {
    setAnnouncements((prev) => prev.filter((a) => a.id !== announcementId));
    dbService.deleteAnnouncement(announcementId);
  };

  return {
    postAnnouncement,
    deleteAnnouncement,
  };
}

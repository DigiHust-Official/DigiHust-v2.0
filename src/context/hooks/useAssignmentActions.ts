import React from 'react';
import { dbService } from '../../lib/dbService';
import {
  Assignment,
  Comment,
  Deliverable,
  Milestone,
  PipelineStage,
  SubTask,
  User,
  UserRoleTier,
} from '../../types';
import { newClientId } from '../contextUtils';
import type { ShowToastFn } from './useToast';

interface UseAssignmentActionsParams {
  assignments: Assignment[];
  setAssignments: React.Dispatch<React.SetStateAction<Assignment[]>>;
  users: User[];
  currentUser: User | null;
  currentTier: UserRoleTier;
  showToast: ShowToastFn;
}

export function useAssignmentActions({
  assignments,
  setAssignments,
  users,
  currentUser,
  currentTier,
  showToast,
}: UseAssignmentActionsParams) {
  const saveAssignmentChange = (assignmentId: string, change: (a: Assignment) => Assignment) => {
    const current = assignments.find((a) => a.id === assignmentId);
    if (!current) return;
    const updated = change(current);
    setAssignments((prev) => prev.map((a) => (a.id === assignmentId ? updated : a)));
    const isAdmin = currentTier === 'ceo' || currentTier === 'manager' || currentUser?.role === 'management';
    dbService.updateAssignment(updated, { isAdmin });
  };

  const createAssignment = (
    assignmentData: Omit<Assignment, 'id' | 'createdAt' | 'subTasks' | 'milestones' | 'deliverables' | 'comments'>
  ) => {
    const assignmentDraft: Omit<Assignment, 'id'> = {
      ...assignmentData,
      subTasks: [],
      milestones: [],
      deliverables: [],
      comments: [],
      createdAt: new Date().toISOString(),
    };
    const tempId = newClientId('asgn-tmp');
    const optimisticAssignment: Assignment = { ...assignmentDraft, id: tempId };
    setAssignments((prev) => [optimisticAssignment, ...prev]);
    dbService.insertAssignment(assignmentDraft).then((res) => {
      if (res.success && res.assignment) {
        setAssignments((prev) => prev.map((a) => (a.id === tempId ? res.assignment! : a)));
      } else {
        setAssignments((prev) => prev.filter((a) => a.id !== tempId));
        showToast(res.error || 'Could not create assignment.', 'error', 'Assignment Failed');
      }
    });
  };

  const updateAssignmentStatus = (assignmentId: string, newStatus: PipelineStage) => {
    saveAssignmentChange(assignmentId, (a) => ({ ...a, status: newStatus }));
  };

  const deleteAssignment = (assignmentId: string) => {
    setAssignments((prev) => prev.filter((a) => a.id !== assignmentId));
    dbService.deleteAssignment(assignmentId);
    showToast('Sprint assignment removed from workspace.', 'info', 'Assignment Deleted');
  };

  const addSubTask = (assignmentId: string, title: string, assignedMemberId: string, dueDate?: string) => {
    const member = users.find((u) => u.id === assignedMemberId);
    const newSubTask: SubTask = {
      id: newClientId('st'),
      title,
      assignedMemberId,
      assignedMemberName: member ? member.name : 'Assigned Member',
      status: 'todo',
      dueDate,
    };
    saveAssignmentChange(assignmentId, (a) => ({ ...a, subTasks: [...a.subTasks, newSubTask] }));
  };

  const toggleSubTask = (assignmentId: string, subTaskId: string) => {
    saveAssignmentChange(assignmentId, (a) => ({
      ...a,
      subTasks: a.subTasks.map((st) => {
        if (st.id === subTaskId) {
          const nextStatus: SubTask['status'] = st.status === 'completed' ? 'in_progress' : 'completed';
          return { ...st, status: nextStatus };
        }
        return st;
      }),
    }));
  };

  const addMilestone = (assignmentId: string, title: string, targetDate: string) => {
    const newMilestone: Milestone = {
      id: newClientId('m'),
      title,
      targetDate,
      isCompleted: false,
    };
    saveAssignmentChange(assignmentId, (a) => ({ ...a, milestones: [...a.milestones, newMilestone] }));
  };

  const toggleMilestone = (assignmentId: string, milestoneId: string) => {
    saveAssignmentChange(assignmentId, (a) => ({
      ...a,
      milestones: a.milestones.map((m) => (m.id === milestoneId ? { ...m, isCompleted: !m.isCompleted } : m)),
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
      notes,
    };
    saveAssignmentChange(assignmentId, (a) => ({ ...a, deliverables: [newDeliverable, ...a.deliverables] }));
  };

  const addAssignmentComment = (assignmentId: string, text: string) => {
    const newComment: Comment = {
      id: newClientId('c'),
      userId: currentUser?.id || '',
      userName: currentUser?.name || 'System',
      userAvatar: currentUser?.avatarUrl,
      userRole: currentUser?.roleTier || currentUser?.role || 'member',
      text,
      timestamp: new Date().toISOString(),
    };
    saveAssignmentChange(assignmentId, (a) => ({ ...a, comments: [...a.comments, newComment] }));
  };

  return {
    createAssignment,
    updateAssignmentStatus,
    deleteAssignment,
    addSubTask,
    toggleSubTask,
    addMilestone,
    toggleMilestone,
    addAssignmentDeliverable,
    addAssignmentComment,
  };
}

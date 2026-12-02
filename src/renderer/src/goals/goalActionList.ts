import type { GoalStatus } from '../../../shared/data'

export type GoalAction = 'rename' | 'edit' | 'complete' | 'archive' | 'activate' | 'delete'

export const GOAL_ACTION_LABEL: Record<GoalAction, string> = {
  rename: 'Rename',
  edit: 'Edit description',
  complete: 'Mark completed',
  archive: 'Archive',
  activate: 'Make active again',
  delete: 'Delete goal…'
}

/** Which actions make sense for a goal in this status, in display order. */
export function availableGoalActions(status: GoalStatus): GoalAction[] {
  switch (status) {
    case 'active':
      return ['rename', 'edit', 'complete', 'archive', 'delete']
    case 'completed':
      return ['rename', 'edit', 'activate', 'archive', 'delete']
    case 'archived':
      return ['rename', 'edit', 'activate', 'delete']
  }
}

/** The status a status-changing action sets, or null for other actions. */
export function statusFor(action: GoalAction): GoalStatus | null {
  return action === 'complete'
    ? 'completed'
    : action === 'archive'
      ? 'archived'
      : action === 'activate'
        ? 'active'
        : null
}

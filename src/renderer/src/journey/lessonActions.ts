import type { LessonProgress, LessonSummary } from '../../../shared/data'

export type LessonAction = 'up' | 'down' | 'complete' | 'uncomplete' | 'rewrite' | 'delete'

export const LESSON_ACTION_LABEL: Record<LessonAction, string> = {
  up: 'Move up',
  down: 'Move down',
  complete: 'Mark complete',
  uncomplete: 'Mark not complete',
  rewrite: 'Rewrite lesson…',
  delete: 'Delete lesson…'
}

/** The actions available for a lesson at `index` of `count`, in menu order. */
export function availableLessonActions(
  lesson: Pick<LessonSummary, 'status' | 'progress'>,
  index: number,
  count: number
): LessonAction[] {
  const out: LessonAction[] = []
  if (index > 0) out.push('up')
  if (index < count - 1) out.push('down')
  out.push(lesson.progress === 'completed' ? 'uncomplete' : 'complete')
  if (lesson.status === 'ready') out.push('rewrite')
  out.push('delete')
  return out
}

/** Progress to restore when un-completing: back to "in progress" if it was ever opened. */
export function progressWhenReopened(lesson: Pick<LessonSummary, 'lastOpenedAt'>): LessonProgress {
  return lesson.lastOpenedAt !== null ? 'in_progress' : 'not_started'
}

/** Deleting this lesson loses study history, so ask for a stronger confirmation. */
export function hasProgress(lesson: Pick<LessonSummary, 'progress' | 'timeSpentSeconds'>): boolean {
  return lesson.progress !== 'not_started' || lesson.timeSpentSeconds > 0
}

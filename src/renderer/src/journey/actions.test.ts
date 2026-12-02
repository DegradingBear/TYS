import { describe, expect, it } from 'vitest'
import { availableGoalActions, statusFor } from '../goals/goalActionList'
import { availableLessonActions, hasProgress, progressWhenReopened } from './lessonActions'

describe('goal actions', () => {
  it('offers status changes that fit the current status', () => {
    expect(availableGoalActions('active')).toEqual([
      'rename',
      'edit',
      'complete',
      'archive',
      'delete'
    ])
    expect(availableGoalActions('completed')).toContain('activate')
    expect(availableGoalActions('archived')).not.toContain('archive')
    for (const s of ['active', 'completed', 'archived'] as const) {
      expect(availableGoalActions(s)).toContain('delete')
    }
  })

  it('maps status actions to statuses', () => {
    expect(statusFor('complete')).toBe('completed')
    expect(statusFor('archive')).toBe('archived')
    expect(statusFor('activate')).toBe('active')
    expect(statusFor('delete')).toBeNull()
  })
})

describe('lesson actions', () => {
  it('only offers moves that are possible', () => {
    const l = { status: 'planned', progress: 'not_started' } as const
    expect(availableLessonActions(l, 0, 3)).toEqual(['down', 'complete', 'delete'])
    expect(availableLessonActions(l, 2, 3)).toEqual(['up', 'complete', 'delete'])
    expect(availableLessonActions(l, 0, 1)).toEqual(['complete', 'delete'])
  })

  it('offers rewrite only for written lessons, and un-complete for completed ones', () => {
    expect(availableLessonActions({ status: 'ready', progress: 'completed' }, 1, 3)).toEqual([
      'up',
      'down',
      'uncomplete',
      'rewrite',
      'delete'
    ])
  })

  it('reopens to in-progress only if the lesson was opened', () => {
    expect(progressWhenReopened({ lastOpenedAt: 5 })).toBe('in_progress')
    expect(progressWhenReopened({ lastOpenedAt: null })).toBe('not_started')
  })

  it('treats any progress or study time as worth a stronger confirmation', () => {
    expect(hasProgress({ progress: 'not_started', timeSpentSeconds: 0 })).toBe(false)
    expect(hasProgress({ progress: 'not_started', timeSpentSeconds: 30 })).toBe(true)
    expect(hasProgress({ progress: 'completed', timeSpentSeconds: 0 })).toBe(true)
  })
})

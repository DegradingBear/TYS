import { describe, expect, it } from 'vitest'
import type { GoalDetail, LessonSummary } from '../../../shared/data'
import { goalStats, hoursAndMinutes } from './goalStats'

const NOW = 1_800_000_000_000
const DAY = 24 * 60 * 60 * 1000

const lesson = (position: number, p: Partial<LessonSummary> = {}): LessonSummary => ({
  id: `l${position}`,
  goalId: 'g',
  position,
  title: `Lesson ${position + 1}`,
  objective: '',
  status: 'ready',
  progress: 'not_started',
  lastOpenedAt: null,
  timeSpentSeconds: 0,
  writeState: 'idle',
  completedAt: null,
  ...p
})

const goal = (lessons: LessonSummary[]): GoalDetail =>
  ({
    id: 'g',
    title: 'g',
    createdAt: NOW - 30 * DAY,
    lessons,
    materials: []
  }) as unknown as GoalDetail

describe('goalStats', () => {
  it('counts progress and finds the next lesson in plan order', () => {
    const s = goalStats(
      goal([
        lesson(2),
        lesson(0, { progress: 'completed', completedAt: NOW - DAY, timeSpentSeconds: 1200 }),
        lesson(1, { progress: 'in_progress', timeSpentSeconds: 300, lastOpenedAt: NOW - 1000 })
      ]),
      NOW
    )
    expect(s).toMatchObject({ total: 3, completed: 1, percent: 33, totalSeconds: 1500 })
    expect(s.next?.id).toBe('l1')
    expect(s.lastStudiedAt).toBe(NOW - 1000)
    expect(s.completedThisWeek).toBe(1)
  })

  it('estimates time left from completed lessons with recorded time', () => {
    const s = goalStats(
      goal([
        lesson(0, { progress: 'completed', timeSpentSeconds: 1200 }),
        lesson(1, { progress: 'completed', timeSpentSeconds: 0 }), // marked done without timing
        lesson(2, { progress: 'completed', timeSpentSeconds: 1800 }),
        lesson(3),
        lesson(4)
      ]),
      NOW
    )
    expect(s.avgSecondsPerLesson).toBe(1500)
    expect(s.estimatedSecondsLeft).toBe(3000)
  })

  it('handles empty and finished goals', () => {
    expect(goalStats(goal([]), NOW)).toMatchObject({ total: 0, percent: 0, next: null })
    const done = goalStats(goal([lesson(0, { progress: 'completed', timeSpentSeconds: 60 })]), NOW)
    expect(done).toMatchObject({ percent: 100, next: null, estimatedSecondsLeft: null })
  })

  it('does not count old completions as this week', () => {
    const s = goalStats(
      goal([lesson(0, { progress: 'completed', completedAt: NOW - 8 * DAY })]),
      NOW
    )
    expect(s.completedThisWeek).toBe(0)
  })
})

describe('hoursAndMinutes', () => {
  it('formats hours first', () => {
    expect(hoursAndMinutes(0)).toBe('0 min')
    expect(hoursAndMinutes(45 * 60)).toBe('45 min')
    expect(hoursAndMinutes(2 * 3600)).toBe('2 h')
    expect(hoursAndMinutes(3 * 3600 + 20 * 60)).toBe('3 h 20 min')
  })
})

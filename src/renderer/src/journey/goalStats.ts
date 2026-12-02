import type { GoalDetail, LessonSummary } from '../../../shared/data'

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

export interface GoalStats {
  total: number
  completed: number
  /** Lessons with content that can be opened now. */
  ready: number
  /** 0–100, rounded. */
  percent: number
  totalSeconds: number
  /** Average time spent on a completed lesson (only lessons with recorded time count). */
  avgSecondsPerLesson: number | null
  /** avgSecondsPerLesson × lessons left; null until there's an average to go on. */
  estimatedSecondsLeft: number | null
  completedThisWeek: number
  lastStudiedAt: number | null
  startedAt: number
  /** The first lesson not yet completed, in plan order. */
  next: LessonSummary | null
}

/** Progress statistics for a goal's lesson path. Pure, so it can be tested without a DOM. */
export function goalStats(goal: GoalDetail, now = Date.now()): GoalStats {
  const lessons = [...goal.lessons].sort((a, b) => a.position - b.position)
  const done = lessons.filter((l) => l.progress === 'completed')
  const timed = done.filter((l) => l.timeSpentSeconds > 0)
  const avg = timed.length
    ? Math.round(timed.reduce((s, l) => s + l.timeSpentSeconds, 0) / timed.length)
    : null
  const left = lessons.length - done.length
  return {
    total: lessons.length,
    completed: done.length,
    ready: lessons.filter((l) => l.status === 'ready').length,
    percent: lessons.length ? Math.round((done.length / lessons.length) * 100) : 0,
    totalSeconds: lessons.reduce((s, l) => s + l.timeSpentSeconds, 0),
    avgSecondsPerLesson: avg,
    estimatedSecondsLeft: avg !== null && left > 0 ? avg * left : null,
    completedThisWeek: done.filter((l) => l.completedAt !== null && now - l.completedAt < WEEK_MS)
      .length,
    lastStudiedAt: lessons.reduce<number | null>(
      (m, l) =>
        l.lastOpenedAt !== null && (m === null || l.lastOpenedAt > m) ? l.lastOpenedAt : m,
      null
    ),
    startedAt: goal.createdAt,
    next: lessons.find((l) => l.progress !== 'completed') ?? null
  }
}

/** "3 h 20 min", "45 min", "0 min": hours-first, for the stats sidebar. */
export function hoursAndMinutes(seconds: number): string {
  const m = Math.round(seconds / 60)
  const h = Math.floor(m / 60)
  if (!h) return `${m} min`
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`
}

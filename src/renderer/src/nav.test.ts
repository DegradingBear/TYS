import { describe, expect, it } from 'vitest'
import { parseSavedPlace, resolveSavedPlace, type SavedPlace } from './nav'

type Lookups = Parameters<typeof resolveSavedPlace>[1]

const lookups = (goals: string[], lessons: string[]): Lookups => ({
  goal: async (id: string) => goals.includes(id),
  lesson: async (id: string) => lessons.includes(id)
})

describe('parseSavedPlace', () => {
  it('round-trips every route', () => {
    const places: SavedPlace[] = [
      { route: { page: 'home' }, goalId: null },
      { route: { page: 'new-goal' }, goalId: null },
      { route: { page: 'goal', goalId: 'g' }, goalId: 'g' },
      { route: { page: 'goal-manage', goalId: 'g' }, goalId: 'g' },
      { route: { page: 'plan', goalId: 'g' }, goalId: 'g' },
      { route: { page: 'lesson', lessonId: 'l' }, goalId: 'g' }
    ]
    for (const p of places) expect(parseSavedPlace(JSON.stringify(p))).toEqual(p)
  })

  it('rejects malformed input', () => {
    for (const raw of [
      null,
      '',
      '{',
      '[]',
      '{"route":{"page":"lesson"}}',
      '{"route":{"page":"x"}}'
    ])
      expect(parseSavedPlace(raw)).toBeNull()
    expect(parseSavedPlace('{"route":{"page":"home","extra":1},"goalId":5}')).toEqual({
      route: { page: 'home' },
      goalId: null
    })
  })
})

describe('resolveSavedPlace', () => {
  it('reopens a route whose target still exists', async () => {
    const route = { page: 'lesson', lessonId: 'l' } as const
    expect(await resolveSavedPlace({ route, goalId: 'g' }, lookups(['g'], ['l']))).toEqual(route)
    const plan = { page: 'plan', goalId: 'g' } as const
    expect(await resolveSavedPlace({ route: plan, goalId: 'g' }, lookups(['g'], []))).toEqual(plan)
  })

  it('falls back to the goal when only the lesson is gone', async () => {
    const place: SavedPlace = { route: { page: 'lesson', lessonId: 'l' }, goalId: 'g' }
    expect(await resolveSavedPlace(place, lookups(['g'], []))).toEqual({
      page: 'goal',
      goalId: 'g'
    })
  })

  it('falls back home when the goal is gone, nothing was saved, or a lookup fails', async () => {
    const lesson: SavedPlace = { route: { page: 'lesson', lessonId: 'l' }, goalId: 'g' }
    expect(await resolveSavedPlace(lesson, lookups([], []))).toEqual({ page: 'home' })
    const goal: SavedPlace = { route: { page: 'goal-manage', goalId: 'g' }, goalId: 'g' }
    expect(await resolveSavedPlace(goal, lookups([], []))).toEqual({ page: 'home' })
    expect(await resolveSavedPlace(null, lookups([], []))).toEqual({ page: 'home' })
    const failing = {
      goal: () => Promise.reject(new Error('x')),
      lesson: () => Promise.reject(new Error('x'))
    }
    expect(await resolveSavedPlace(goal, failing)).toEqual({ page: 'home' })
  })
})

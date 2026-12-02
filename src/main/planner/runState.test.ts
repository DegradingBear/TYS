import { resolve } from 'path'
import { describe, expect, it, vi } from 'vitest'
import { buildConceptTree } from '../../shared/conceptTree'
import {
  openWidget,
  plannerOwesReply,
  type ConceptView,
  type LessonSpec,
  type PlanItem
} from '../../shared/plan'
import { openDatabase, type Db } from '../db/client'
import * as plan from '../db/planRepo'
import * as repo from '../db/repo'
import { LiveText } from './liveText'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))
const { createProfileUpdater } = await import('../feedback')

const fresh = (): Db => openDatabase(':memory:', resolve(__dirname, '../../../drizzle'))

const item = (p: Partial<PlanItem>): PlanItem =>
  ({
    id: Math.random().toString(36),
    role: 'assistant',
    kind: 'text',
    content: '',
    data: null,
    createdAt: 0,
    ...p
  }) as PlanItem
const spectrum = (selected?: number): PlanItem =>
  item({
    kind: 'spectrum',
    data: { question: 'q', points: [{ label: 'a', description: '' }], selected }
  } as Partial<PlanItem>)

describe('planner run state', () => {
  it('records outcomes and turns leftover running runs into interrupted ones', () => {
    const db = fresh()
    const g = plan.createGoalFromPrompt(db, 'g', 'q')
    expect(plan.getPlanRun(db, g)).toEqual({ state: 'idle', error: null })
    plan.setPlanRun(db, g, 'error', 'boom')
    expect(plan.getPlanRun(db, g)).toEqual({ state: 'error', error: 'boom' })
    plan.setPlanRun(db, g, 'running')
    expect(plan.getPlanRun(db, g)).toEqual({ state: 'running', error: null })
    expect(plan.markInterruptedRuns(db)).toBe(1)
    expect(plan.getPlanRun(db, g).state).toBe('interrupted')
    expect(() => plan.setPlanRun(db, g, 'paused' as never)).toThrow(/Invalid run state/)
  })

  it('offers Resume when the planner owes a reply', () => {
    const run = (state: PlanState['run']['state']): PlanState['run'] => ({ state, error: null })
    type PlanState = import('../../shared/plan').PlanState
    const user = item({ role: 'user', content: 'hi' })
    const reply = item({ content: 'hello' })
    const activity = item({ kind: 'activity', content: 'Searching' })
    expect(plannerOwesReply({ busy: false, run: run('done'), items: [user, activity] })).toBe(true)
    expect(plannerOwesReply({ busy: false, run: run('done'), items: [user, reply] })).toBe(false)
    expect(plannerOwesReply({ busy: false, run: run('interrupted'), items: [user, reply] })).toBe(
      true
    )
    expect(plannerOwesReply({ busy: true, run: run('error'), items: [user] })).toBe(false)
  })
})

describe('open widget', () => {
  it('is the newest unanswered spectrum/choice, ignoring activity', () => {
    const s = spectrum()
    expect(openWidget([s, item({ kind: 'activity' })])).toBe(s)
    expect(openWidget([spectrum(), item({ role: 'user', content: 'typed instead' })])).toBeNull()
    expect(openWidget([spectrum(0)])).toBeNull()
    const newer = spectrum()
    expect(openWidget([spectrum(), item({ content: 'x' }), newer])).toBe(newer)
  })
})

describe('live planner text', () => {
  it('saves on first text, every interval, and on finish; empty items are removed', () => {
    const db = fresh()
    const g = plan.createGoalFromPrompt(db, 'g', 'q')
    let now = 0
    const updates: string[] = []
    const live = new LiveText(
      db,
      g,
      (_id, t) => updates.push(t),
      () => {},
      () => now
    )
    const saved = (): string => plan.listPlanItems(db, g).at(-1)!.content

    live.append('\n\n') // whitespace alone doesn't create a message
    expect(plan.listPlanItems(db, g)).toHaveLength(2)
    live.append('Hello')
    expect(saved()).toBe('Hello')
    now = 500
    live.append(' world')
    expect(saved()).toBe('Hello') // not yet: within the save interval
    now = 2500
    live.append('!')
    expect(saved()).toBe('Hello world!')
    live.discard(' world!') // a retried step's text is dropped and saved at once
    expect(saved()).toBe('Hello')
    live.finish()
    expect(saved()).toBe('Hello')
    expect(updates.at(-1)).toBe('Hello')

    live.append('temp')
    live.discard('temp')
    live.finish()
    expect(plan.listPlanItems(db, g).map((i) => i.content)).toEqual(['g', 'q', 'Hello'])
  })
})

describe('concept tree', () => {
  const c = (id: string, prereqIds: string[], isTarget = false): ConceptView => ({
    id,
    title: id,
    why: '',
    isTarget,
    known: false,
    prereqIds
  })
  it('expands each concept once and keeps detached concepts', () => {
    const tree = buildConceptTree([c('a', ['b', 'c'], true), c('b', ['c']), c('c', []), c('x', [])])
    expect(tree.map((n) => n.concept.id)).toEqual(['a', 'x'])
    const [a] = tree
    expect(a.children.map((n) => [n.concept.id, n.repeat])).toEqual([
      ['b', false],
      ['c', true]
    ])
    expect(a.children[0].children[0]).toMatchObject({ repeat: false, concept: { id: 'c' } })
  })
})

describe('profile updater', () => {
  it('runs updates one at a time', async () => {
    let profile = 'start'
    const order: string[] = []
    const update = createProfileUpdater({
      read: () => profile,
      write: (p) => (profile = p),
      decide: async (current, ctx) => {
        order.push(`start ${ctx.feedback} on "${current}"`)
        await new Promise((r) => setTimeout(r, 5))
        order.push(`end ${ctx.feedback}`)
        return `${current}+${ctx.feedback}`
      }
    })
    const ctx = { lessonTitle: 'l', goalTitle: 'g' }
    await Promise.all([update({ ...ctx, feedback: '1' }), update({ ...ctx, feedback: '2' })])
    expect(order).toEqual(['start 1 on "start"', 'end 1', 'start 2 on "start+1"', 'end 2'])
    expect(profile).toBe('start+1+2')
  })

  it("doesn't overwrite a profile edited meanwhile; decides again on the new one", async () => {
    let profile = 'old'
    let calls = 0
    const update = createProfileUpdater({
      read: () => profile,
      write: (p) => (profile = p),
      decide: async (current) => {
        calls++
        if (calls === 1) profile = 'edited in Settings' // changes while the model thinks
        return `${current} + new point`
      }
    })
    await update({ lessonTitle: 'l', goalTitle: 'g', feedback: 'f' })
    expect(profile).toBe('edited in Settings + new point')
    expect(calls).toBe(2)
  })

  it('keeps the profile when the model says no', async () => {
    let profile = 'same'
    const update = createProfileUpdater({
      read: () => profile,
      write: (p) => (profile = p),
      decide: async () => null
    })
    expect(await update({ lessonTitle: 'l', goalTitle: 'g', feedback: 'f' })).toBe(false)
    expect(profile).toBe('same')
  })
})

describe('accepting a plan (edge cases)', () => {
  it('keeps planned lessons the learner already opened', () => {
    const db = fresh()
    const g = plan.createGoalFromPrompt(db, 'g', 'q')
    const spec = (title: string): LessonSpec => ({
      title,
      goal: 'why',
      prerequisites: [],
      topics: [title],
      objectives: ['x'],
      materials: [],
      sources: []
    })
    plan.setPlanDraft(db, g, [spec('A'), spec('B')])
    plan.acceptPlan(db, g)
    const b = repo.listLessons(db, g)[1]
    repo.markLessonOpened(db, b.id) // planned but in progress: kept on re-plan
    plan.setPlanDraft(db, g, [spec('C')])
    plan.acceptPlan(db, g)
    expect(repo.listLessons(db, g).map((l) => `${l.position}:${l.title}`)).toEqual(['0:B', '1:C'])
  })

  it('refuses an empty draft', () => {
    const db = fresh()
    const g = plan.createGoalFromPrompt(db, 'g', 'q')
    plan.setPlanDraft(db, g, [])
    expect(() => plan.acceptPlan(db, g)).toThrow(/no proposed plan/)
  })
})

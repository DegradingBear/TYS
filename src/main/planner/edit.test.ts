import { resolve } from 'path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { LessonSpec, PlanItem } from '../../shared/plan'
import type { AgentTool } from '../agent/types'
import { openDatabase, type Db } from '../db/client'
import * as plan from '../db/planRepo'
import * as repo from '../db/repo'
import { setPromptsRoot } from '../prompts'
import { planStage, renderLessons } from './state'
import { plannerTools } from './tools'
import { buildPlannerTurn } from './turn'

const fresh = (): Db => openDatabase(':memory:', resolve(__dirname, '../../../drizzle'))
beforeAll(() => setPromptsRoot(resolve(__dirname, '../../../prompts')))

const spec = (title: string, extra: Partial<LessonSpec> = {}): LessonSpec => ({
  title,
  goal: `Why ${title} matters for the goal`,
  prerequisites: [],
  topics: [title],
  objectives: [`Do ${title}`],
  materials: [],
  sources: [],
  ...extra
})

/** A goal whose plan (A, B, C, D) was accepted. */
function acceptedGoal(db: Db): { g: string; ids: string[] } {
  const g = plan.createGoalFromPrompt(db, 'Learn things', 'q')
  plan.setPlanDraft(
    db,
    g,
    ['A', 'B', 'C', 'D'].map((t) => spec(t))
  )
  plan.acceptPlan(db, g)
  return { g, ids: plan.listPlanLessons(db, g).map((l) => l.id) }
}

const titles = (db: Db, g: string): string[] => plan.listPlanLessons(db, g).map((l) => l.title)

async function call(tool: AgentTool | undefined, input: unknown): Promise<string> {
  if (!tool) throw new Error('tool not offered')
  const prepared = tool.prepare(input)
  if (!prepared.ok) throw new Error(prepared.error)
  return prepared.run()
}

describe('editing an accepted plan', () => {
  it('adds a lesson at a position and keeps positions contiguous', () => {
    const db = fresh()
    const { g } = acceptedGoal(db)
    plan.addPlannedLesson(db, g, spec('X'), 1)
    plan.addPlannedLesson(db, g, spec('Z'))
    expect(titles(db, g)).toEqual(['A', 'X', 'B', 'C', 'D', 'Z'])
    expect(plan.listPlanLessons(db, g).map((l) => l.position)).toEqual([0, 1, 2, 3, 4, 5])
  })

  it('moves and removes lessons', () => {
    const db = fresh()
    const { g, ids } = acceptedGoal(db)
    plan.movePlanLesson(db, g, ids[3], 0)
    expect(titles(db, g)).toEqual(['D', 'A', 'B', 'C'])
    plan.removePlannedLesson(db, g, ids[1])
    expect(titles(db, g)).toEqual(['D', 'A', 'C'])
    expect(plan.listPlanLessons(db, g).map((l) => l.position)).toEqual([0, 1, 2])
  })

  it('never removes or re-briefs started or completed lessons, but allows renaming', () => {
    const db = fresh()
    const { g, ids } = acceptedGoal(db)
    repo.setLessonProgress(db, ids[0], 'completed')
    repo.markLessonOpened(db, ids[1]) // in progress
    expect(() => plan.removePlannedLesson(db, g, ids[0])).toThrow(/can't be removed/)
    expect(() => plan.removePlannedLesson(db, g, ids[1])).toThrow(/can't be removed/)
    expect(() => plan.updatePlannedLesson(db, g, ids[0], { topics: ['new'] })).toThrow(
      /only its title/
    )
    plan.updatePlannedLesson(db, g, ids[1], { title: 'B, renamed' })
    expect(titles(db, g)[1]).toBe('B, renamed')
  })

  it('sends a written, unstarted lesson back to be rewritten when its brief changes', () => {
    const db = fresh()
    const { g, ids } = acceptedGoal(db)
    repo.setLessonContent(db, ids[2], '# C', 'test')
    expect(plan.updatePlannedLesson(db, g, ids[2], { title: 'C2' })).toEqual({ rewritten: false })
    expect(repo.getLesson(db, ids[2])).toMatchObject({ status: 'ready', title: 'C2' })
    expect(plan.updatePlannedLesson(db, g, ids[2], { topics: ['c', 'd'] })).toEqual({
      rewritten: true
    })
    expect(repo.getLesson(db, ids[2])).toMatchObject({ status: 'planned', contentMarkdown: null })
    expect(plan.listPlanLessons(db, g)[2].spec).toMatchObject({ title: 'C2', topics: ['c', 'd'] })
  })

  it('rejects lessons from another goal', () => {
    const db = fresh()
    const { g } = acceptedGoal(db)
    const other = acceptedGoal(db)
    expect(() => plan.removePlannedLesson(db, g, other.ids[0])).toThrow(/No lesson/)
    expect(() => plan.movePlanLesson(db, g, other.ids[0], 0)).toThrow(/No lesson/)
    expect(() => plan.updatePlannedLesson(db, g, other.ids[0], { title: 'x' })).toThrow(/No lesson/)
    expect(titles(db, other.g)).toEqual(['A', 'B', 'C', 'D'])
  })
})

describe('edit-mode tools', () => {
  it('offers edit tools after acceptance and planning tools before', () => {
    const db = fresh()
    const { g } = acceptedGoal(db)
    const names = (mode: 'plan' | 'edit'): string[] =>
      plannerTools(db, g, () => {}, mode).map((t) => t.name)
    expect(names('edit')).toEqual(
      expect.arrayContaining(['add_lesson', 'update_lesson', 'remove_lesson', 'move_lesson'])
    )
    expect(names('edit')).not.toContain('propose_plan')
    expect(names('plan')).toContain('propose_plan')
    expect(names('plan')).not.toContain('add_lesson')
  })

  it('apply changes with 1-based lesson numbers and report each change', async () => {
    const db = fresh()
    const { g, ids } = acceptedGoal(db)
    let changes = 0
    const tools = plannerTools(db, g, () => changes++, 'edit')
    const tool = (name: string): AgentTool | undefined => tools.find((t) => t.name === name)

    await call(tool('add_lesson'), { position: 3, ...spec('Cosets'), materials: [] })
    expect(titles(db, g)).toEqual(['A', 'B', 'Cosets', 'C', 'D'])
    await call(tool('move_lesson'), { lesson_id: ids[3], position: 1 })
    expect(titles(db, g)).toEqual(['D', 'A', 'B', 'Cosets', 'C'])
    await call(tool('remove_lesson'), { lesson_id: ids[0] })
    await call(tool('set_goal_description'), { description: 'Pass the exam, focused on proofs' })
    expect(repo.getGoal(db, g)?.description).toBe('Pass the exam, focused on proofs')
    expect(changes).toBe(4)
  })

  it('surface rule violations to the model as tool errors', async () => {
    const db = fresh()
    const { g, ids } = acceptedGoal(db)
    repo.setLessonProgress(db, ids[0], 'completed')
    const remove = plannerTools(db, g, () => {}, 'edit').find((t) => t.name === 'remove_lesson')
    await expect(call(remove, { lesson_id: ids[0] })).rejects.toThrow(/can't be removed/)
  })
})

describe('planner state for an accepted goal', () => {
  it('is stage 5 once accepted, unless a new draft is pending', () => {
    const items: PlanItem[] = []
    expect(planStage(items, false, true)).toBe(5)
    expect(planStage(items, true, true)).toBe(4)
    expect(planStage(items, false, false)).toBe(1)
  })

  it('lists the live lessons with ids, status and progress', () => {
    const db = fresh()
    const { g, ids } = acceptedGoal(db)
    repo.setLessonProgress(db, ids[0], 'completed')
    repo.setLessonContent(db, ids[1], '# B', 'test')
    const out = renderLessons(plan.listPlanLessons(db, g))
    expect(out).toContain(`1. A (id ${ids[0]}; not written yet; COMPLETED`)
    expect(out).toContain(`2. B (id ${ids[1]}; written; not started)`)
    expect(out).toContain('Topics: C')

    const turn = buildPlannerTurn(db, g)
    expect(turn.stage).toBe(5)
    expect(turn.input).toContain('Stage 5: edit the goal')
    expect(turn.input).toContain(`(id ${ids[3]}`)
    expect(turn.system).toContain('## Stage 5: edit the goal')
  })

  it('shows no live lessons while still planning', () => {
    const db = fresh()
    const g = plan.createGoalFromPrompt(db, 'Learn things', 'q')
    expect(buildPlannerTurn(db, g)).toMatchObject({ stage: 1 })
    expect(buildPlannerTurn(db, g).input).toContain('## Current lessons (live)\n(none yet)')
  })
})

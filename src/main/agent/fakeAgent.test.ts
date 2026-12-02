import { resolve } from 'path'
import { beforeAll, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../db/client'
import * as plan from '../db/planRepo'
import * as repo from '../db/repo'
import { buildWriterTurn } from '../lessonWriter/context'
import { plannerTools } from '../planner/tools'
import { buildPlannerTurn } from '../planner/turn'
import { setPromptsRoot } from '../prompts'
import { runFakeAgent } from './fakeAgent'
import type { AgentTask, AgentTool } from './types'

const fresh = (): Db => openDatabase(':memory:', resolve(__dirname, '../../../drizzle'))
beforeAll(() => setPromptsRoot(resolve(__dirname, '../../../prompts')))

async function run(
  task: AgentTask,
  input: string,
  tools: AgentTool[] = []
): Promise<{ text: string; activity: string[]; endedByTool: boolean }> {
  let text = ''
  const activity: string[] = []
  const res = await runFakeAgent(
    {
      provider: 'fake',
      task,
      system: 'sys',
      history: [{ role: 'user', content: input }],
      tools,
      web: false,
      effort: 'low',
      signal: new AbortController().signal,
      onText: (t) => (text += t),
      onActivity: (l) => activity.push(l)
    },
    { chunkMs: 0, toolMs: 0 }
  )
  return { text, activity, endedByTool: res.endedByTool }
}

async function plannerTurn(db: Db, g: string): ReturnType<typeof run> {
  const { input, stage } = buildPlannerTurn(db, g)
  return run(
    'planner',
    input,
    plannerTools(db, g, () => {}, stage === 5 ? 'edit' : 'plan')
  )
}

describe('fake agent (test goals)', () => {
  it('marks goals made with the test keyword, without the keyword in the title', () => {
    const db = fresh()
    const g = plan.createGoalFromPrompt(db, '<test> Learn sailing', 'q')
    expect(repo.isTestGoal(db, g)).toBe(true)
    expect(repo.getGoal(db, g)!.title).toBe('Learn sailing')
    expect(repo.isTestGoal(db, plan.createGoalFromPrompt(db, 'Learn sailing', 'q'))).toBe(false)
    expect(repo.getGoal(db, plan.createGoalFromPrompt(db, '<test>', 'q'))!.title).toBe('Test goal')
  })

  it('walks the planner through every stage with the real tools', async () => {
    const db = fresh()
    const g = plan.createGoalFromPrompt(db, '<test> Learn sailing', 'q')

    // Stage 1: the starting-point scale.
    const s1 = await plannerTurn(db, g)
    expect(s1.endedByTool).toBe(true)
    const spectrum = plan.listPlanItems(db, g).find((i) => i.kind === 'spectrum')
    expect(spectrum).toBeDefined()

    // Stage 2: pick a point; the fake maps concepts and proposes a plan.
    plan.setPlanItemData(db, spectrum!.id, { ...spectrum!.data, selected: 1 })
    await plannerTurn(db, g)
    const concepts = plan.getConceptMap(db, g)
    expect(concepts).toHaveLength(4)
    expect(concepts.filter((c) => c.known)).toHaveLength(1)
    expect(plan.getPlanDraft(db, g)).toHaveLength(4)
    expect(repo.getGoal(db, g)!.title).toBe('Test: Learn sailing')

    // Stage 4: any reply revises the plan.
    plan.appendPlanItem(db, g, { role: 'user', kind: 'text', content: 'Add one more' })
    await plannerTurn(db, g)
    expect(plan.getPlanDraft(db, g)).toHaveLength(5)

    // Stage 5: accepted, the edit chat adds a lesson.
    plan.acceptPlan(db, g)
    plan.appendPlanItem(db, g, { role: 'user', kind: 'text', content: 'Another lesson please' })
    const s5 = await plannerTurn(db, g)
    expect(plan.listPlanLessons(db, g)).toHaveLength(6)
    expect(s5.activity.length).toBeGreaterThan(0)
  })

  it('writes a lesson titled from the brief, and answers the tutor and profile turns', async () => {
    const db = fresh()
    const g = plan.createGoalFromPrompt(db, '<test> Learn sailing', 'q')
    plan.setPlanDraft(db, g, [
      {
        title: 'Knots',
        goal: 'Tie the knots sailing needs',
        prerequisites: [],
        topics: ['Bowline'],
        objectives: ['Tie a bowline'],
        materials: [],
        sources: []
      }
    ])
    plan.acceptPlan(db, g)
    const lessonId = plan.listPlanLessons(db, g)[0].id
    const lesson = await run('lesson-writer', buildWriterTurn(db, lessonId).input)
    expect(lesson.text).toMatch(/^# Knots/)
    expect(lesson.text).toContain('<callout')
    expect(lesson.text).toContain('<svg')

    expect((await run('tutor', 'What is a bowline?')).text).toContain('What is a bowline?')
    expect(JSON.parse((await run('profile', 'feedback')).text)).toEqual({ action: 'none' })
  })

  it('stops when aborted', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(
      runFakeAgent({
        provider: 'fake',
        task: 'tutor',
        system: '',
        history: [{ role: 'user', content: 'hi' }],
        tools: [],
        web: false,
        effort: 'low',
        signal: controller.signal,
        onText: () => {}
      })
    ).rejects.toThrow('Stopped.')
  })
})

import { resolve } from 'path'
import { describe, expect, it } from 'vitest'
import type { LessonSpec } from '../../shared/plan'
import { openDatabase, type Db } from './client'
import * as plan from './planRepo'
import * as repo from './repo'

const fresh = (): Db => openDatabase(':memory:', resolve(__dirname, '../../../drizzle'))

const spec = (title: string): LessonSpec => ({
  title,
  goal: `why ${title}`,
  prerequisites: [],
  topics: [title],
  objectives: [`do ${title}`],
  materials: [],
  sources: []
})

describe('planning conversation', () => {
  it('creates a goal from a prompt with the intake question', () => {
    const db = fresh()
    const id = plan.createGoalFromPrompt(db, 'Learn group theory from first principles', 'Q?')
    const goal = repo.getGoal(db, id)!
    expect(goal).toMatchObject({
      title: 'Learn group theory from first principles',
      planStatus: 'planning'
    })
    expect(plan.listPlanItems(db, id).map((i) => [i.role, i.content])).toEqual([
      ['user', 'Learn group theory from first principles'],
      ['assistant', 'Q?']
    ])
  })

  it('shortens long prompts into a provisional title', () => {
    expect(plan.provisionalTitle('x'.repeat(100))).toHaveLength(58)
    expect(plan.provisionalTitle('\n\n  First line\nsecond')).toBe('First line')
  })

  it('stores widget data and updates the selection', () => {
    const db = fresh()
    const g = plan.createGoalFromPrompt(db, 'g', 'q')
    const id = plan.appendPlanItem(db, g, {
      role: 'assistant',
      kind: 'spectrum',
      content: '',
      data: { question: 'Where?', points: [{ label: 'a', description: '' }] }
    })
    plan.setPlanItemData(db, id, {
      question: 'Where?',
      points: [{ label: 'a', description: '' }],
      selected: 0
    })
    const item = plan.getPlanItem(db, g, id)!
    expect(item.kind).toBe('spectrum')
    expect(item.data).toMatchObject({ selected: 0 })
  })
})

describe('concept map', () => {
  it('builds a graph backwards from the goal and merges duplicates', () => {
    const db = fresh()
    const g = plan.createGoalFromPrompt(db, 'g', 'q')
    const [lagrange] = plan.addConcepts(db, g, 'goal', [{ title: "Lagrange's theorem", why: 'Q4' }])
    const [cosets, subgroups] = plan.addConcepts(db, g, lagrange.id, [
      { title: 'Cosets', why: 'proof uses them' },
      { title: 'Subgroups', why: 'cosets are of a subgroup' }
    ])
    const again = plan.addConcepts(db, g, cosets.id, [{ title: 'subgroups', why: 'x' }])
    expect(again[0]).toMatchObject({ id: subgroups.id, existing: true })

    const map = plan.getConceptMap(db, g)
    expect(map).toHaveLength(3)
    expect(map.find((c) => c.id === lagrange.id)).toMatchObject({ isTarget: true })
    expect(map.find((c) => c.id === lagrange.id)!.prereqIds.sort()).toEqual(
      [cosets.id, subgroups.id].sort()
    )
    expect(map.find((c) => c.id === cosets.id)!.prereqIds).toEqual([subgroups.id])
  })

  it('refuses cycles and unknown parents', () => {
    const db = fresh()
    const g = plan.createGoalFromPrompt(db, 'g', 'q')
    const [a] = plan.addConcepts(db, g, 'goal', [{ title: 'A', why: '' }])
    const [b] = plan.addConcepts(db, g, a.id, [{ title: 'B', why: '' }])
    expect(() => plan.addConcepts(db, g, b.id, [{ title: 'A', why: '' }])).toThrow(/depends on it/)
    expect(() => plan.addConcepts(db, g, 'nope', [{ title: 'C', why: '' }])).toThrow(/No concept/)
  })

  it('keeps maps per goal and marks/removes concepts', () => {
    const db = fresh()
    const g1 = plan.createGoalFromPrompt(db, 'g1', 'q')
    const g2 = plan.createGoalFromPrompt(db, 'g2', 'q')
    const [a] = plan.addConcepts(db, g1, 'goal', [{ title: 'A', why: '' }])
    const [b] = plan.addConcepts(db, g1, a.id, [{ title: 'B', why: '' }])
    expect(plan.setConceptsKnown(db, g2, [b.id], true)).toBe(0) // other goal: untouched
    expect(plan.setConceptsKnown(db, g1, [b.id], true)).toBe(1)
    expect(plan.getConceptMap(db, g1).find((c) => c.id === b.id)!.known).toBe(true)
    expect(plan.removeConcept(db, g1, b.id)).toBe(true)
    expect(plan.getConceptMap(db, g1).map((c) => c.prereqIds)).toEqual([[]])
    expect(plan.getConceptMap(db, g2)).toEqual([])
  })
})

describe('accepting a plan', () => {
  it('creates planned lessons with their specs', () => {
    const db = fresh()
    const g = plan.createGoalFromPrompt(db, 'g', 'q')
    plan.setPlanDraft(db, g, [spec('One'), spec('Two')])
    expect(plan.acceptPlan(db, g)).toBe(2)
    const lessons = repo.listLessons(db, g)
    expect(lessons.map((l) => [l.position, l.title, l.status])).toEqual([
      [0, 'One', 'planned'],
      [1, 'Two', 'planned']
    ])
    expect(repo.getGoal(db, g)).toMatchObject({ planStatus: 'accepted' })
    expect(plan.getPlanDraft(db, g)).toBeNull()
    const row = db.$client.prepare('select spec from lessons where title = ?').get('One') as {
      spec: string
    }
    expect(JSON.parse(row.spec)).toMatchObject({ goal: 'why One', objectives: ['do One'] })
  })

  it('re-planning keeps started or written lessons and replaces untouched ones', () => {
    const db = fresh()
    const g = plan.createGoalFromPrompt(db, 'g', 'q')
    plan.setPlanDraft(db, g, [spec('A'), spec('B'), spec('C')])
    plan.acceptPlan(db, g)
    const [a] = repo.listLessons(db, g)
    repo.setLessonContent(db, a.id, '# A', 'test')
    plan.setPlanDraft(db, g, [spec('B2'), spec('C2')])
    plan.acceptPlan(db, g)
    expect(repo.listLessons(db, g).map((l) => `${l.position}:${l.title}`)).toEqual([
      '0:A',
      '1:B2',
      '2:C2'
    ])
  })

  it('needs a draft', () => {
    const db = fresh()
    const g = plan.createGoalFromPrompt(db, 'g', 'q')
    expect(() => plan.acceptPlan(db, g)).toThrow(/no proposed plan/)
  })
})

describe('lesson feedback', () => {
  it('collects feedback across a goal in order', () => {
    const db = fresh()
    const g = repo.createGoal(db, { title: 'g', description: '' })
    const l1 = repo.createLesson(db, g, { title: 'L1', contentMarkdown: 'x' })
    const l2 = repo.createLesson(db, g, { title: 'L2', contentMarkdown: 'x' })
    plan.addLessonFeedback(db, l1, ' too fast ')
    plan.addLessonFeedback(db, l2, 'more examples')
    expect(plan.listGoalFeedback(db, g).map((f) => [f.lessonTitle, f.content])).toEqual([
      ['L1', 'too fast'],
      ['L2', 'more examples']
    ])
  })
})

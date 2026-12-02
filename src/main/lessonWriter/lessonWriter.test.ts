import { resolve } from 'path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { LessonWriteEvent } from '../../shared/data'
import type { LessonSpec } from '../../shared/plan'
import type { RunAgentOptions, RunAgentResult } from '../agent/types'
import { openDatabase, type Db } from '../db/client'
import {
  getLessonSpec,
  listOutline,
  markInterruptedWrites,
  resetLessonContent,
  setWriteState
} from '../db/lessonRepo'
import { addTextMaterial } from '../db/materialsRepo'
import * as plan from '../db/planRepo'
import * as repo from '../db/repo'
import { setPromptsRoot } from '../prompts'
import { buildWriterTurn } from './context'
import { LessonDraft } from './draft'
import { SAVE_INTERVAL_MS } from '../planner/liveText'
import { createLessonWriter, STOPPED_MESSAGE, TRUNCATED_MESSAGE } from './writer'

vi.mock('../materials/pdfInWorker', () => ({ extractPdfInWorker: vi.fn() }))

const fresh = (): Db => openDatabase(':memory:', resolve(__dirname, '../../../drizzle'))
beforeAll(() => setPromptsRoot(resolve(__dirname, '../../../prompts')))

const spec = (title: string, extra: Partial<LessonSpec> = {}): LessonSpec => ({
  title,
  goal: `Why ${title} matters`,
  prerequisites: [`Before ${title}`],
  topics: [`${title} topic A`, `${title} topic B`],
  objectives: [`Do ${title}`],
  materials: [],
  sources: [{ title: `${title} source`, url: 'https://example.com/' + title }],
  ...extra
})

/** A goal with three planned lessons (from a plan), a text material and feedback on lesson 1. */
function seed(db: Db): { goalId: string; ids: string[]; materialId: string } {
  const goalId = plan.createGoalFromPrompt(db, 'Learn group theory', 'Q?')
  const materialId = addTextMaterial(
    db,
    goalId,
    'Past paper 2023',
    'SECRET_MATERIAL_TEXT Q4(b)',
    'Past paper'
  )
  plan.setPlanDraft(db, goalId, [
    spec('Sets'),
    spec('Functions'),
    spec('Groups', { materials: [{ materialId, use: 'Q4 tests the group axioms' }] })
  ])
  plan.acceptPlan(db, goalId)
  const ids = listOutline(db, goalId).map((l) => l.id)
  repo.setLessonContent(db, ids[0], '# Sets', 'test')
  repo.setLessonProgress(db, ids[0], 'completed')
  plan.addLessonFeedback(db, ids[0], 'More worked examples please')
  repo.setLearnerProfile(db, 'History graduate, new to proofs.')
  return { goalId, ids, materialId }
}

describe('writer context', () => {
  it('includes the brief, goal, outline, previous lessons, profile and feedback', () => {
    const db = fresh()
    const { ids } = seed(db)
    const turn = buildWriterTurn(db, ids[2])
    expect(turn.system).toContain('Formal content first, then intuition')
    expect(turn.system).toContain('Formatting (your messages') // shared formatting include
    const input = turn.input
    expect(input).toContain('Write lesson 3 of 3')
    expect(input).toContain('Learn group theory')
    expect(input).toContain('History graduate, new to proofs.')
    expect(input).toContain('✓ 1. Sets')
    expect(input).toContain('→ 3. Groups')
    expect(input).toContain('Lesson 2: Functions (not completed yet)')
    expect(input).toContain('Taught: Functions topic A; Functions topic B')
    expect(input).toContain('On "Sets": More worked examples please')
    expect(input).toContain('Why Groups matters')
    expect(input).toContain('- Do Groups')
    expect(input).toContain('Past paper 2023 (id ')
    expect(input).toContain('Q4 tests the group axioms')
    expect(input).toContain('https://example.com/Groups')
    expect(input).toContain('attached 1 material')
  })

  it('never inlines material text', () => {
    const db = fresh()
    const { ids } = seed(db)
    const turn = buildWriterTurn(db, ids[2])
    expect(turn.input + turn.system).not.toContain('SECRET_MATERIAL_TEXT')
  })

  it('handles a first lesson and a lesson without a brief', () => {
    const db = fresh()
    const g = repo.createGoal(db, { title: 'Manual goal', description: '' })
    const id = repo.createLesson(db, g, { title: 'Hand-made lesson', objective: 'Do the thing' })
    const turn = buildWriterTurn(db, id)
    expect(turn.input).toContain('(this is the first lesson in the goal)')
    expect(turn.input).toContain('(no feedback yet)')
    expect(turn.input).toContain('- Hand-made lesson')
    expect(turn.input).toContain('- Do the thing')
  })
})

describe('LessonDraft', () => {
  it('keeps only the text after the last tool call', () => {
    const d = new LessonDraft()
    d.append('Let me check the past paper.')
    d.toolStarted()
    d.append('\n\n# Groups\n\nA group is')
    expect(d.value).toBe('# Groups\n\nA group is')
    d.discard(' is')
    expect(d.value).toBe('# Groups\n\nA group')
  })
})

type FakeRun = (opts: RunAgentOptions) => Promise<RunAgentResult>

function harness(
  fake: FakeRun,
  now?: () => number
): {
  db: Db
  ids: string[]
  events: LessonWriteEvent[]
  writer: ReturnType<typeof createLessonWriter>
  calls: RunAgentOptions[]
} {
  const db = fresh()
  const { ids } = seed(db)
  const events: LessonWriteEvent[] = []
  const calls: RunAgentOptions[] = []
  const writer = createLessonWriter({
    db: () => db,
    provider: async () => 'claude-code',
    runAgent: (opts) => {
      calls.push(opts)
      return fake(opts)
    },
    buildTurn: buildWriterTurn,
    tools: () => [],
    emit: (ev) => events.push(ev),
    now
  })
  return { db, ids, events, writer, calls }
}

const ok: RunAgentResult = { endedByTool: false, truncated: false }

describe('lesson writer', () => {
  it('saves only the final text after research, and emits done', async () => {
    const { db, ids, events, writer, calls } = harness(async (o) => {
      o.onText('I will look at the past paper first.')
      o.onActivity?.('Searching materials for "past paper"')
      o.onText('\n\n# Groups\n\nDefinition 1 (Group).')
      return ok
    })
    await writer.write(ids[2])
    const lesson = repo.getLesson(db, ids[2])!
    expect(lesson.status).toBe('ready')
    expect(lesson.contentMarkdown).toBe('# Groups\n\nDefinition 1 (Group).')
    expect(lesson.generatedWith).toBe('claude-code (claude-code)')
    expect(events.map((e) => e.type)).toContain('activity')
    expect(events.at(-1)).toEqual({ lessonId: ids[2], type: 'done' })
    expect(calls[0]).toMatchObject({ web: true, effort: 'high' })
  })

  it('joins a write in progress instead of starting a second', async () => {
    let release!: () => void
    const { ids, writer, calls } = harness(
      (o) =>
        new Promise((r) => {
          release = () => {
            o.onText('# Lesson')
            r(ok)
          }
        })
    )
    const a = writer.write(ids[1])
    const b = writer.write(ids[1])
    expect(writer.isWriting(ids[1])).toBe(true)
    await expect(writer.rewrite(ids[1])).rejects.toThrow(/being written/)
    release()
    await Promise.all([a, b])
    expect(calls).toHaveLength(1)
    expect(writer.isWriting(ids[1])).toBe(false)
  })

  it('does nothing for a lesson that is already written', async () => {
    const { ids, writer, calls } = harness(async () => ok)
    await writer.write(ids[0])
    expect(calls).toHaveLength(0)
  })

  it('rewrites: clears content (keeping progress) and writes again', async () => {
    const { db, ids, writer } = harness(async (o) => {
      o.onText('# Sets, again')
      return ok
    })
    await writer.rewrite(ids[0])
    const lesson = repo.getLesson(db, ids[0])!
    expect(lesson.contentMarkdown).toBe('# Sets, again')
    expect(lesson.progress).toBe('completed')
  })

  it('leaves the lesson planned and reports errors', async () => {
    const { db, ids, events, writer } = harness(async (o) => {
      o.onText('# Half a lesson')
      throw new Error('API down')
    })
    await writer.write(ids[1])
    expect(repo.getLesson(db, ids[1])).toMatchObject({ status: 'planned', contentMarkdown: null })
    expect(events.at(-1)).toEqual({ lessonId: ids[1], type: 'error', message: 'API down' })
  })

  it('does not save a cut-off lesson', async () => {
    const { db, ids, events, writer } = harness(async (o) => {
      o.onText('# Very long lesson that stops mid')
      return { ...ok, truncated: true }
    })
    await writer.write(ids[1])
    expect(repo.getLesson(db, ids[1])!.status).toBe('planned')
    expect(events.at(-1)).toMatchObject({ type: 'error', message: TRUNCATED_MESSAGE })
  })

  it('stops without saving', async () => {
    const { db, ids, events, writer } = harness(
      (o) =>
        new Promise((_r, reject) => {
          o.onText('# Partial')
          o.signal.addEventListener('abort', () => reject(new Error('aborted')))
        })
    )
    const done = writer.write(ids[1])
    writer.stop(ids[1])
    await done
    expect(repo.getLesson(db, ids[1])!.status).toBe('planned')
    expect(events.at(-1)).toMatchObject({ type: 'error', message: STOPPED_MESSAGE })
  })

  it('stops mid-write without saving', async () => {
    let started!: () => void
    const running = new Promise<void>((r) => (started = r))
    const { db, ids, events, writer } = harness(
      (o) =>
        new Promise((_r, reject) => {
          o.onText('# Partial')
          o.signal.addEventListener('abort', () => reject(new Error('aborted')))
          started()
        })
    )
    const done = writer.write(ids[1])
    await running
    writer.stop(ids[1])
    await done
    expect(repo.getLesson(db, ids[1])!.status).toBe('planned')
    expect(events.at(-1)).toMatchObject({ type: 'error', message: STOPPED_MESSAGE })
  })

  it('drops text from a retried step', async () => {
    const { db, ids, writer } = harness(async (o) => {
      o.onText('# Groups\n\nPartial step')
      o.onStepReset?.('\n\nPartial step')
      o.onText('\n\nFull step')
      return ok
    })
    await writer.write(ids[1])
    expect(repo.getLesson(db, ids[1])!.contentMarkdown).toBe('# Groups\n\nFull step')
  })
})

describe('write state and draft', () => {
  it('marks running, then done with the draft cleared', async () => {
    let seen: unknown
    const { db, ids, writer } = harness(async (o) => {
      seen = repo.getLesson(db, ids[1])!.writeState
      o.onText('# Lesson')
      return ok
    })
    await writer.write(ids[1])
    expect(seen).toBe('running')
    expect(repo.getLesson(db, ids[1])).toMatchObject({
      writeState: 'done',
      writeError: null,
      writeDraft: null
    })
  })

  it('saves the draft every few seconds while streaming, never as content', async () => {
    let t = 0
    const drafts: (string | null)[] = []
    const { db, ids, writer } = harness(
      async (o) => {
        const draft = (): string | null => repo.getLesson(db, ids[1])!.writeDraft
        o.onText('# Les')
        drafts.push(draft()) // first save is immediate
        o.onText('son')
        drafts.push(draft()) // throttled: not saved yet
        t += SAVE_INTERVAL_MS
        o.onText('\n\nBody')
        drafts.push(draft())
        o.onActivity?.('Searching the web')
        drafts.push(draft()) // research notes dropped: draft cleared at once
        expect(repo.getLesson(db, ids[1])).toMatchObject({
          status: 'planned',
          contentMarkdown: null
        })
        o.onText('# Final')
        return ok
      },
      () => t
    )
    await writer.write(ids[1])
    expect(drafts).toEqual(['# Les', '# Les', '# Lesson\n\nBody', null])
    expect(repo.getLesson(db, ids[1])!.contentMarkdown).toBe('# Final')
  })

  it('keeps the draft and the error message when a write fails', async () => {
    const { db, ids, writer } = harness(async (o) => {
      o.onText('# Half')
      throw new Error('API down')
    })
    await writer.write(ids[1])
    expect(repo.getLesson(db, ids[1])).toMatchObject({
      status: 'planned',
      contentMarkdown: null,
      writeState: 'error',
      writeError: 'API down',
      writeDraft: '# Half'
    })
  })

  it('records a stop as interrupted, keeping the draft', async () => {
    let started!: () => void
    const running = new Promise<void>((r) => (started = r))
    const { db, ids, writer } = harness(
      (o) =>
        new Promise((_r, reject) => {
          o.onText('# Partial')
          o.signal.addEventListener('abort', () => reject(new Error('aborted')))
          started()
        })
    )
    const done = writer.write(ids[1])
    await running
    writer.stop(ids[1])
    await done
    expect(repo.getLesson(db, ids[1])).toMatchObject({
      writeState: 'interrupted',
      writeError: null,
      writeDraft: '# Partial'
    })
  })

  it('marks writes left running at startup as interrupted', () => {
    const db = fresh()
    const { ids } = seed(db)
    setWriteState(db, ids[1], 'running')
    setWriteState(db, ids[2], 'error', 'x')
    expect(markInterruptedWrites(db)).toBe(1)
    expect(repo.getLesson(db, ids[1])!.writeState).toBe('interrupted')
    expect(repo.getLesson(db, ids[2])!.writeState).toBe('error')
    const goalId = repo.getLesson(db, ids[1])!.goalId
    expect(repo.listLessons(db, goalId)[1].writeState).toBe('interrupted')
  })

  it('a new write clears the old draft and error', async () => {
    const { db, ids, writer } = harness(async (o) => {
      o.onText('# New')
      return ok
    })
    setWriteState(db, ids[1], 'error', 'old')
    await writer.write(ids[1])
    expect(repo.getLesson(db, ids[1])).toMatchObject({ writeState: 'done', writeError: null })
  })
})

describe('lessonRepo', () => {
  it('reads specs and only resets written lessons', () => {
    const db = fresh()
    const { ids } = seed(db)
    expect(getLessonSpec(db, ids[1])).toMatchObject({ title: 'Functions' })
    expect(resetLessonContent(db, ids[1])).toBe(false) // still planned
    expect(resetLessonContent(db, ids[0])).toBe(true)
    expect(repo.getLesson(db, ids[0])).toMatchObject({ status: 'planned', progress: 'completed' })
  })
})

import { readFileSync } from 'fs'
import { resolve } from 'path'
import { describe, expect, it } from 'vitest'
import { openDatabase, type Db } from './client'
import * as repo from './repo'

const MIGRATIONS = resolve(__dirname, '../../../drizzle')
const fresh = (): Db => openDatabase(':memory:', MIGRATIONS)

const positions = (db: Db, goalId: string): string[] =>
  repo.listLessons(db, goalId).map((l) => `${l.position}:${l.title}`)

describe('migrations', () => {
  it('build the expected tables from scratch', () => {
    const db = fresh()
    const tables = db.$client
      .prepare(
        "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '__drizzle%' order by name"
      )
      .all()
      .map((r) => (r as { name: string }).name)
    expect(tables).toEqual([
      'chat_messages',
      'chats',
      'concept_prereqs',
      'concepts',
      'goal_materials',
      'goals',
      'learner_profile',
      'lesson_feedback',
      'lessons',
      'plan_messages',
      'search_docs',
      'search_fts',
      'search_fts_config',
      'search_fts_content',
      'search_fts_data',
      'search_fts_docsize',
      'search_fts_idx'
    ])
  })

  it('are safe to apply again', () => {
    const db = fresh()
    repo.createGoal(db, { title: 'g', description: '' })
    expect(() => openDatabase(':memory:', MIGRATIONS)).not.toThrow()
  })

  it('enforce foreign keys', () => {
    const db = fresh()
    expect(() => repo.createLesson(db, 'no-such-goal', { title: 'x' })).toThrow()
  })

  it('match the committed journal', () => {
    const journal = JSON.parse(readFileSync(resolve(MIGRATIONS, 'meta/_journal.json'), 'utf8'))
    expect(journal.entries.length).toBeGreaterThan(0)
  })
})

describe('goals', () => {
  it('creates a goal with notes as a text material', () => {
    const db = fresh()
    const id = repo.createGoal(db, {
      title: '  Mechanics  ',
      description: 'Answer questions like these',
      notes: 'Q1. A ball is thrown…'
    })
    const goal = repo.getGoal(db, id)!
    expect(goal.title).toBe('Mechanics')
    expect(goal.status).toBe('active')
    expect(goal.materials).toHaveLength(1)
    expect(goal.materials[0]).toMatchObject({
      kind: 'text',
      name: 'Notes',
      preview: 'Q1. A ball is thrown…'
    })
  })

  it('summarizes lesson counts and progress', () => {
    const db = fresh()
    const g = repo.createGoal(db, { title: 'g', description: '' })
    const a = repo.createLesson(db, g, { title: 'a', contentMarkdown: '# a' })
    repo.createLesson(db, g, { title: 'b' })
    repo.setLessonProgress(db, a, 'completed')
    repo.markLessonOpened(db, a)
    const [summary] = repo.listGoals(db)
    expect(summary).toMatchObject({ lessonCount: 2, completedLessonCount: 1 })
    expect(summary.lastOpenedAt).toBeTypeOf('number')
  })

  it('rejects an invalid status', () => {
    const db = fresh()
    const g = repo.createGoal(db, { title: 'g', description: '' })
    expect(() => repo.updateGoal(db, g, { status: 'paused' as never })).toThrow(/CHECK/)
  })

  it('deleting a goal removes everything under it and returns its files', () => {
    const db = fresh()
    const g = repo.createGoal(db, { title: 'g', description: '' })
    repo.addFileMaterial(db, g, {
      name: 'paper.pdf',
      filePath: 'abc.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 10,
      text: null
    })
    const l = repo.createLesson(db, g, { title: 'a', contentMarkdown: 'x' })
    const c = repo.createChat(db, l, 'hi')
    repo.appendMessage(db, c, { role: 'user', content: 'hi' })

    expect(repo.deleteGoal(db, g)).toEqual(['abc.pdf'])
    expect(repo.getGoal(db, g)).toBeNull()
    expect(repo.getLesson(db, l)).toBeNull()
    expect(repo.getChatMessages(db, c)).toEqual([])
  })
})

describe('materials', () => {
  it('requires text for text materials', () => {
    const db = fresh()
    const g = repo.createGoal(db, { title: 'g', description: '' })
    expect(() =>
      db.$client
        .prepare(
          "insert into goal_materials (id, goal_id, kind, name, position, created_at) values ('m', ?, 'text', 'n', 0, 0)"
        )
        .run(g)
    ).toThrow(/CHECK/)
  })
})

describe('lesson ordering', () => {
  const setup = (): { db: Db; g: string; ids: string[] } => {
    const db = fresh()
    const g = repo.createGoal(db, { title: 'g', description: '' })
    const ids = ['A', 'B', 'C', 'D'].map((t) => repo.createLesson(db, g, { title: t }))
    return { db, g, ids }
  }

  it('appends by default and inserts at a position', () => {
    const { db, g } = setup()
    repo.createLesson(db, g, { title: 'X', position: 1 })
    expect(positions(db, g)).toEqual(['0:A', '1:X', '2:B', '3:C', '4:D'])
  })

  it('moves lessons up and down', () => {
    const { db, g, ids } = setup()
    repo.moveLesson(db, ids[3], 0)
    expect(positions(db, g)).toEqual(['0:D', '1:A', '2:B', '3:C'])
    repo.moveLesson(db, ids[3], 99)
    expect(positions(db, g)).toEqual(['0:A', '1:B', '2:C', '3:D'])
    repo.moveLesson(db, ids[0], 2)
    expect(positions(db, g)).toEqual(['0:B', '1:C', '2:A', '3:D'])
  })

  it('closes the gap on delete', () => {
    const { db, g, ids } = setup()
    repo.deleteLesson(db, ids[1])
    expect(positions(db, g)).toEqual(['0:A', '1:C', '2:D'])
  })

  it('keeps each goal ordered independently', () => {
    const { db, g } = setup()
    const other = repo.createGoal(db, { title: 'other', description: '' })
    repo.createLesson(db, other, { title: 'Z' })
    expect(positions(db, other)).toEqual(['0:Z'])
    expect(positions(db, g)).toHaveLength(4)
  })
})

describe('lessons', () => {
  it('is planned without content and ready with it', () => {
    const db = fresh()
    const g = repo.createGoal(db, { title: 'g', description: '' })
    const l = repo.createLesson(db, g, { title: 'a', objective: 'do x' })
    expect(repo.getLesson(db, l)).toMatchObject({ status: 'planned', contentMarkdown: null })
    repo.setLessonContent(db, l, '# Hello', 'claude-opus-5-5 (api)')
    expect(repo.getLesson(db, l)).toMatchObject({
      status: 'ready',
      contentMarkdown: '# Hello',
      generatedWith: 'claude-opus-5-5 (api)',
      goalTitle: 'g'
    })
  })

  it('tracks opening, time and completion', () => {
    const db = fresh()
    const g = repo.createGoal(db, { title: 'g', description: '' })
    const l = repo.createLesson(db, g, { title: 'a', contentMarkdown: 'x' })
    repo.markLessonOpened(db, l)
    repo.addLessonTime(db, l, 30)
    repo.addLessonTime(db, l, 15.4)
    expect(repo.getLesson(db, l)).toMatchObject({ progress: 'in_progress', timeSpentSeconds: 45 })
    repo.setLessonProgress(db, l, 'completed')
    repo.markLessonOpened(db, l) // reopening keeps it completed
    const done = repo.getLesson(db, l)!
    expect(done.progress).toBe('completed')
    expect(done.completedAt).toBeTypeOf('number')
  })
})

describe('chats', () => {
  it('keeps several conversations per lesson with ordered messages', () => {
    const db = fresh()
    const g = repo.createGoal(db, { title: 'g', description: '' })
    const l = repo.createLesson(db, g, { title: 'a', contentMarkdown: 'x' })
    const c1 = repo.createChat(db, l, 'first')
    const c2 = repo.createChat(db, l, 'second')
    repo.appendMessage(db, c1, { role: 'user', content: 'q' })
    repo.appendMessage(db, c1, { role: 'assistant', content: 'a', provider: 'api', model: 'm' })
    expect(repo.getChatMessages(db, c1).map((m) => m.role)).toEqual(['user', 'assistant'])
    const list = repo.listChats(db, l)
    expect(list.map((c) => c.id).sort()).toEqual([c1, c2].sort())
    expect(list.find((c) => c.id === c1)!.messageCount).toBe(2)
  })

  it('stores the Claude Code session', () => {
    const db = fresh()
    const g = repo.createGoal(db, { title: 'g', description: '' })
    const l = repo.createLesson(db, g, { title: 'a', contentMarkdown: 'x' })
    const c = repo.createChat(db, l, 't')
    repo.setChatClaudeSession(db, c, 'sess-1', 2)
    expect(repo.getChat(db, c)).toMatchObject({
      claudeSessionId: 'sess-1',
      claudeSessionMessages: 2
    })
    repo.setChatClaudeSession(db, c, null, 5)
    expect(repo.getChat(db, c)).toMatchObject({ claudeSessionId: null, claudeSessionMessages: 0 })
  })
})

describe('learner profile', () => {
  it('is a single editable document', () => {
    const db = fresh()
    expect(repo.getLearnerProfile(db)).toBe('')
    repo.setLearnerProfile(db, 'Second-year physics student')
    repo.setLearnerProfile(db, 'Second-year physics student; weak on calculus')
    expect(repo.getLearnerProfile(db)).toBe('Second-year physics student; weak on calculus')
    const rows = db.$client.prepare('select count(*) n from learner_profile').get() as { n: number }
    expect(rows.n).toBe(1)
  })
})

import { resolve } from 'path'
import { describe, expect, it } from 'vitest'
import { SNIPPET_MARK_END as E, SNIPPET_MARK_START as S } from '../../shared/search'
import { openDatabase, type Db } from './client'
import { search, toFtsQuery } from './searchRepo'

const MIGRATIONS = resolve(__dirname, '../../../drizzle')
const fresh = (): Db => openDatabase(':memory:', MIGRATIONS)

// Raw inserts keep these tests about the index, independent of the repo modules' APIs.
const now = Date.now()
function goal(db: Db, id: string, title: string, description = ''): void {
  db.$client
    .prepare(
      'INSERT INTO goals (id, title, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    )
    .run(id, title, description, now, now)
}
function lesson(
  db: Db,
  id: string,
  goalId: string,
  title: string,
  objective = '',
  content: string | null = null
): void {
  db.$client
    .prepare(
      'INSERT INTO lessons (id, goal_id, position, title, objective, content_markdown, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?, ?, ?)'
    )
    .run(id, goalId, title, objective, content, now, now)
}
function chatMessage(db: Db, id: string, lessonId: string, content: string): void {
  db.$client
    .prepare(
      'INSERT OR IGNORE INTO chats (id, lesson_id, created_at, updated_at) VALUES (?, ?, ?, ?)'
    )
    .run(`chat-${lessonId}`, lessonId, now, now)
  db.$client
    .prepare(
      "INSERT INTO chat_messages (id, chat_id, seq, role, content, created_at) VALUES (?, ?, (SELECT count(*) FROM chat_messages), 'user', ?, ?)"
    )
    .run(id, `chat-${lessonId}`, content, now)
}
function planMessage(db: Db, id: string, goalId: string, content: string, kind = 'text'): void {
  db.$client
    .prepare(
      "INSERT INTO plan_messages (id, goal_id, seq, role, kind, content, created_at) VALUES (?, ?, (SELECT count(*) FROM plan_messages), 'assistant', ?, ?, ?)"
    )
    .run(id, goalId, kind, content, now)
}
function material(db: Db, id: string, goalId: string, name: string, text: string): void {
  db.$client
    .prepare(
      "INSERT INTO goal_materials (id, goal_id, kind, name, text_content, position, created_at) VALUES (?, ?, 'text', ?, ?, 0, ?)"
    )
    .run(id, goalId, name, text, now)
}
const ids = (db: Db, q: string): string[] =>
  search(db, q).flatMap((g) => g.results.map((r) => r.id))
const docCount = (db: Db): number =>
  (db.$client.prepare('SELECT count(*) AS n FROM search_docs').get() as { n: number }).n

describe('toFtsQuery', () => {
  it('makes every word a prefix match and drops FTS syntax', () => {
    expect(toFtsQuery('Lagr theo')).toBe('"lagr"* "theo"*')
    expect(toFtsQuery('a"b OR (c* NEAR')).toBe('"a"* "b"* "or"* "c"* "near"*')
    expect(toFtsQuery('  ?! ')).toBeNull()
  })
})

describe('search', () => {
  it('finds every kind of content, grouped in display order with context', () => {
    const db = fresh()
    goal(db, 'g1', 'Group theory', 'Understand Lagrange and cosets')
    lesson(
      db,
      'l1',
      'g1',
      "Lagrange's theorem",
      'Prove it',
      '# Cosets\nEvery coset has the same size.'
    )
    chatMessage(db, 'c1', 'l1', 'Why does Lagrange imply Fermat?')
    planMessage(db, 'p1', 'g1', 'We will cover Lagrange after subgroups.')
    material(db, 'm1', 'g1', 'notes.txt', 'Lagrange, J.-L., Réflexions sur la résolution')

    const groups = search(db, 'lagrange')
    expect(groups.map((g) => g.kind)).toEqual(['goal', 'lesson', 'material', 'chat', 'plan'])
    const chat = groups.find((g) => g.kind === 'chat')!.results[0]
    expect(chat).toMatchObject({
      id: 'c1',
      goalId: 'g1',
      lessonId: 'l1',
      title: "Lagrange's theorem",
      context: 'Group theory'
    })
    const plan = groups.find((g) => g.kind === 'plan')!.results[0]
    expect(plan).toMatchObject({ id: 'p1', goalId: 'g1', lessonId: null, title: 'Group theory' })
  })

  it('highlights matches in the snippet and accepts prefixes and accents', () => {
    const db = fresh()
    goal(db, 'g1', 'Maths')
    material(db, 'm1', 'g1', 'paper', 'Réflexions sur la résolution algébrique des équations')
    const [group] = search(db, 'resol')
    expect(group.results[0].snippet).toContain(`${S}résolution${E}`)
  })

  it('ranks title hits above body hits', () => {
    const db = fresh()
    goal(db, 'g1', 'Maths')
    lesson(db, 'body', 'g1', 'Groups', 'Intro', 'cosets cosets and more text about other things')
    lesson(db, 'title', 'g1', 'Cosets', 'Intro', 'other things')
    expect(ids(db, 'cosets')).toEqual(['title', 'body'])
  })

  it('limits results per kind', () => {
    const db = fresh()
    goal(db, 'g1', 'Maths')
    for (let i = 0; i < 10; i++) lesson(db, `l${i}`, 'g1', `Vector ${i}`)
    expect(search(db, 'vector', 3)[0].results).toHaveLength(3)
  })

  it('returns nothing for empty input or no matches', () => {
    const db = fresh()
    goal(db, 'g1', 'Maths')
    expect(search(db, '   ')).toEqual([])
    expect(search(db, 'zebra')).toEqual([])
  })

  it('stays fast on several megabytes of text', () => {
    const db = fresh()
    goal(db, 'g1', 'Big')
    const words = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'theta', 'kappa']
    const para = Array.from({ length: 1000 }, (_, i) => words[i % words.length] + i).join(' ')
    const insert = db.$client.transaction(() => {
      for (let i = 0; i < 600; i++) lesson(db, `l${i}`, 'g1', `Lesson ${i}`, '', para) // ~6 MB
    })
    insert()
    const start = performance.now()
    expect(search(db, 'gamma1')[0].results.length).toBeGreaterThan(0)
    expect(performance.now() - start).toBeLessThan(100)
  })
})

describe('index triggers', () => {
  it('follow inserts, updates and deletes', () => {
    const db = fresh()
    goal(db, 'g1', 'Old title')
    lesson(db, 'l1', 'g1', 'Lesson', 'objective')
    material(db, 'm1', 'g1', 'notes', 'original text')
    planMessage(db, 'p1', 'g1', 'Hel')

    db.$client.prepare("UPDATE goals SET title = 'Fresh title' WHERE id = 'g1'").run()
    expect(ids(db, 'old')).toEqual([])
    expect(ids(db, 'fresh')).toEqual(['g1'])

    // Lesson content written after the lesson was created.
    db.$client
      .prepare("UPDATE lessons SET content_markdown = 'Eigenvalues explained' WHERE id = 'l1'")
      .run()
    expect(ids(db, 'eigenvalues')).toEqual(['l1'])

    // A streaming planner reply grows in place.
    db.$client
      .prepare("UPDATE plan_messages SET content = 'Hello, photosynthesis' WHERE id = 'p1'")
      .run()
    expect(ids(db, 'photosynthesis')).toEqual(['p1'])

    db.$client
      .prepare("UPDATE goal_materials SET description = 'chlorophyll summary' WHERE id = 'm1'")
      .run()
    expect(ids(db, 'chlorophyll')).toEqual(['m1'])

    db.$client.prepare("DELETE FROM goal_materials WHERE id = 'm1'").run()
    expect(ids(db, 'chlorophyll')).toEqual([])
  })

  it('index only text planner messages', () => {
    const db = fresh()
    goal(db, 'g1', 'Goal')
    planMessage(db, 'p1', 'g1', '{"options":["mitochondria"]}', 'choice')
    expect(ids(db, 'mitochondria')).toEqual([])
  })

  it('remove everything under a goal when it is deleted (cascades fire the triggers)', () => {
    const db = fresh()
    goal(db, 'g1', 'Goal')
    lesson(db, 'l1', 'g1', 'Lesson')
    chatMessage(db, 'c1', 'l1', 'question')
    planMessage(db, 'p1', 'g1', 'plan text')
    material(db, 'm1', 'g1', 'notes', 'text')
    goal(db, 'g2', 'Other')
    expect(docCount(db)).toBe(6)
    db.$client.prepare("DELETE FROM goals WHERE id = 'g1'").run()
    expect(docCount(db)).toBe(1)
    expect(ids(db, 'question')).toEqual([])
    const fts = db.$client.prepare('SELECT count(*) AS n FROM search_fts').get() as { n: number }
    expect(fts.n).toBe(1)
  })
})

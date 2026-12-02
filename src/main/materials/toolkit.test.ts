import { cpSync, mkdtempSync, readFileSync, readdirSync, truncateSync, writeFileSync } from 'fs'
import { readFile, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { AgentTool } from '../agent/types'
import { openDatabase, type Db } from '../db/client'
import * as repo from '../db/repo'
import { materialsAgentTools } from './agentTools'
import { attachFiles, MAX_FILE_BYTES, MAX_MATERIAL_TEXT_CHARS } from './attach'
import { extractPdfText, PAGE_BREAK } from './pdf'
import { makeTestPdf } from './testPdf'
import { createMaterialsToolkit, parsePages } from './toolkit'

// The worker entry only exists in the electron-vite build; extract in-process in tests.
vi.mock('./pdfInWorker', () => ({
  extractPdfInWorker: async (path: string) => extractPdfText(await readFile(path))
}))

const MIGRATIONS = resolve(__dirname, '../../../drizzle')
const tmp = mkdtempSync(join(tmpdir(), 'tyss-materials-'))
afterAll(() => rm(tmp, { recursive: true, force: true }))

const fresh = (): Db => openDatabase(':memory:', MIGRATIONS)

/** A goal with a 3-page past paper, a mark scheme and a pasted note, plus another goal. */
function setup(): {
  db: Db
  goal: string
  other: string
  paper: string
  scheme: string
  note: string
  secret: string
} {
  const db = fresh()
  const goal = repo.createGoal(db, { title: 'Mechanics', description: '' })
  const other = repo.createGoal(db, { title: 'Other', description: '' })
  const paper = repo.addFileMaterial(db, goal, {
    name: 'paper-2023.pdf',
    filePath: 'a.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 100,
    pageCount: 3,
    text: [
      'Question 1 projectile motion',
      'Question 2 energy conservation',
      'Question 3 circular motion'
    ].join(PAGE_BREAK),
    description: 'Past paper 2023'
  })
  const scheme = repo.addFileMaterial(db, goal, {
    name: 'ms-2023.pdf',
    filePath: 'b.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 100,
    pageCount: 1,
    text: 'Award 1 mark for a past paper style answer to the projectile question',
    description: 'Mark scheme 2023'
  })
  const note = repo.addTextMaterial(db, goal, 'Teacher notes', 'Focus on energy methods.', 'Notes')
  const secret = repo.addTextMaterial(
    db,
    other,
    'Secret',
    'projectile secrets',
    'Past paper other goal'
  )
  return { db, goal, other, paper, scheme, note, secret }
}

const store = (): string => mkdtempSync(join(tmp, 'store-'))

describe('materials in the database', () => {
  it('stores and updates descriptions and page counts', () => {
    const { db, goal, paper, note } = setup()
    const view = repo.getGoal(db, goal)!.materials
    expect(view.find((m) => m.id === paper)).toMatchObject({
      description: 'Past paper 2023',
      pageCount: 3,
      hasText: true
    })
    expect(
      repo.updateMaterial(db, note, { name: '  Notes v2 ', description: ' Revision notes ' })
    ).toBe(true)
    expect(repo.getGoal(db, goal)!.materials.find((m) => m.id === note)).toMatchObject({
      name: 'Notes v2',
      description: 'Revision notes',
      pageCount: null
    })
    expect(repo.updateMaterial(db, 'missing', { name: 'x' })).toBe(false)
  })

  it('lists materials without loading their full text', () => {
    const { db, goal } = setup()
    repo.addTextMaterial(db, goal, 'Huge', 'y'.repeat(100_000))
    const huge = repo.getGoal(db, goal)!.materials.find((m) => m.name === 'Huge')!
    expect(huge.preview).toHaveLength(280)
    expect(huge.hasText).toBe(true)
    expect(Object.keys(huge)).not.toContain('textContent')
    expect(repo.countMaterials(db, goal)).toBe(4)
  })

  it('never stores blank text', () => {
    const { db, goal } = setup()
    const blank = repo.addFileMaterial(db, goal, {
      name: 'scan.pdf',
      filePath: 's.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 1,
      text: '  \n ',
      pageCount: 2
    })
    expect(repo.getGoal(db, goal)!.materials.find((m) => m.id === blank)!.hasText).toBe(false)
    expect(() => repo.addTextMaterial(db, goal, 'Empty', '   ')).toThrow(/needs some text/)
  })

  it('upgrades a database created before descriptions existed', () => {
    // Build a migrations folder holding only the first migration, as an older install had.
    const old = join(tmp, 'old-migrations')
    cpSync(MIGRATIONS, old, { recursive: true })
    const journal = JSON.parse(readFileSync(join(old, 'meta/_journal.json'), 'utf8'))
    journal.entries = journal.entries.slice(0, 1)
    writeFileSync(join(old, 'meta/_journal.json'), JSON.stringify(journal))

    const file = join(tmp, 'upgrade.db')
    const v0 = openDatabase(file, old)
    v0.$client
      .prepare(
        "insert into goals (id, title, created_at, updated_at) values ('g', 'Old goal', 0, 0)"
      )
      .run()
    v0.$client
      .prepare(
        "insert into goal_materials (id, goal_id, kind, name, text_content, position, created_at) values ('m', 'g', 'text', 'Old note', 'hello', 0, 0)"
      )
      .run()
    v0.$client.close()

    const v1 = openDatabase(file, MIGRATIONS)
    expect(repo.getGoal(v1, 'g')!.materials[0]).toMatchObject({
      name: 'Old note',
      description: '',
      pageCount: null
    })
    v1.$client.close()
  })
})

describe('materials toolkit', () => {
  it('lists only this goal’s materials', () => {
    const { db, goal, secret } = setup()
    const items = createMaterialsToolkit(db, goal).list()
    expect(items.map((m) => m.name)).toEqual(['paper-2023.pdf', 'ms-2023.pdf', 'Teacher notes'])
    expect(items.some((m) => m.id === secret)).toBe(false)
    expect(items[0]).toMatchObject({ kind: 'file', pageCount: 3, pagesWithText: 3, hasText: true })
    expect(items[2]).toMatchObject({ kind: 'text', pagesWithText: 1 })
  })

  it('looks up names within the goal only', () => {
    const { db, goal, paper, secret } = setup()
    const kit = createMaterialsToolkit(db, goal)
    expect(kit.nameOf(paper)).toBe('paper-2023.pdf')
    expect(kit.nameOf(secret)).toBeNull()
  })

  it('ranks name/description matches above text matches', () => {
    const { db, goal, paper, scheme } = setup()
    const hits = createMaterialsToolkit(db, goal).search('past paper')
    // "past paper" is the description of `paper` and only appears in the text of `scheme`.
    expect(hits[0].id).toBe(paper)
    expect(hits[0].matchedIn).toContain('description')
    expect(hits.find((h) => h.id === scheme)!.matchedIn).toEqual(['text'])
  })

  it('keeps any name/description match above any text-only match, however many terms', () => {
    const db = fresh()
    const goal = repo.createGoal(db, { title: 'g', description: '' })
    const words = 'alpha beta gamma delta epsilon zeta eta'
    const textOnly = repo.addTextMaterial(db, goal, 'Notes', `${words} `.repeat(30))
    const named = repo.addTextMaterial(db, goal, 'Alpha sheet', 'unrelated')
    const hits = createMaterialsToolkit(db, goal).search(words)
    expect(hits.map((h) => h.id)).toEqual([named, textOnly])
  })

  it('reports the page and a snippet for text matches', () => {
    const { db, goal, paper } = setup()
    const [hit] = createMaterialsToolkit(db, goal).search('circular')
    expect(hit).toMatchObject({ id: paper, page: 3, matchedIn: ['text'] })
    expect(hit.snippet).toContain('circular motion')
  })

  it('finds non-ASCII terms case-insensitively with correct snippet offsets', () => {
    const db = fresh()
    const goal = repo.createGoal(db, { title: 'g', description: '' })
    const id = repo.addTextMaterial(db, goal, 'Notizen', 'İİİ Übungsaufgabe zur Mechanik')
    const [hit] = createMaterialsToolkit(db, goal).search('übungsaufgabe')
    expect(hit.id).toBe(id)
    expect(hit.snippet).toContain('Übungsaufgabe')
  })

  it('caps results and ignores other goals', () => {
    const { db, goal } = setup()
    const kit = createMaterialsToolkit(db, goal)
    expect(kit.search('question', 1)).toHaveLength(1)
    expect(kit.search('secrets')).toEqual([])
    expect(kit.search('   ')).toEqual([])
  })

  it('reads page ranges with page labels', () => {
    const { db, goal, paper } = setup()
    const kit = createMaterialsToolkit(db, goal)
    const out = kit.read(paper, { pages: '2-3' })
    expect(out).toContain('paper-2023.pdf (Past paper 2023) · pages 2-3 of 3')
    expect(out).toContain('--- Page 2 ---\nQuestion 2 energy conservation')
    expect(out).toContain('--- Page 3 ---')
    expect(out).not.toContain('Question 1')
    expect(kit.read(paper)).toContain('--- Page 1 ---')
    expect(kit.read(paper, { pages: '5' })).toMatch(/outside 1-3/)
    expect(kit.read(paper, { pages: 'two' })).toMatch(/Invalid page range/)
  })

  it('says when only some pages of a document were kept', () => {
    const { db, goal } = setup()
    const big = repo.addFileMaterial(db, goal, {
      name: 'book.pdf',
      filePath: 'k.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 1,
      pageCount: 400,
      text: ['p1', 'p2'].join(PAGE_BREAK)
    })
    const kit = createMaterialsToolkit(db, goal)
    expect(kit.read(big)).toMatch(/kept only for pages 1-2 of 400/)
    expect(kit.list().find((m) => m.id === big)).toMatchObject({ pageCount: 400, pagesWithText: 2 })
  })

  it('truncates long reads with a note', () => {
    const { db, goal } = setup()
    const long = repo.addTextMaterial(db, goal, 'Long', 'x'.repeat(5000))
    const out = createMaterialsToolkit(db, goal).read(long, { maxChars: 1000 })
    expect(out).toContain('[Truncated at 1000 characters.]')
    expect(out.length).toBeLessThan(1200)
  })

  it('says when a material has no text', () => {
    const { db, goal } = setup()
    const img = repo.addFileMaterial(db, goal, {
      name: 'diagram.png',
      filePath: 'c.png',
      mimeType: 'image/png',
      sizeBytes: 10,
      text: null
    })
    expect(createMaterialsToolkit(db, goal).read(img)).toMatch(/No text is available/)
  })

  it('refuses ids from another goal', () => {
    const { db, goal, secret } = setup()
    const out = createMaterialsToolkit(db, goal).read(secret)
    expect(out).toMatch(/No material with id/)
    expect(out).not.toContain('projectile secrets')
  })

  it('parses page specs', () => {
    expect(parsePages('3', 5)).toEqual([3])
    expect(parsePages('1, 3-4', 5)).toEqual([1, 3, 4])
    expect(parsePages('4-2', 5)).toMatch(/outside/)
  })
})

describe('materials agent tools', () => {
  const call = async (tools: AgentTool[], name: string, input: unknown): Promise<string> => {
    const prepared = tools.find((t) => t.name === name)!.prepare(input)
    if (!prepared.ok) throw new Error(prepared.error)
    return prepared.run()
  }

  it('exposes list, search and read with activity labels', async () => {
    const { db, goal, paper } = setup()
    const tools = materialsAgentTools(db, goal)
    expect(tools.map((t) => t.name)).toEqual([
      'list_materials',
      'search_materials',
      'read_material'
    ])
    const read = tools[2].prepare({ material_id: paper, pages: '1' })
    expect(read).toMatchObject({ ok: true, label: 'Reading "paper-2023.pdf", pages 1' })
    expect(await call(tools, 'read_material', { material_id: paper, pages: '1' })).toContain(
      'Question 1 projectile motion'
    )
    expect(await call(tools, 'search_materials', { query: 'mark scheme' })).toContain('ms-2023.pdf')
  })

  it('validates tool input', () => {
    const { db, goal } = setup()
    const [, search, read] = materialsAgentTools(db, goal)
    expect(read.prepare({ pages: '2' }).ok).toBe(false)
    expect(search.prepare({ query: 'x', limit: 999 }).ok).toBe(false)
  })
})

describe('attaching files', () => {
  it('extracts PDF text and page count, and copies the file', async () => {
    const db = fresh()
    const goal = repo.createGoal(db, { title: 'g', description: '' })
    const src = join(tmp, 'paper.pdf')
    writeFileSync(src, makeTestPdf(['Section A: kinematics', 'Section B: dynamics']))
    const dir = store()

    const { attached, skipped } = await attachFiles(db, goal, [src], dir)
    expect(skipped).toEqual([])
    expect(attached[0]).toMatchObject({ name: 'paper.pdf', pageCount: 2, hasText: true })
    expect(readdirSync(dir)).toHaveLength(1)
    expect(createMaterialsToolkit(db, goal).read(attached[0].id, { pages: '2' })).toContain(
      'Section B: dynamics'
    )
  })

  it('reads text files as-is', async () => {
    const db = fresh()
    const goal = repo.createGoal(db, { title: 'g', description: '' })
    const src = join(tmp, 'notes.md')
    writeFileSync(src, '# Kinematics\nsuvat equations')
    const { attached } = await attachFiles(db, goal, [src], store())
    expect(attached[0]).toMatchObject({ name: 'notes.md', pageCount: null, hasText: true })
    expect(createMaterialsToolkit(db, goal).read(attached[0].id)).toContain('suvat equations')
  })

  it('still attaches a PDF whose text cannot be extracted', async () => {
    const db = fresh()
    const goal = repo.createGoal(db, { title: 'g', description: '' })
    const src = join(tmp, 'broken.pdf')
    writeFileSync(src, 'not really a pdf')
    const { attached } = await attachFiles(db, goal, [src], store())
    expect(attached[0]).toMatchObject({ name: 'broken.pdf', pageCount: null, hasText: false })
    expect(repo.getGoal(db, goal)!.materials).toHaveLength(1)
  })

  it('skips oversized and missing files, reports why, and attaches the rest', async () => {
    const db = fresh()
    const goal = repo.createGoal(db, { title: 'g', description: '' })
    const big = join(tmp, 'huge.pdf')
    writeFileSync(big, '')
    truncateSync(big, MAX_FILE_BYTES + 1) // sparse: no real disk use
    const ok = join(tmp, 'ok.txt')
    writeFileSync(ok, 'fine')
    const dir = store()

    const { attached, skipped } = await attachFiles(db, goal, [big, join(tmp, 'nope.txt'), ok], dir)
    expect(attached.map((a) => a.name)).toEqual(['ok.txt'])
    expect(skipped).toEqual([
      { name: 'huge.pdf', reason: 'larger than 50 MB' },
      { name: 'nope.txt', reason: "couldn't be read" }
    ])
    expect(readdirSync(dir)).toHaveLength(1)
  })

  it('removes the copied file when saving to the database fails', async () => {
    const db = fresh()
    const src = join(tmp, 'orphan.txt')
    writeFileSync(src, 'text')
    const dir = store()
    // No such goal: the insert fails on the foreign key after the copy.
    const { attached, skipped } = await attachFiles(db, 'missing-goal', [src], dir)
    expect(attached).toEqual([])
    expect(skipped).toEqual([{ name: 'orphan.txt', reason: "couldn't be saved" }])
    expect(readdirSync(dir)).toEqual([])
  })

  it('keeps whole pages when a document has too much text', async () => {
    const db = fresh()
    const goal = repo.createGoal(db, { title: 'g', description: '' })
    const page = 'p'.repeat(MAX_MATERIAL_TEXT_CHARS / 2 - 10)
    const extractPdf = async (): Promise<{ text: string; pageCount: number }> => ({
      text: [page, page, page].join(PAGE_BREAK),
      pageCount: 3
    })
    const src = join(tmp, 'long.pdf')
    writeFileSync(src, 'x')
    const { attached } = await attachFiles(db, goal, [src], store(), { extractPdf })
    const item = createMaterialsToolkit(db, goal)
      .list()
      .find((m) => m.id === attached[0].id)!
    expect(item).toMatchObject({ pageCount: 3, pagesWithText: 2 })
  })
})

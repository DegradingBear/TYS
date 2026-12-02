import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { afterAll, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../db/client'
import * as repo from '../db/repo'
import { executeMaterialsTool, materialsApiTools } from './apiTools'
import { attachFiles } from './attach'
import { createMaterialsMcpServer, MATERIALS_MCP_TOOL_NAMES } from './mcp'
import { makeTestPdf } from './testPdf'
import { createMaterialsToolkit, parsePages } from './toolkit'

const MIGRATIONS = resolve(__dirname, '../../../drizzle')
const tmp = mkdtempSync(join(tmpdir(), 'tyss-materials-'))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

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
    ].join('\f'),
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

describe('materials in the database', () => {
  it('stores and updates descriptions and page counts', () => {
    const { db, goal, paper, note } = setup()
    const view = repo.getGoal(db, goal)!.materials
    expect(view.find((m) => m.id === paper)).toMatchObject({
      description: 'Past paper 2023',
      pageCount: 3,
      hasText: true
    })
    repo.updateMaterial(db, note, { name: '  Notes v2 ', description: ' Revision notes ' })
    expect(repo.getGoal(db, goal)!.materials.find((m) => m.id === note)).toMatchObject({
      name: 'Notes v2',
      description: 'Revision notes',
      pageCount: null
    })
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
    const g = v0.$client
      .prepare(
        "insert into goals (id, title, created_at, updated_at) values ('g', 'Old goal', 0, 0) returning id"
      )
      .get() as { id: string }
    v0.$client
      .prepare(
        "insert into goal_materials (id, goal_id, kind, name, text_content, position, created_at) values ('m', ?, 'text', 'Old note', 'hello', 0, 0)"
      )
      .run(g.id)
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
    expect(items[0]).toMatchObject({ kind: 'file', pageCount: 3, hasText: true })
  })

  it('ranks name/description matches above text matches', () => {
    const { db, goal, paper, scheme } = setup()
    const hits = createMaterialsToolkit(db, goal).search('past paper')
    // "past paper" is the description of `paper` and only appears in the text of `scheme`.
    expect(hits[0].id).toBe(paper)
    expect(hits[0].matchedIn).toContain('description')
    expect(hits.map((h) => h.id)).toContain(scheme)
    expect(hits.find((h) => h.id === scheme)!.matchedIn).toEqual(['text'])
  })

  it('reports the page and a snippet for text matches', () => {
    const { db, goal, paper } = setup()
    const [hit] = createMaterialsToolkit(db, goal).search('circular')
    expect(hit).toMatchObject({ id: paper, page: 3, matchedIn: ['text'] })
    expect(hit.snippet).toContain('circular motion')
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

describe('tool adapters', () => {
  it('exposes the same three tools to the Claude API', async () => {
    const { db, goal, paper } = setup()
    const tools = materialsApiTools(db, goal)
    expect(tools.map((t) => t.name)).toEqual([
      'list_materials',
      'search_materials',
      'read_material'
    ])
    const read = tools.find((t) => t.name === 'read_material')!
    expect((read as unknown as { input_schema: unknown }).input_schema).toMatchObject({
      type: 'object',
      required: ['material_id']
    })
    const out = await read.run({ material_id: paper, pages: '1' })
    expect(out).toContain('Question 1 projectile motion')
  })

  it('validates input in the manual-loop executor', () => {
    const { db, goal, paper } = setup()
    expect(
      executeMaterialsTool(db, goal, 'read_material', { material_id: paper, pages: '2' })
    ).toMatchObject({
      isError: false
    })
    expect(executeMaterialsTool(db, goal, 'read_material', { pages: '2' }).isError).toBe(true)
    expect(
      executeMaterialsTool(db, goal, 'search_materials', { query: 'x', limit: 999 }).isError
    ).toBe(true)
    expect(executeMaterialsTool(db, goal, 'delete_everything', {}).isError).toBe(true)
  })

  it('builds an in-process MCP server for Claude Code', async () => {
    const { db, goal } = setup()
    const server = await createMaterialsMcpServer(db, goal)
    expect(server).toMatchObject({ type: 'sdk', name: 'materials' })
    expect(server.instance).toBeDefined()
    expect(MATERIALS_MCP_TOOL_NAMES).toEqual([
      'mcp__materials__list_materials',
      'mcp__materials__search_materials',
      'mcp__materials__read_material'
    ])
  })
})

describe('attaching files', () => {
  it('extracts PDF text and page count, and copies the file', async () => {
    const db = fresh()
    const goal = repo.createGoal(db, { title: 'g', description: '' })
    const src = join(tmp, 'paper.pdf')
    writeFileSync(src, makeTestPdf(['Section A: kinematics', 'Section B: dynamics']))
    const dir = mkdtempSync(join(tmp, 'store-'))

    const [file] = await attachFiles(db, goal, [src], dir)
    expect(file).toMatchObject({ name: 'paper.pdf', pageCount: 2, hasText: true })
    const kit = createMaterialsToolkit(db, goal)
    expect(kit.read(file.id, { pages: '2' })).toContain('Section B: dynamics')
  })

  it('still attaches a PDF whose text cannot be extracted', async () => {
    const db = fresh()
    const goal = repo.createGoal(db, { title: 'g', description: '' })
    const src = join(tmp, 'broken.pdf')
    writeFileSync(src, 'not really a pdf')
    const [file] = await attachFiles(db, goal, [src], mkdtempSync(join(tmp, 'store-')))
    expect(file).toMatchObject({ name: 'broken.pdf', pageCount: null, hasText: false })
    expect(repo.getGoal(db, goal)!.materials).toHaveLength(1)
  })
})

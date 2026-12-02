import { and, asc, eq, or, sql, type SQL } from 'drizzle-orm'
import type { Conn } from '../db/conn'
import { hasTextSql } from '../db/materialsRepo'
import { goalMaterials } from '../db/schema'
import { PAGE_BREAK } from './pdf'

export interface ListedMaterial {
  id: string
  name: string
  kind: 'text' | 'file'
  description: string
  mimeType: string | null
  /** Pages in the original document (PDFs). */
  pageCount: number | null
  /** Pages whose text was stored (fewer than pageCount if a huge document was cut). */
  pagesWithText: number
  sizeBytes: number | null
  /** Whether read_material can return text for it. */
  hasText: boolean
}

export interface SearchHit {
  id: string
  name: string
  description: string
  /** Where the query matched, strongest first. */
  matchedIn: ('name' | 'description' | 'text')[]
  /** Page of the first text match (1-based), for paged materials. */
  page: number | null
  snippet: string
}

export interface ReadOptions {
  /** "3", "2-4" or "1,3-5" (1-based). Omit for the whole material. */
  pages?: string
  /** Maximum characters of text to return. */
  maxChars?: number
}

export interface MaterialsToolkit {
  goalId: string
  list(): ListedMaterial[]
  search(query: string, limit?: number): SearchHit[]
  read(materialId: string, options?: ReadOptions): string
  /** The material's name, or null if it isn't in this goal. Doesn't load its text. */
  nameOf(materialId: string): string | null
}

export const DEFAULT_READ_CHARS = 20_000
export const MAX_READ_CHARS = 50_000
export const DEFAULT_SEARCH_LIMIT = 10
export const MAX_SEARCH_LIMIT = 25
const SNIPPET_RADIUS = 120
/** Text occurrences counted per term (enough to rank; avoids scanning huge texts fully). */
const MAX_COUNTED = 20

/** SQL: number of pages in the stored text (PAGE_BREAK count + 1), 0 without text. */
const textPagesSql = sql<number>`case when ${goalMaterials.textContent} is null then 0
  else length(${goalMaterials.textContent}) - length(replace(${goalMaterials.textContent}, char(12), '')) + 1 end`

/**
 * Read-only access to ONE goal's materials. Every query is filtered by `goalId`, so a
 * model given this toolkit can never see another goal's materials, even with a guessed id.
 * Full text is only loaded for `read` and for search candidates.
 */
export function createMaterialsToolkit(db: Conn, goalId: string): MaterialsToolkit {
  const inGoal = eq(goalMaterials.goalId, goalId)

  return {
    goalId,

    list() {
      return db
        .select({
          id: goalMaterials.id,
          name: goalMaterials.name,
          kind: goalMaterials.kind,
          description: goalMaterials.description,
          mimeType: goalMaterials.mimeType,
          pageCount: goalMaterials.pageCount,
          pagesWithText: textPagesSql,
          sizeBytes: goalMaterials.sizeBytes,
          hasText: hasTextSql
        })
        .from(goalMaterials)
        .where(inGoal)
        .orderBy(asc(goalMaterials.position))
        .all()
        .map((m) => ({ ...m, hasText: !!m.hasText }))
    },

    nameOf(materialId) {
      return (
        db
          .select({ name: goalMaterials.name })
          .from(goalMaterials)
          .where(and(inGoal, eq(goalMaterials.id, materialId)))
          .get()?.name ?? null
      )
    },

    search(query, limit = DEFAULT_SEARCH_LIMIT) {
      const terms = [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))]
      if (!terms.length) return []
      const cap = Math.max(1, Math.min(limit, MAX_SEARCH_LIMIT))

      const candidates = db
        .select({
          id: goalMaterials.id,
          name: goalMaterials.name,
          description: goalMaterials.description,
          pageCount: goalMaterials.pageCount,
          text: goalMaterials.textContent
        })
        .from(goalMaterials)
        .where(and(inGoal, prefilter(terms)))
        .orderBy(asc(goalMaterials.position))
        .all()

      const scored = candidates.flatMap((m) => {
        const name = m.name.toLowerCase()
        const desc = m.description.toLowerCase()
        const text = m.text ?? ''
        const inName = terms.filter((t) => name.includes(t)).length
        const inDesc = terms.filter((t) => desc.includes(t)).length

        let textScore = 0
        let firstAt = -1
        for (const t of terms) {
          const found = findAll(text, t, MAX_COUNTED)
          textScore += found.count
          if (found.first >= 0 && (firstAt < 0 || found.first < firstAt)) firstAt = found.first
        }
        if (!inName && !inDesc && !textScore) return []

        const matchedIn: SearchHit['matchedIn'] = []
        if (inName) matchedIn.push('name')
        if (inDesc) matchedIn.push('description')
        if (textScore) matchedIn.push('text')
        const snippet =
          firstAt >= 0 ? excerpt(text, firstAt) : m.description || (text ? excerpt(text, 0) : '')
        const page = firstAt >= 0 && m.pageCount ? pageAt(text, firstAt) : null
        return [
          {
            // Tiered: any name/description match ranks above any text-only match.
            metaScore: inName + inDesc,
            textScore,
            hit: { id: m.id, name: m.name, description: m.description, matchedIn, page, snippet }
          }
        ]
      })

      return scored
        .sort((a, b) => b.metaScore - a.metaScore || b.textScore - a.textScore)
        .slice(0, cap)
        .map((s) => s.hit)
    },

    read(materialId, options = {}) {
      const m = db
        .select()
        .from(goalMaterials)
        .where(and(inGoal, eq(goalMaterials.id, materialId)))
        .get()
      if (!m) {
        return `No material with id "${materialId}" in this goal. Use list_materials to see the available ids.`
      }

      const header = `${m.name}${m.description ? ` (${m.description})` : ''}`
      if (!m.textContent) {
        return `${header}\n\nNo text is available for this material (${m.mimeType ?? m.kind}). Its text could not be extracted.`
      }

      const maxChars = Math.max(
        1000,
        Math.min(options.maxChars ?? DEFAULT_READ_CHARS, MAX_READ_CHARS)
      )
      const pages = m.textContent.split(PAGE_BREAK)
      const paged = m.pageCount !== null && pages.length > 1
      // A very large document is stored only up to a whole page; say so.
      const cutNote =
        m.pageCount && pages.length < m.pageCount
          ? ` (text was kept only for pages 1-${pages.length} of ${m.pageCount}; the document is too large to store whole)`
          : ''

      let body: string
      let range = ''
      if (paged) {
        let selected: number[]
        if (options.pages?.trim()) {
          const parsed = parsePages(options.pages, pages.length)
          if (typeof parsed === 'string') return `${header}${cutNote}\n\n${parsed}`
          selected = parsed
          range = ` · pages ${options.pages.trim()} of ${pages.length}`
        } else {
          selected = pages.map((_, i) => i + 1)
          range = ` · ${pages.length} pages`
        }
        body = selected.map((p) => `--- Page ${p} ---\n${pages[p - 1]}`).join('\n\n')
      } else {
        body = m.textContent
        if (options.pages?.trim()) range = ' · (not paged; showing all text)'
      }

      let note = ''
      if (body.length > maxChars) {
        body = body.slice(0, maxChars)
        note = paged
          ? `\n\n[Truncated at ${maxChars} characters. Request a smaller page range to read the rest.]`
          : `\n\n[Truncated at ${maxChars} characters.]`
      }
      return `${header}${range}${cutNote}\n\n${body}${note}`
    }
  }
}

/**
 * SQL pre-filter: rows where some term appears in the name, description or text. SQLite's
 * lower() only folds ASCII, so for non-ASCII terms nothing is filtered in SQL (every row
 * is a candidate) and matching happens in JS, to never miss a match.
 */
function prefilter(terms: string[]): SQL | undefined {
  // eslint-disable-next-line no-control-regex
  if (terms.some((t) => /[^\x00-\x7f]/.test(t))) return undefined
  const conditions = terms.flatMap((t) => [
    sql`instr(lower(${goalMaterials.name}), ${t}) > 0`,
    sql`instr(lower(${goalMaterials.description}), ${t}) > 0`,
    sql`instr(lower(${goalMaterials.textContent}), ${t}) > 0`
  ])
  return or(...conditions)
}

/**
 * Case-insensitive occurrences of `term` in `text`, matched on the original text so the
 * offsets are valid even where lowercasing changes a string's length (e.g. "İ").
 */
function findAll(text: string, term: string, limit: number): { first: number; count: number } {
  const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')
  let first = -1
  let count = 0
  for (let m = re.exec(text); m && count < limit; m = re.exec(text)) {
    if (first < 0) first = m.index
    count++
  }
  return { first, count }
}

function excerpt(text: string, at: number): string {
  const start = Math.max(0, at - SNIPPET_RADIUS)
  const end = Math.min(text.length, at + SNIPPET_RADIUS)
  const body = text.slice(start, end).replace(/\s+/g, ' ').trim()
  return `${start > 0 ? '…' : ''}${body}${end < text.length ? '…' : ''}`
}

function pageAt(text: string, index: number): number {
  let page = 1
  for (let i = text.indexOf(PAGE_BREAK); i >= 0 && i < index; i = text.indexOf(PAGE_BREAK, i + 1)) {
    page++
  }
  return page
}

/** Parses "3", "2-4", "1,3-5" into sorted 1-based page numbers, or returns an error message. */
export function parsePages(spec: string, pageCount: number): number[] | string {
  const pages = new Set<number>()
  for (const part of spec
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)) {
    const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part)
    if (!m) return `Invalid page range "${spec}". Use forms like "3", "2-4" or "1,3-5".`
    const from = Number(m[1])
    const to = m[2] ? Number(m[2]) : from
    if (from < 1 || to < from || to > pageCount) {
      return `Page range "${part}" is outside 1-${pageCount}.`
    }
    for (let p = from; p <= to; p++) pages.add(p)
  }
  if (!pages.size) return `Invalid page range "${spec}".`
  return [...pages].sort((a, b) => a - b)
}

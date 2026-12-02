import { and, asc, eq } from 'drizzle-orm'
import type { Db } from '../db/client'
import { goalMaterials, type GoalMaterial } from '../db/schema'
import { PAGE_BREAK } from './pdf'

export interface ListedMaterial {
  id: string
  name: string
  kind: 'text' | 'file'
  description: string
  mimeType: string | null
  pageCount: number | null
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
}

export const DEFAULT_READ_CHARS = 20_000
export const MAX_READ_CHARS = 50_000
export const DEFAULT_SEARCH_LIMIT = 10
export const MAX_SEARCH_LIMIT = 25
const SNIPPET_RADIUS = 120

/**
 * Read-only access to ONE goal's materials. Every query is filtered by `goalId`, so a
 * model given this toolkit can never see another goal's materials, even with a guessed id.
 */
export function createMaterialsToolkit(db: Db, goalId: string): MaterialsToolkit {
  const all = (): GoalMaterial[] =>
    db
      .select()
      .from(goalMaterials)
      .where(eq(goalMaterials.goalId, goalId))
      .orderBy(asc(goalMaterials.position))
      .all()

  return {
    goalId,

    list() {
      return all().map((m) => ({
        id: m.id,
        name: m.name,
        kind: m.kind,
        description: m.description,
        mimeType: m.mimeType,
        pageCount: m.pageCount,
        sizeBytes: m.sizeBytes,
        hasText: hasText(m)
      }))
    },

    search(query, limit = DEFAULT_SEARCH_LIMIT) {
      const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
      if (!terms.length) return []
      const cap = Math.max(1, Math.min(limit, MAX_SEARCH_LIMIT))

      const scored = all().flatMap((m) => {
        const name = m.name.toLowerCase()
        const desc = m.description.toLowerCase()
        const text = m.textContent?.toLowerCase() ?? ''
        const matchedIn: SearchHit['matchedIn'] = []
        let score = 0
        for (const t of terms) {
          if (name.includes(t)) score += 100
          if (desc.includes(t)) score += 100
        }
        if (terms.some((t) => name.includes(t))) matchedIn.push('name')
        if (terms.some((t) => desc.includes(t))) matchedIn.push('description')

        // Text matches count, but always rank below a name/description match.
        let firstAt = -1
        for (const t of terms) {
          let at = text.indexOf(t)
          if (at >= 0 && (firstAt < 0 || at < firstAt)) firstAt = at
          let n = 0
          while (at >= 0 && n < 20) {
            n++
            at = text.indexOf(t, at + t.length)
          }
          score += n
        }
        if (firstAt >= 0) matchedIn.push('text')
        if (!score) return []

        const source = m.textContent ?? ''
        const snippet =
          firstAt >= 0
            ? excerpt(source, firstAt)
            : m.description || (source ? excerpt(source, 0) : '')
        const page = firstAt >= 0 && m.pageCount ? pageAt(source, firstAt) : null
        return [
          {
            score,
            hit: { id: m.id, name: m.name, description: m.description, matchedIn, page, snippet }
          }
        ]
      })

      return scored
        .sort((a, b) => b.score - a.score)
        .slice(0, cap)
        .map((s) => s.hit)
    },

    read(materialId, options = {}) {
      const m = db
        .select()
        .from(goalMaterials)
        .where(and(eq(goalMaterials.id, materialId), eq(goalMaterials.goalId, goalId)))
        .get()
      if (!m)
        return `No material with id "${materialId}" in this goal. Use list_materials to see the available ids.`

      const header = `${m.name}${m.description ? ` (${m.description})` : ''}`
      if (!hasText(m)) {
        return `${header}\n\nNo text is available for this material (${m.mimeType ?? m.kind}). Its text could not be extracted.`
      }

      const maxChars = Math.max(
        1000,
        Math.min(options.maxChars ?? DEFAULT_READ_CHARS, MAX_READ_CHARS)
      )
      const pages = m.textContent!.split(PAGE_BREAK)
      const paged = m.pageCount !== null && pages.length > 1

      let body: string
      let range = ''
      if (paged) {
        let selected: number[]
        if (options.pages?.trim()) {
          const parsed = parsePages(options.pages, pages.length)
          if (typeof parsed === 'string') return `${header}\n\n${parsed}`
          selected = parsed
          range = ` · pages ${options.pages.trim()} of ${pages.length}`
        } else {
          selected = pages.map((_, i) => i + 1)
          range = ` · ${pages.length} pages`
        }
        body = selected.map((p) => `--- Page ${p} ---\n${pages[p - 1]}`).join('\n\n')
      } else {
        body = m.textContent!
        if (options.pages?.trim()) range = ' · (not paged; showing all text)'
      }

      let note = ''
      if (body.length > maxChars) {
        body = body.slice(0, maxChars)
        note = paged
          ? `\n\n[Truncated at ${maxChars} characters. Request a smaller page range to read the rest.]`
          : `\n\n[Truncated at ${maxChars} characters.]`
      }
      return `${header}${range}\n\n${body}${note}`
    }
  }
}

function hasText(m: GoalMaterial): boolean {
  return m.textContent !== null && m.textContent.trim() !== ''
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

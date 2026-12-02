/**
 * Full-text search over goals, lessons, tutor chats, planning chats and materials.
 *
 * The index (search_docs + the FTS5 table search_fts) is created by the custom migration
 * drizzle/0004_search_index.sql and kept in sync by triggers, so nothing here writes to it.
 * Raw SQL is used because Drizzle can't describe FTS5 tables.
 */
import {
  SEARCH_GROUPS,
  SNIPPET_MARK_END,
  SNIPPET_MARK_START,
  type SearchGroup,
  type SearchKind,
  type SearchResult
} from '../../shared/search'
import type { Db } from './client'

const DEFAULT_PER_KIND = 6
const SNIPPET_TOKENS = 14
/** bm25 column weights (title, body): a hit in a title counts for much more. */
const TITLE_WEIGHT = 8
const BODY_WEIGHT = 1

/**
 * Turns what the user typed into an FTS5 query: every word must match, as a prefix
 * ("lagr theo" finds "Lagrange's theorem"). Punctuation and FTS syntax are dropped, so
 * nothing the user types can break the query. Returns null when there's nothing to search.
 */
export function toFtsQuery(input: string): string | null {
  const words = input.toLowerCase().match(/[\p{L}\p{N}]+/gu)
  if (!words?.length) return null
  return words
    .slice(0, 12)
    .map((w) => `"${w}"*`)
    .join(' ')
}

interface Hit {
  rowid: number
  kind: SearchKind
  refId: string
  goalId: string
  lessonId: string | null
}

/** Up to `perKind` best matches of each kind, grouped in display order (SEARCH_GROUPS). */
export function search(db: Db, input: string, perKind = DEFAULT_PER_KIND): SearchGroup[] {
  const query = toFtsQuery(input)
  if (!query) return []
  // Rank first, then build snippets only for the hits that made the cut: FTS5 auxiliary
  // functions like snippet() can't run inside a windowed subquery, and they're the slow part.
  const hits = db.$client
    .prepare(
      `SELECT rowid, kind, refId, goalId, lessonId FROM (
         SELECT search_fts.rowid AS rowid, d.kind AS kind, d.ref_id AS refId,
                d.goal_id AS goalId, d.lesson_id AS lessonId,
                row_number() OVER (
                  PARTITION BY d.kind ORDER BY bm25(search_fts, ${TITLE_WEIGHT}, ${BODY_WEIGHT})
                ) AS n
         FROM search_fts JOIN search_docs d ON d.id = search_fts.rowid
         WHERE search_fts MATCH @query
       ) WHERE n <= @perKind ORDER BY kind, n`
    )
    .all({ query, perKind }) as Hit[]
  if (!hits.length) return []

  const texts = new Map(
    (
      db.$client
        .prepare(
          `SELECT rowid, title, snippet(search_fts, -1, ?, ?, '…', ${SNIPPET_TOKENS}) AS snippet
           FROM search_fts WHERE search_fts MATCH ? AND rowid IN (${hits.map(() => '?').join(',')})`
        )
        .all(SNIPPET_MARK_START, SNIPPET_MARK_END, query, ...hits.map((h) => h.rowid)) as {
        rowid: number
        title: string
        snippet: string
      }[]
    ).map((t) => [t.rowid, t])
  )
  const rows = hits.map((h) => ({
    ...h,
    title: texts.get(h.rowid)?.title ?? '',
    snippet: texts.get(h.rowid)?.snippet ?? ''
  }))

  const goalTitles = titlesById(
    db,
    'goals',
    rows.map((r) => r.goalId)
  )
  const lessonTitles = titlesById(
    db,
    'lessons',
    rows.flatMap((r) => (r.lessonId ? [r.lessonId] : []))
  )

  const results = rows.map((r): SearchResult => {
    const goalTitle = goalTitles.get(r.goalId) ?? ''
    const lessonTitle = r.lessonId ? (lessonTitles.get(r.lessonId) ?? '') : ''
    const base = { kind: r.kind, id: r.refId, goalId: r.goalId, lessonId: r.lessonId }
    switch (r.kind) {
      case 'goal':
        return { ...base, title: r.title, context: '', snippet: r.snippet }
      case 'lesson':
      case 'material':
        return { ...base, title: r.title, context: goalTitle, snippet: r.snippet }
      case 'chat':
        return { ...base, title: lessonTitle, context: goalTitle, snippet: r.snippet }
      case 'plan':
        return { ...base, title: goalTitle, context: 'Lesson-plan chat', snippet: r.snippet }
    }
  })

  return SEARCH_GROUPS.flatMap(({ kind }) => {
    const group = results.filter((r) => r.kind === kind)
    return group.length ? [{ kind, results: group }] : []
  })
}

function titlesById(db: Db, table: 'goals' | 'lessons', ids: string[]): Map<string, string> {
  const unique = [...new Set(ids)]
  if (!unique.length) return new Map()
  const rows = db.$client
    .prepare(`SELECT id, title FROM ${table} WHERE id IN (${unique.map(() => '?').join(',')})`)
    .all(...unique) as { id: string; title: string }[]
  return new Map(rows.map((r) => [r.id, r.title]))
}

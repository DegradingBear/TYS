// Search results shared by the main process and the renderer.

export type SearchKind = 'goal' | 'lesson' | 'chat' | 'plan' | 'material'

export interface SearchResult {
  kind: SearchKind
  /** Id of the matched row (goal, lesson, chat message, plan message or material). */
  id: string
  goalId: string
  lessonId: string | null
  /** What to show as the result's heading (goal title, lesson title, material name…). */
  title: string
  /** Where it lives, e.g. the goal's title. Empty for goals themselves. */
  context: string
  /** Matching text with hits wrapped in SNIPPET_MARK_START / SNIPPET_MARK_END. */
  snippet: string
}

export interface SearchGroup {
  kind: SearchKind
  results: SearchResult[]
}

/** Markers around matched terms in `snippet`; the renderer turns them into <mark>. */
export const SNIPPET_MARK_START = '\u0002'
export const SNIPPET_MARK_END = '\u0003'

/** Display order and labels of the result groups. */
export const SEARCH_GROUPS: { kind: SearchKind; label: string }[] = [
  { kind: 'goal', label: 'Goals' },
  { kind: 'lesson', label: 'Lessons' },
  { kind: 'material', label: 'Materials' },
  { kind: 'chat', label: 'Tutor chats' },
  { kind: 'plan', label: 'Lesson-plan chats' }
]

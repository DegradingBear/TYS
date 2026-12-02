import { SNIPPET_MARK_END, SNIPPET_MARK_START } from '../../../shared/search'

export interface SnippetPart {
  text: string
  hit: boolean
}

/**
 * Splits a search snippet into plain and matched parts (rendered as text and <mark>, never
 * as HTML). Whitespace runs, including newlines from markdown, collapse to single spaces.
 */
export function snippetParts(snippet: string): SnippetPart[] {
  const parts: SnippetPart[] = []
  for (const [i, chunk] of snippet.split(SNIPPET_MARK_START).entries()) {
    const [hit, rest] = i === 0 ? [null, chunk] : splitOnce(chunk, SNIPPET_MARK_END)
    if (hit) parts.push({ text: tidy(hit), hit: true })
    if (rest) parts.push({ text: tidy(rest), hit: false })
  }
  return parts.filter((p) => p.text)
}

function splitOnce(s: string, sep: string): [string, string] {
  const at = s.indexOf(sep)
  return at < 0 ? [s, ''] : [s.slice(0, at), s.slice(at + sep.length)]
}

const tidy = (s: string): string => s.replace(/\s+/g, ' ')

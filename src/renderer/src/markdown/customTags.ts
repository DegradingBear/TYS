/**
 * Registry of custom HTML tags the tutor model is allowed to emit inside markdown.
 *
 * This list is the single source of truth: it drives
 *   - the sanitizer allowlist (sanitizeSchema.ts)
 *   - block-tag normalization in preprocessing (preprocess.ts)
 *   - which React component renders each tag (components.tsx)
 *
 * To add a tag: add a spec here, then add its component in components.tsx.
 * Tag names must be lowercase (the HTML parser lowercases them) and must not
 * collide with real HTML elements.
 */
export interface CustomTagSpec {
  name: string
  /**
   * `block` tags wrap paragraphs, lists, math, etc. Preprocessing puts their open/close
   * tags on their own lines so the markdown *inside* them is still parsed.
   * `inline` tags sit inside a paragraph, e.g. `<term def="...">word</term>`.
   */
  display: 'block' | 'inline'
  /** Attribute names (as written in HTML) that survive sanitization. */
  attributes: readonly string[]
}

export const CUSTOM_TAGS = [
  // <callout type="info|tip|warning|success|error" title="Key idea">…</callout>
  { name: 'callout', display: 'block', attributes: ['type', 'title'] },
  // <hint title="Hint 1">…</hint> — collapsed until the student opens it
  { name: 'hint', display: 'block', attributes: ['title'] },
  // <answer title="Solution">…</answer> — hidden worked solution
  { name: 'answer', display: 'block', attributes: ['title'] },
  // <term def="A number with exactly two factors">prime</term> — inline glossary term
  { name: 'term', display: 'inline', attributes: ['def'] }
] as const satisfies readonly CustomTagSpec[]

export type CustomTagName = (typeof CUSTOM_TAGS)[number]['name']

export const CUSTOM_TAG_NAMES: readonly string[] = CUSTOM_TAGS.map((t) => t.name)
export const BLOCK_TAG_NAMES: readonly string[] = CUSTOM_TAGS.filter(
  (t) => t.display === 'block'
).map((t) => t.name)

import { BLOCK_TAG_NAMES, CUSTOM_TAG_NAMES } from './customTags'

/**
 * Rewrites model output into a form remark/rehype parse the way the model meant it.
 * Fenced code blocks and inline code spans are never touched.
 *
 * 1. LaTeX delimiters: `\( … \)` → `$…$`, and `\[ … \]` → a `$$` block (or inline
 *    display-style math when it sits mid-sentence). remark-math only knows `$` delimiters,
 *    but models often emit the bracket forms.
 * 2. Self-closing custom tags (`<hint/>`) → `<hint></hint>`. HTML ignores `/>` on
 *    non-void elements, so the tag would otherwise swallow everything after it.
 * 3. Block custom tags get blank lines around their open/close tags. CommonMark treats a
 *    run of lines starting with an HTML tag as raw HTML with no markdown parsing until
 *    the next blank line, so `<callout>**bold** $x$</callout>` would render literally.
 *    With the tags on their own lines, the contents parse as markdown and rehype-raw
 *    stitches the open and close tags back together around them.
 */
export function preprocessMarkdown(src: string): string {
  return splitFencedCode(src)
    .map((seg) => (seg.code ? seg.text : transformOutsideInlineCode(seg.text)))
    .join('')
}

interface Segment {
  code: boolean
  text: string
}

/** Splits text into fenced-code and prose segments. An unclosed fence runs to the end (as in CommonMark). */
export function splitFencedCode(src: string): Segment[] {
  const lines = src.split('\n')
  const segments: Segment[] = []
  let buf: string[] = []
  let fence: { char: string; len: number } | null = null

  const flush = (code: boolean): void => {
    // each entry already carries its own trailing newline
    if (buf.length) segments.push({ code, text: buf.join('') })
    buf = []
  }

  lines.forEach((line, i) => {
    const withNl = i < lines.length - 1 ? line + '\n' : line
    if (!fence) {
      const open = /^[ \t]*(`{3,}|~{3,})/.exec(line)
      if (open) {
        flush(false)
        fence = { char: open[1][0], len: open[1].length }
      }
      buf.push(withNl)
    } else {
      buf.push(withNl)
      const close = /^[ \t]*(`{3,}|~{3,})[ \t]*$/.exec(line)
      if (close && close[1][0] === fence.char && close[1].length >= fence.len) {
        fence = null
        flush(true)
      }
    }
  })
  flush(fence !== null)
  return segments
}

const INLINE_CODE_RE = /(`+)[\s\S]*?[^`]\1(?!`)|(`+)\2(?!`)/g

function transformOutsideInlineCode(text: string): string {
  let out = ''
  let last = 0
  for (const m of text.matchAll(INLINE_CODE_RE)) {
    out += transformProse(text.slice(last, m.index))
    out += m[0]
    last = m.index + m[0].length
  }
  return out + transformProse(text.slice(last))
}

const names = CUSTOM_TAG_NAMES.join('|')
const blockNames = BLOCK_TAG_NAMES.join('|')
const SELF_CLOSING_RE = new RegExp(`<(${names})((?:\\s[^<>]*?)?)\\s*/>`, 'gi')
const BLOCK_OPEN_RE = blockNames ? new RegExp(`<(${blockNames})(\\s[^<>]*)?>`, 'gi') : null
const BLOCK_CLOSE_RE = blockNames ? new RegExp(`</(${blockNames})\\s*>`, 'gi') : null
const DISPLAY_MATH_RE = /(?<!\\)\\\[([\s\S]+?)(?<!\\)\\\]/g
const INLINE_MATH_RE = /(?<!\\)\\\(([\s\S]+?)(?<!\\)\\\)/g

function transformProse(text: string): string {
  if (!text) return text
  let t = text

  t = t.replace(DISPLAY_MATH_RE, (match, body: string, offset: number, whole: string) => {
    const { indent, prefixOnly } = lineContext(whole, offset)
    const after = whole.slice(offset + match.length)
    const endsLine = /^[ \t]*(\n|$)/.test(after)
    if (prefixOnly && endsLine) {
      const lines = body
        .trim()
        .split('\n')
        .map((l) => indent + l.trim())
      return `\n\n${indent}$$\n${lines.join('\n')}\n${indent}$$\n`
    }
    return `$\\displaystyle ${body.trim()}$`
  })

  t = t.replace(INLINE_MATH_RE, (_m, body: string) => `$${body.trim()}$`)

  t = t.replace(SELF_CLOSING_RE, (_m, name: string, attrs: string) => `<${name}${attrs}></${name}>`)

  if (BLOCK_OPEN_RE && BLOCK_CLOSE_RE) {
    t = t.replace(BLOCK_OPEN_RE, (tag: string, _n, _a, offset: number, whole: string) => {
      const { indent } = lineContext(whole, offset)
      return `\n\n${indent}${tag}\n\n${indent}`
    })
    t = t.replace(BLOCK_CLOSE_RE, (tag: string, _n, offset: number, whole: string) => {
      const { indent } = lineContext(whole, offset)
      return `\n\n${indent}${tag}\n\n${indent}`
    })
  }

  return t
}

/**
 * Looks at the line containing `offset` and returns the indentation that content
 * continuing that line should use (list markers count as indentation so the content
 * stays inside the list item), and whether only indentation/list marker precedes `offset`.
 */
function lineContext(whole: string, offset: number): { indent: string; prefixOnly: boolean } {
  const lineStart = whole.lastIndexOf('\n', offset - 1) + 1
  const before = whole.slice(lineStart, offset)
  const m = /^([ \t]*)((?:[-*+]|\d{1,9}[.)])[ \t]+)?/.exec(before)!
  const indent = m[1] + ' '.repeat(m[2]?.length ?? 0)
  return { indent, prefixOnly: m[0].length === before.length }
}

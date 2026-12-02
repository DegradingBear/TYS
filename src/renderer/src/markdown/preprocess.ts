import { BLOCK_TAG_NAMES, CUSTOM_TAG_NAMES } from './customTags'

/**
 * Rewrites model output into a form remark/rehype parse the way the model meant it.
 * Code (fenced blocks and inline spans) is never touched.
 *
 * 1. LaTeX delimiters: `\( … \)` → `$…$`, and `\[ … \]` → a `$$` block (or inline
 *    display-style math when it sits mid-sentence). remark-math only knows `$` delimiters,
 *    but models often emit the bracket forms. Escaped brackets that are clearly prose
 *    (`arr\[0\]`, `f\(x\)` glued to a word) are left alone, and no match crosses a
 *    blank line.
 * 2. Self-closing custom tags (`<hint/>`) → `<hint></hint>`. HTML ignores `/>` on
 *    non-void elements, so the tag would otherwise swallow everything after it.
 * 3. Block custom tags get blank lines around their open/close tags. CommonMark treats a
 *    run of lines starting with an HTML tag as raw HTML with no markdown parsing until
 *    the next blank line, so `<callout>**bold** $x$</callout>` would render literally.
 *    With the tags on their own lines, the contents parse as markdown and rehype-raw
 *    stitches the open and close tags back together. Inserted lines keep the list
 *    indentation and blockquote `>` prefix of the line they came from; table rows are
 *    left alone.
 *
 * This is deliberately regex-based (cheap, runs per streamed chunk). If it grows much
 * further, move it into a remark plugin operating on text nodes.
 */
export function preprocessMarkdown(src: string): string {
  return splitFencedCode(src)
    .map((seg) => (seg.code ? seg.text : transformProse(seg.text)))
    .join('')
}

export interface Segment {
  code: boolean
  text: string
}

/** A line's blockquote prefix, e.g. "> " or "> > ". */
const QUOTE_PREFIX_RE = /^(?: {0,3}>[ \t]?)*/
/**
 * Fence lines. CommonMark allows at most 3 spaces of indentation, but models often
 * indent fences further inside list items; either way the contents are code, so any
 * indentation counts here (an unclosed "fence" just leaves the rest untouched).
 */
const FENCE_OPEN_RE = /^[ \t]*(`{3,}|~{3,})/
const FENCE_CLOSE_RE = /^[ \t]*(`{3,}|~{3,})[ \t]*$/

/** Splits text into fenced-code and prose segments. An unclosed fence runs to the end (as in CommonMark). */
export function splitFencedCode(src: string): Segment[] {
  const lines = src.split('\n')
  const segments: Segment[] = []
  let buf = ''
  let fence: { char: string; len: number } | null = null

  const flush = (code: boolean): void => {
    if (buf) segments.push({ code, text: buf })
    buf = ''
  }

  lines.forEach((line, i) => {
    const withNl = i < lines.length - 1 ? line + '\n' : line
    const body = line.slice(QUOTE_PREFIX_RE.exec(line)![0].length)
    if (!fence) {
      const open = FENCE_OPEN_RE.exec(body)
      if (open) {
        flush(false)
        fence = { char: open[1][0], len: open[1].length }
      }
      buf += withNl
    } else {
      buf += withNl
      const close = FENCE_CLOSE_RE.exec(body)
      if (close && close[1][0] === fence.char && close[1].length >= fence.len) {
        fence = null
        flush(true)
      }
    }
  })
  flush(fence !== null)
  return segments
}

/** Any character except one that starts a blank line, so matches never span paragraphs. */
const NO_BLANK = String.raw`(?:(?!\n[ \t>]*\n)[\s\S])`
/** Inline code spans (not starting with an escaped backtick, not spanning paragraphs). */
const INLINE_CODE_RE = new RegExp(
  String.raw`(?<!\\)(\`+)${NO_BLANK}*?[^\`]\1(?!\`)|(?<!\\)(\`+)\2(?!\`)`,
  'g'
)
const PLACEHOLDER_RE = /(\d+)/g

/** Applies `fn` to `text` with inline code spans swapped for placeholders, then restores them. */
function outsideInlineCode(text: string, fn: (t: string) => string): string {
  const spans: string[] = []
  const masked = text.replace(INLINE_CODE_RE, (m) => `${spans.push(m) - 1}`)
  return fn(masked).replace(PLACEHOLDER_RE, (_m, i: string) => spans[Number(i)])
}

const ATTRS = String.raw`((?:\s+[a-zA-Z_:][-\w:.]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>\`]+))?)*)`
const tagNames = CUSTOM_TAG_NAMES.join('|')
const blockNames = BLOCK_TAG_NAMES.join('|')
const SELF_CLOSING_RE = new RegExp(`<(${tagNames})${ATTRS}\\s*/>`, 'gi')
const BLOCK_OPEN_RE = new RegExp(`<(${blockNames})${ATTRS}\\s*>`, 'gi')
const BLOCK_CLOSE_RE = new RegExp(`</(${blockNames})\\s*>`, 'gi')
const DISPLAY_MATH_RE = new RegExp(String.raw`(?<!\\)\\\[(${NO_BLANK}+?)(?<!\\)\\\]`, 'g')
const INLINE_MATH_RE = new RegExp(String.raw`(?<!\\)\\\((${NO_BLANK}+?)(?<!\\)\\\)`, 'g')

function transformProse(text: string): string {
  return outsideInlineCode(text, (t) => {
    t = t.replace(DISPLAY_MATH_RE, (match, body: string, offset: number, whole: string) => {
      if (!isMath(body, whole, offset)) return match
      const ctx = lineContext(whole, offset)
      const endsLine = /^[ \t]*(\n|$)/.test(whole.slice(offset + match.length))
      if (ctx.prefixOnly && endsLine && !ctx.tableRow) {
        const cont = ctx.quote + ctx.indent
        const lines = body
          .split('\n')
          .map((l) => l.replace(QUOTE_PREFIX_RE, '').trim())
          .filter(Boolean)
          .map((l) => cont + l)
        return `\n${ctx.blank}\n${cont}$$\n${lines.join('\n')}\n${cont}$$\n`
      }
      return `$\\displaystyle ${body.trim()}$`
    })

    t = t.replace(INLINE_MATH_RE, (match, body: string, offset: number, whole: string) =>
      isMath(body, whole, offset) ? `$${body.trim()}$` : match
    )

    t = t.replace(
      SELF_CLOSING_RE,
      (_m, name: string, attrs: string) => `<${name}${attrs}></${name}>`
    )

    const onOwnLines = (tag: string, offset: number, whole: string): string => {
      const ctx = lineContext(whole, offset)
      if (ctx.tableRow) return tag
      const cont = ctx.quote + ctx.indent
      return `\n${ctx.blank}\n${cont}${tag}\n${ctx.blank}\n${cont}`
    }
    t = t.replace(BLOCK_OPEN_RE, (tag: string, _n, _a, offset: number, whole: string) =>
      onOwnLines(tag, offset, whole)
    )
    t = t.replace(BLOCK_CLOSE_RE, (tag: string, _n, offset: number, whole: string) =>
      onOwnLines(tag, offset, whole)
    )
    return t
  })
}

/**
 * Is a `\(…\)` / `\[…\]` match really math? Not when the opening backslash is glued to
 * a word or closing bracket (`arr\[0\]`, `f\(x\)`, `a\[i\]\[j\]`): that's escaped
 * punctuation in prose.
 */
function isMath(body: string, whole: string, offset: number): boolean {
  if (!body.trim()) return false
  const prev = whole[offset - 1] ?? ''
  return !/[\w)\]]/.test(prev)
}

interface LineContext {
  /** Blockquote prefix of the line ("> ", "> > "), repeated on inserted lines. */
  quote: string
  /** Indentation continuing the line's content (list markers count, so it stays in the item). */
  indent: string
  /** What an inserted blank line should contain (">" inside a blockquote). */
  blank: string
  /** Only the quote prefix / indentation / list marker precede `offset`. */
  prefixOnly: boolean
  /** The line is a table row; restructuring it would break the table. */
  tableRow: boolean
}

function lineContext(whole: string, offset: number): LineContext {
  const lineStart = whole.lastIndexOf('\n', offset - 1) + 1
  const before = whole.slice(lineStart, offset)
  const quote = QUOTE_PREFIX_RE.exec(before)![0]
  const rest = before.slice(quote.length)
  const m = /^([ \t]*)((?:[-*+]|\d{1,9}[.)])[ \t]+)?/.exec(rest)!
  return {
    quote,
    indent: m[1] + ' '.repeat(m[2]?.length ?? 0),
    blank: quote.trimEnd(),
    prefixOnly: quote.length + m[0].length === before.length,
    tableRow: rest.trimStart().startsWith('|')
  }
}

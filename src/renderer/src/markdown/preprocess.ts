import type { Nodes, Parents } from 'mdast'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { BLOCK_TAG_NAMES, CUSTOM_TAG_NAMES } from './customTags'
import { remarkPlugins } from './remarkStack'

/**
 * Rewrites model output into a form remark/rehype parse the way the model meant it.
 *
 * 1. Custom tags. Self-closing tags (`<hint/>`) become `<hint></hint>`: HTML ignores `/>`
 *    on non-void elements, so the tag would otherwise swallow everything after it. Block
 *    tags get blank lines around their open/close tags: CommonMark treats a run of lines
 *    starting with an HTML tag as raw HTML with no markdown parsing until the next blank
 *    line, so `<callout>**bold** $x$</callout>` would render literally. On their own lines
 *    the contents parse as markdown and rehype-raw stitches the tags back together.
 * 2. LaTeX delimiters: `\( … \)` → `$…$`, and `\[ … \]` → a `$$` block (or inline
 *    display-style math when it sits mid-sentence). remark-math only knows `$`
 *    delimiters, but models often emit the bracket forms. Escaped brackets that are
 *    clearly prose (`arr\[0\]`, `f\(x\)` glued to a word) are left alone.
 *
 * Inserted lines keep the list indentation and blockquote `>` prefix of the line they
 * came from; table rows are left alone; no rewrite crosses a blank line.
 *
 * Design: which text is code is decided by the real parser, not by regexes. Each step
 * parses the source with the renderer's own remark stack (remarkStack.ts), masks the
 * source ranges of the nodes it must not touch with placeholders, runs its regex rewrite
 * on what's left, and puts the masked text back. Both steps rewrite source text rather
 * than mdast text nodes because neither can be done on the tree: micromark has already
 * resolved backslash escapes there (`\(` is just `(`), and a block tag swallowed into a
 * raw HTML block can only be rescued by inserting blank lines before parsing.
 *
 *  - Step 1 (tags) skips code, inline code and math.
 *  - Step 2 (math) re-parses step 1's output, because moving tags onto their own lines
 *    turns raw HTML back into markdown. It also skips raw HTML (`<pre>\(x\)</pre>`, tag
 *    attributes), which is shown as written.
 *
 * A step only runs when its trigger text (`<tag`, `\(`, `\[`) occurs at all, and the math
 * step reuses the tag step's parse when that changed nothing. One parse of a ~20k-char
 * lesson takes ~35 ms, about a tenth of rendering it.
 */
export function preprocessMarkdown(src: string): string {
  const input = src.replace(SENTINELS_RE, '�')
  let ranges: Range[] | null = null
  let out = input
  if (TAG_TRIGGER_RE.test(out)) {
    ranges = protectedRanges(out)
    out = outsideOf(out, ranges, false, transformTags)
  }
  if (out.includes('\\(') || out.includes('\\[')) {
    // The tag step's parse is still valid if it changed nothing.
    if (out !== input || !ranges) ranges = protectedRanges(out)
    out = outsideOf(out, ranges, true, transformMath)
  }
  return out
}

const parser = unified().use(remarkParse).use(remarkPlugins).freeze()

/**
 * Placeholder markers (private-use characters). A masked block (code block, math block,
 * raw HTML block) becomes BLOCK + index + END, a masked inline node INLINE + index + END.
 * Math matches may not cross a block placeholder, just as they may not cross a blank line.
 * These characters are replaced by U+FFFD in the input first, so a placeholder can never
 * be confused with model text (they would render as tofu anyway).
 */
const BLOCK = ''
const INLINE = ''
const END = ''
const SENTINELS_RE = /[-]/g
const PLACEHOLDER_RE = /[](\d+)/g

/** Containers whose `html` children are raw HTML blocks rather than inline tags. */
const FLOW_PARENTS = new Set(['root', 'blockquote', 'listItem', 'footnoteDefinition'])

interface Range {
  start: number
  end: number
  block: boolean
  html: boolean
}

/** Source ranges of code, math and raw HTML (outermost nodes only), in document order. */
function protectedRanges(src: string): Range[] {
  const ranges: Range[] = []
  const walk = (node: Nodes, parent: Parents | undefined): void => {
    let block: boolean | undefined
    let html = false
    switch (node.type) {
      case 'code':
      case 'math':
        block = true
        break
      case 'inlineCode':
      case 'inlineMath':
        block = false
        break
      case 'html':
        html = true
        block = !parent || FLOW_PARENTS.has(parent.type)
        break
    }
    const start = node.position?.start.offset
    const end = node.position?.end.offset
    if (block !== undefined && start !== undefined && end !== undefined) {
      ranges.push({ start, end, block, html })
      return
    }
    if ('children' in node) for (const child of node.children) walk(child, node)
  }
  walk(parser.parse(src), undefined)
  return ranges
}

/**
 * Applies `fn` to `src` with the protected ranges (raw HTML only if `html`) swapped for
 * placeholders, then restores them.
 */
function outsideOf(
  src: string,
  ranges: Range[],
  html: boolean,
  fn: (masked: string) => string
): string {
  const saved: string[] = []
  let masked = ''
  let pos = 0
  for (const r of ranges) {
    if (r.html && !html) continue
    masked += src.slice(pos, r.start) + (r.block ? BLOCK : INLINE) + saved.length + END
    saved.push(src.slice(r.start, r.end))
    pos = r.end
  }
  masked += src.slice(pos)
  return fn(masked).replace(PLACEHOLDER_RE, (_m, i: string) => saved[Number(i)])
}

/** A line's blockquote prefix, e.g. "> " or "> > ". */
const QUOTE_PREFIX_RE = /^(?: {0,3}>[ \t]?)*/
/** Any character except one that starts a blank line or is a masked block. */
const NO_BLANK = String.raw`(?:(?!\n[ \t>]*\n)[^${BLOCK}])`

const ATTRS = String.raw`((?:\s+[a-zA-Z_:][-\w:.]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>\`]+))?)*)`
const tagNames = CUSTOM_TAG_NAMES.join('|')
const blockNames = BLOCK_TAG_NAMES.join('|')
const TAG_TRIGGER_RE = new RegExp(`</?(?:${tagNames})\\b`, 'i')
const SELF_CLOSING_RE = new RegExp(`<(${tagNames})${ATTRS}\\s*/>`, 'gi')
const BLOCK_OPEN_RE = new RegExp(`<(${blockNames})${ATTRS}\\s*>`, 'gi')
const BLOCK_CLOSE_RE = new RegExp(`</(${blockNames})\\s*>`, 'gi')
const DISPLAY_MATH_RE = new RegExp(String.raw`(?<!\\)\\\[(${NO_BLANK}+?)(?<!\\)\\\]`, 'g')
const INLINE_MATH_RE = new RegExp(String.raw`(?<!\\)\\\((${NO_BLANK}+?)(?<!\\)\\\)`, 'g')

function transformTags(t: string): string {
  t = t.replace(SELF_CLOSING_RE, (_m, name: string, attrs: string) => `<${name}${attrs}></${name}>`)

  const onOwnLines = (tag: string, offset: number, whole: string): string => {
    const ctx = lineContext(whole, offset)
    if (ctx.tableRow) return tag
    const cont = ctx.quote + ctx.indent
    return `\n${ctx.blank}\n${cont}${tag}\n${ctx.blank}\n${cont}`
  }
  t = t.replace(BLOCK_OPEN_RE, (tag: string, _n, _a, offset: number, whole: string) =>
    onOwnLines(tag, offset, whole)
  )
  return t.replace(BLOCK_CLOSE_RE, (tag: string, _n, offset: number, whole: string) =>
    onOwnLines(tag, offset, whole)
  )
}

function transformMath(t: string): string {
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
  return t.replace(INLINE_MATH_RE, (match, body: string, offset: number, whole: string) =>
    isMath(body, whole, offset) ? `$${body.trim()}$` : match
  )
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

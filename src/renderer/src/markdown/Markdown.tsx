import { memo, useId, useMemo } from 'react'
import ReactMarkdown, { type Options } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize from 'rehype-sanitize'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
import './markdown.css'
import { useThrottled } from '../lib/useThrottled'
import { preprocessMarkdown } from './preprocess'
import { sanitizeSchema } from './sanitizeSchema'
import { createMarkdownComponents } from './components'

const remarkPlugins: Options['remarkPlugins'] = [
  // singleTilde off so "~5 minutes" isn't struck through
  [remarkGfm, { singleTilde: false }],
  remarkMath
]

// The sanitizer adds the id prefix itself (per message), so remark-rehype must not add its own.
const remarkRehypeOptions: Options['remarkRehypeOptions'] = { clobberPrefix: '' }

// trust: false keeps \href, \htmlClass etc. disabled; bad LaTeX renders as a red error instead of throwing
const katexOptions = { throwOnError: false, strict: 'ignore', trust: false } as const

/** While streaming, re-render at most this often (ms). */
const STREAMING_RENDER_INTERVAL = 60

export interface MarkdownProps {
  content: string
  className?: string
  /**
   * The content is still arriving token by token: re-render at most every
   * STREAMING_RENDER_INTERVAL ms instead of on every token (a full parse + KaTeX pass
   * per token gets slow on long replies).
   */
  streaming?: boolean
}

/** Renders tutor-model markdown: GFM, LaTeX math, sanitized raw HTML and custom tutor tags (see customTags.ts). */
export const Markdown = memo(function Markdown({ content, className, streaming }: MarkdownProps) {
  const shown = useThrottled(content, STREAMING_RENDER_INTERVAL, !!streaming)
  const idPrefix = `md${useId().replace(/[^a-zA-Z0-9]/g, '')}-`

  // Order matters: parse raw HTML → sanitize untrusted HTML → render math with KaTeX.
  const rehypePlugins = useMemo<Options['rehypePlugins']>(
    () => [
      rehypeRaw,
      [rehypeSanitize, { ...sanitizeSchema, clobberPrefix: idPrefix }],
      [rehypeKatex, katexOptions]
    ],
    [idPrefix]
  )
  const components = useMemo(() => createMarkdownComponents(idPrefix), [idPrefix])
  const source = useMemo(() => preprocessMarkdown(shown), [shown])

  return (
    <div className={className ? `md ${className}` : 'md'}>
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        remarkRehypeOptions={remarkRehypeOptions}
        rehypePlugins={rehypePlugins}
        components={components}
      >
        {source}
      </ReactMarkdown>
    </div>
  )
})

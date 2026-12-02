import type { PluggableList } from 'unified'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'

/**
 * The remark syntax extensions used to render markdown. preprocess.ts parses with the
 * same list, so the code and math it protects are exactly what the renderer will see.
 */
export const remarkPlugins: PluggableList = [
  // singleTilde off so "~5 minutes" isn't struck through
  [remarkGfm, { singleTilde: false }],
  remarkMath
]

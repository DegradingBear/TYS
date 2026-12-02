import type { ElementContent, Root } from 'hast'
import { toText } from 'hast-util-to-text'
import { createLowlight } from 'lowlight'
import { visit } from 'unist-util-visit'
import bash from 'highlight.js/lib/languages/bash'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import csharp from 'highlight.js/lib/languages/csharp'
import css from 'highlight.js/lib/languages/css'
import diff from 'highlight.js/lib/languages/diff'
import go from 'highlight.js/lib/languages/go'
import haskell from 'highlight.js/lib/languages/haskell'
import ini from 'highlight.js/lib/languages/ini'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import kotlin from 'highlight.js/lib/languages/kotlin'
import latex from 'highlight.js/lib/languages/latex'
import lua from 'highlight.js/lib/languages/lua'
import makefile from 'highlight.js/lib/languages/makefile'
import markdown from 'highlight.js/lib/languages/markdown'
import matlab from 'highlight.js/lib/languages/matlab'
import php from 'highlight.js/lib/languages/php'
import python from 'highlight.js/lib/languages/python'
import pythonRepl from 'highlight.js/lib/languages/python-repl'
import r from 'highlight.js/lib/languages/r'
import ruby from 'highlight.js/lib/languages/ruby'
import rust from 'highlight.js/lib/languages/rust'
import scala from 'highlight.js/lib/languages/scala'
import shell from 'highlight.js/lib/languages/shell'
import sql from 'highlight.js/lib/languages/sql'
import swift from 'highlight.js/lib/languages/swift'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'

/**
 * Syntax highlighting for fenced code: a small rehype plugin over lowlight (highlight.js
 * producing hast). Runs after the sanitizer; it only splits code text into classed spans.
 *
 * highlight.js grammars are plain data (no eval, no CSS or fonts to fetch), each language
 * is its own module, and highlighting is a fast regex pass, which matters because
 * streamed messages are re-rendered every few dozen ms. Shiki would look nicer but needs a
 * WASM regex engine and much larger grammars and themes. rehype-highlight isn't used
 * because it always bundles lowlight's 37 `common` grammars.
 *
 * Only languages a tutor plausibly writes are registered, to keep the bundle small.
 * Auto-detection is off: it would run every grammar over every unlabelled block on every
 * render, and guesses badly on short snippets. Unlabelled or unknown languages stay plain,
 * and so do `math` blocks (KaTeX runs first and replaces them anyway).
 */
const lowlight = createLowlight({
  bash,
  c,
  cpp,
  csharp,
  css,
  diff,
  go,
  haskell,
  ini,
  java,
  javascript,
  json,
  kotlin,
  latex,
  lua,
  makefile,
  markdown,
  matlab,
  php,
  python,
  'python-repl': pythonRepl,
  r,
  ruby,
  rust,
  scala,
  shell,
  sql,
  swift,
  typescript,
  xml,
  yaml
})

/** The `language-x` class remark puts on a fenced block's <code>. */
export function codeLanguage(className: unknown): string | null {
  if (!Array.isArray(className)) return null
  for (const c of className) {
    const s = String(c)
    if (s.startsWith('language-')) return s.slice('language-'.length)
  }
  return null
}

export function rehypeHighlightCode() {
  return (tree: Root): void => {
    visit(tree, 'element', (node, _i, parent) => {
      if (node.tagName !== 'code' || parent?.type !== 'element' || parent.tagName !== 'pre') return
      const classes = node.properties.className
      const lang = codeLanguage(classes)
      if (!lang || !lowlight.registered(lang)) return
      const result = lowlight.highlight(lang, toText(node, { whitespace: 'pre' }))
      node.properties.className = ['hljs', ...(Array.isArray(classes) ? classes : [])]
      node.children = result.children as ElementContent[]
    })
  }
}

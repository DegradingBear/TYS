import { readFileSync } from 'fs'
import { join } from 'path'

/**
 * Prompt templates live as markdown files in the repo's `prompts/` folder (shipped with
 * the app as a resource), so they can be edited without touching code.
 *
 * Template syntax:
 *   {{name}}            replaced with vars.name (missing vars are an error)
 *   {{> path/file.md}}  replaced with another prompt file (relative to prompts/)
 *
 * Files are read on every call, so edits apply on the next request without a rebuild.
 */

let root: string | null = null

/** Sets the prompts folder (done once at startup; tests point it at the repo folder). */
export function setPromptsRoot(dir: string): void {
  root = dir
}

function promptsRoot(): string {
  if (!root) throw new Error('Prompts folder not set (call setPromptsRoot at startup).')
  return root
}

function readPrompt(path: string, depth = 0): string {
  if (depth > 5) throw new Error(`Prompt includes nested too deeply at ${path}`)
  if (path.includes('..')) throw new Error(`Invalid prompt path: ${path}`)
  const text = readFileSync(join(promptsRoot(), path), 'utf8')
  return text.replace(/\{\{>\s*([^}\s]+)\s*\}\}/g, (_m, inc: string) =>
    readPrompt(inc, depth + 1).trim()
  )
}

/** Loads `prompts/<path>` and fills in its {{placeholders}}. */
export function renderPrompt(path: string, vars: Record<string, string> = {}): string {
  const text = readPrompt(path).replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key: string) => {
    if (!Object.hasOwn(vars, key)) throw new Error(`Prompt ${path} needs a value for {{${key}}}`)
    return vars[key]
  })
  return text.trim()
}

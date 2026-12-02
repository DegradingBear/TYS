import { readdirSync, statSync } from 'fs'
import { join, relative, resolve } from 'path'
import { beforeAll, describe, expect, it } from 'vitest'
import { renderPrompt, setPromptsRoot } from './prompts'

const ROOT = resolve(__dirname, '../../prompts')

function allPromptFiles(dir = ROOT): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory()
      ? allPromptFiles(p)
      : f.endsWith('.md')
        ? [relative(ROOT, p)]
        : []
  })
}

beforeAll(() => setPromptsRoot(ROOT))

describe('prompts', () => {
  it('render with every placeholder filled and includes resolved', () => {
    for (const file of allPromptFiles().filter((f) => f !== 'README.md')) {
      // Fill whatever placeholders the file asks for, then check nothing is left over.
      const vars = new Proxy({} as Record<string, string>, {
        has: () => true,
        get: (_t, k) => `<${String(k)}>`
      })
      const out = renderPrompt(file, vars)
      expect(out, file).not.toMatch(/\{\{/)
      expect(out.length, file).toBeGreaterThan(20)
    }
  })

  it('fails loudly on a missing placeholder', () => {
    expect(() => renderPrompt('feedback/profile-update.md', {})).toThrow(/needs a value/)
  })

  it('includes shared files', () => {
    const vars = new Proxy({} as Record<string, string>, { has: () => true, get: () => '' })
    expect(renderPrompt('planner/system.md', vars)).toContain('# Lesson format')
    expect(renderPrompt('tutor/system.md', vars)).toContain('Formatting (your messages')
  })

  it('refuses paths outside the folder', () => {
    expect(() => renderPrompt('../package.json')).toThrow(/Invalid prompt path/)
  })
})

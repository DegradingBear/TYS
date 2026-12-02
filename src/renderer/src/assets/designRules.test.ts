import { readdirSync, readFileSync, statSync } from 'fs'
import { join, relative } from 'path'
import { describe, expect, it } from 'vitest'

// Enforces the mechanical design rules in AGENTS.md ("Visual design and UX").

const ROOT = join(__dirname, '..')

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return files(path, ext)
    return ext.test(name) && !name.includes('.test.') ? [path] : []
  })
}

const css = files(ROOT, /\.css$/).filter((f) => !f.endsWith('theme.css'))
const tsx = files(ROOT, /\.tsx$/)

/** Lines of `paths` matching `pattern`, as "file:line: text". */
function offenders(paths: string[], pattern: RegExp): string[] {
  return paths.flatMap((f) =>
    readFileSync(f, 'utf8')
      .split('\n')
      .flatMap((line, i) =>
        pattern.test(line) ? [`${relative(ROOT, f)}:${i + 1}: ${line.trim()}`] : []
      )
  )
}

describe('design rules', () => {
  it('colours come from theme.css tokens, not hex values', () => {
    expect(offenders(css, /#[0-9a-fA-F]{3,8}\b/)).toEqual([])
  })

  it('no uppercase eyebrow labels', () => {
    expect(offenders(css, /text-transform:\s*uppercase/)).toEqual([])
  })

  it('no gradients', () => {
    expect(offenders(css, /gradient\(/)).toEqual([])
  })

  it('no inline colours in components', () => {
    expect(offenders(tsx, /style=\{\{[^}]*(color|background)/)).toEqual([])
  })
})

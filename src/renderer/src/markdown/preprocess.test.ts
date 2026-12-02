import { describe, expect, it } from 'vitest'
import { preprocessMarkdown as pp } from './preprocess'

/** [description, input, expected output] — table-driven so new edge cases are one line. */
type Case = [string, string, string]

const unchanged = (name: string, src: string): Case => [name, src, src]

describe('LaTeX delimiters', () => {
  const cases: Case[] = [
    ['inline \\( \\)', 'Let \\(x^2\\) be', 'Let $x^2$ be'],
    ['trims inline body', 'a \\( x \\) b', 'a $x$ b'],
    ['mid-sentence \\[ \\] stays inline', 'so \\[x=1\\] holds', 'so $\\displaystyle x=1$ holds'],
    ['own-line \\[ \\] becomes a block', '\\[\nx=1\n\\]', '\n\n$$\nx=1\n$$\n'],
    [
      'block keeps list indentation',
      '1. Step\n   \\[\n   x\n   \\]',
      '1. Step\n   \n\n   $$\n   x\n   $$\n'
    ],
    ['block keeps blockquote prefix', '> \\[\n> x\n> \\]', '> \n>\n> $$\n> x\n> $$\n'],
    unchanged('array index is prose', 'use arr\\[0\\] here'),
    unchanged('function call is prose', 'call f\\(x\\) now'),
    unchanged('chained indexes are prose', 'a\\[i\\]\\[j\\]'),
    unchanged('does not cross a blank line', 'stray \\( here\n\nand \\) there'),
    unchanged('\\\\[2pt] row spacing is not a delimiter', '$$\na \\\\[2pt] b\n$$'),
    unchanged('empty body', 'x \\(\\) y')
  ]
  it.each(cases)('%s', (_n, src, out) => expect(pp(src)).toBe(out))
})

describe('code is protected', () => {
  const cases: Case[] = [
    unchanged('fenced block', '```\n\\(x\\) <hint/>\n```'),
    unchanged('tilde fence', '~~~\n\\(x\\)\n~~~'),
    unchanged('fence inside a blockquote', '> ```\n> \\(x\\)\n> ```'),
    unchanged('fence indented in a list item', '- a\n     ```\n     \\(x\\)\n     ```'),
    unchanged('inline code', 'Use `\\(x\\)` or `<hint/>`'),
    unchanged('double-backtick code', 'Use ``a ` \\(x\\)`` here'),
    ['inline code does not span paragraphs', 'a ` b\n\n\\(x\\) `', 'a ` b\n\n$x$ `'],
    ['escaped backtick does not open code', '\\` \\(x\\) `', '\\` $x$ `'],
    unchanged('indented code block', 'Text\n\n    \\(x\\) <hint/>\n    \\[y\\]'),
    unchanged('fence in a list inside a blockquote', '> - a\n>   ```\n>   \\(x\\)\n>   ```'),
    unchanged('$$ block containing \\(', '$$\n\\text{if \\(a\\)} x\n$$'),
    unchanged('inline $math$ containing \\(', 'so $\\left\\(x\\right\\)$ ok'),
    unchanged('raw HTML block containing \\(', '<pre>\n\\(x\\)\n</pre>'),
    unchanged('raw inline HTML attribute containing \\(', 'a <span title="\\(x\\)">b</span>'),
    [
      'math after a code block still converts',
      '```\n\\(x\\)\n```\n\\(y\\)',
      '```\n\\(x\\)\n```\n$y$'
    ],
    ['math may not span a code block', '\\( a\n```\nb\n```\nc \\)', '\\( a\n```\nb\n```\nc \\)'],
    [
      'tag inside a callout body still converts',
      '<callout>\\(x\\)</callout>',
      '\n\n<callout>\n\n$x$\n\n</callout>\n\n'
    ],
    [
      'private-use placeholder characters in input are neutralised',
      'a \uE0000\uE002 `c`',
      'a \uFFFD0\uFFFD `c`'
    ]
  ]
  it.each(cases)('%s', (_n, src, out) => expect(pp(src)).toBe(out))

  it('an unclosed fence (mid-stream) protects everything after it', () => {
    expect(pp('a \\(x\\)\n```\n\\(y\\) <hint/>')).toBe('a $x$\n```\n\\(y\\) <hint/>')
  })
})

describe('custom tags', () => {
  const cases: Case[] = [
    ['self-closing tag gets a close tag', '<hint/>', '\n\n<hint>\n\n\n\n</hint>\n\n'],
    [
      'quoted attribute containing > in self-closing tag',
      '<term def="a > b"/> x',
      '<term def="a > b"></term> x'
    ],
    [
      'block tag moves to its own lines',
      'Try <hint>x</hint>',
      'Try \n\n<hint>\n\nx\n\n</hint>\n\n'
    ],
    [
      'block tag inside a blockquote keeps the prefix',
      '> <hint>x</hint>',
      '> \n>\n> <hint>\n>\n> x\n>\n> </hint>\n>\n> '
    ],
    [
      'block attribute containing >',
      '<callout title="a > b">x</callout>',
      '\n\n<callout title="a > b">\n\nx\n\n</callout>\n\n'
    ],
    unchanged('table row is left alone', '| <hint>x</hint> | y |'),
    unchanged('inline tag is left inline', 'A <term def="d">word</term> here')
  ]
  it.each(cases)('%s', (_n, src, out) => expect(pp(src)).toBe(out))
})

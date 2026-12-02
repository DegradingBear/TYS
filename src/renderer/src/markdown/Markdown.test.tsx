import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { Markdown } from './Markdown'
import { preprocessMarkdown } from './preprocess'

const render = (md: string): string => renderToStaticMarkup(<Markdown content={md} />)
const countKatex = (html: string): number => (html.match(/class="katex"/g) ?? []).length

describe('math', () => {
  it('renders $inline$ and $$display$$ math', () => {
    const html = render('Euler: $e^{i\\pi}+1=0$\n\n$$\n\\int_0^1 x\\,dx = \\tfrac12\n$$')
    expect(countKatex(html)).toBe(2)
    expect(html).toContain('katex-display')
  })

  it('converts \\( \\) and \\[ \\] delimiters', () => {
    const html = render(
      'Inline \\(a^2+b^2=c^2\\) here.\n\n\\[\n\\sum_{n=1}^\\infty \\frac1{n^2}=\\frac{\\pi^2}{6}\n\\]'
    )
    expect(countKatex(html)).toBe(2)
    expect(html).toContain('katex-display')
  })

  it('renders mid-sentence \\[ \\] as inline display-style math', () => {
    const html = render('so \\[x=1\\] holds')
    expect(countKatex(html)).toBe(1)
    expect(html).not.toContain('katex-display')
  })

  it('does not mangle \\\\[2pt] row spacing inside math', () => {
    const out = preprocessMarkdown('$$\n\\begin{cases} a \\\\[2pt] b \\end{cases}\n$$')
    expect(out).toContain('\\\\[2pt]')
  })

  it('leaves code fences and inline code untouched', () => {
    const src = '```latex\n\\(x\\) <hint/>\n```\n\nUse `\\(x\\)` or `$y$`.'
    expect(preprocessMarkdown(src)).toBe(src)
    const html = render(src)
    expect(countKatex(html)).toBe(0)
    expect(html).toContain('<code>$y$</code>')
  })

  it('shows an error instead of throwing on bad LaTeX', () => {
    expect(() => render('$\\frac{1}{$')).not.toThrow()
  })
})

describe('custom tags', () => {
  it('parses markdown and math inside a block tag written on one line', () => {
    const html = render('<callout type="tip" title="Key idea">**Bold** and $x^2$</callout>')
    expect(html).toContain('md-callout--tip')
    expect(html).toContain('Key idea')
    expect(html).toContain('<strong>Bold</strong>')
    expect(countKatex(html)).toBe(1)
    // math is inside the callout body
    expect(html.indexOf('katex')).toBeGreaterThan(html.indexOf('md-callout__body'))
  })

  it('renders hint/answer as collapsible details', () => {
    const html = render('Try it.\n<hint>Factor $x^2-1$.</hint>\n<answer>$(x-1)(x+1)$</answer>')
    expect(html).toMatch(/<details class="md-reveal md-reveal--hint"><summary>Hint<\/summary>/)
    expect(html).toContain('Show answer')
    expect(countKatex(html)).toBe(2)
  })

  it('renders inline term with math in a paragraph', () => {
    const html = render('A <term def="divisible only by 1 and itself">prime</term> like $7$.')
    expect(html).toContain('class="md-term"')
    expect(html).toContain('title="divisible only by 1 and itself"')
    expect(html).toMatch(/<p>A <dfn class="md-term"/)
    expect(countKatex(html)).toBe(1)
  })

  it('self-closing custom tags do not swallow following content', () => {
    const html = render('<hint title="empty"/>\n\nAfter **text**')
    expect(html).toMatch(/<\/details>\s*<p>After <strong>text<\/strong><\/p>/)
  })

  it('keeps block tags inside list items', () => {
    const html = render('1. Step one\n   <hint>Use $a$</hint>\n2. Step two')
    expect(html).toMatch(/<ol>[\s\S]*<li>[\s\S]*md-reveal[\s\S]*<\/li>[\s\S]*<li>[\s\S]*Step two/)
    expect((html.match(/<ol>/g) ?? []).length).toBe(1)
  })
})

describe('streaming', () => {
  it.each([
    ['unclosed display math', 'Here: $$\\frac{1}{'],
    ['unclosed inline math', 'So $x^'],
    ['unclosed answer tag', 'Try it. <answer>$x = '],
    ['half a tag', 'A <hin'],
    ['unclosed code fence', '```python\nprint(']
  ])('renders partial input without throwing: %s', (_name, partial) => {
    expect(() => renderToStaticMarkup(<Markdown content={partial} streaming />)).not.toThrow()
  })

  it('renders the full content when not streaming', () => {
    expect(render('**done**')).toContain('<strong>done</strong>')
  })
})

describe('raw HTML and safety', () => {
  it('allows inline styling and presentational HTML', () => {
    const html = render(
      '<span style="color: tomato">red</span> <mark>hi</mark> H<sub>2</sub>O <kbd>Ctrl</kbd>'
    )
    expect(html).toContain('style="color:tomato"')
    expect(html).toContain('<mark>hi</mark>')
    expect(html).toContain('<sub>2</sub>')
    expect(html).toContain('<kbd>Ctrl</kbd>')
  })

  it('strips scripts, event handlers, iframes and javascript: links', () => {
    const html = render(
      'Hi <img src=x onerror="alert(1)"> <script>alert(1)</script>\n\n<iframe src="https://x"></iframe>\n\n[x](javascript:alert(1)) and <a href="javascript:alert(1)">y</a>'
    )
    expect(html).not.toContain('<script')
    expect(html).not.toContain('onerror')
    expect(html).not.toContain('<iframe')
    expect(html).not.toContain('href="javascript')
    // the markdown link was parsed as a link (just without a dangerous href)
    expect(html).toMatch(/<a[^>]*>x<\/a>/)
  })

  it('opens external links in a new window and keeps footnote links working', () => {
    const html = render('[site](https://example.com) text[^1]\n\n[^1]: note')
    expect(html).toContain('href="https://example.com" target="_blank"')
    const ref = /href="#([^"]+)"[^>]*>1</.exec(html)
    expect(ref).not.toBeNull()
    expect(html).toContain(`id="${ref![1]}"`)
  })

  it('renders GFM tables in a scroll wrapper and does not strike through ~5', () => {
    const html = render('| a | b |\n|---|---|\n| $1$ | 2 |\n\nTakes ~5 min')
    expect(html).toContain('md-table-wrap')
    expect(countKatex(html)).toBe(1)
    expect(html).not.toContain('<del>')
  })
})

describe('code highlighting', () => {
  it('highlights a fenced block in a registered language and labels it', () => {
    const html = render('```ts\nconst x: number = 1\n```')
    expect(html).toContain('class="hljs-keyword"')
    expect(html).toContain('<span class="md-code-lang">ts</span>')
    expect(html).toContain('md-code-copy')
  })

  it('leaves unlabelled and unknown languages plain', () => {
    for (const src of ['```\nconst x = 1\n```', '```nosuchlang\nconst x = 1\n```']) {
      expect(render(src)).not.toContain('hljs-')
    }
  })

  it('does not highlight inline code', () => {
    expect(render('Use `const x = 1` here')).toContain('<code>const x = 1</code>')
  })

  it('renders math blocks with KaTeX, not the highlighter', () => {
    const html = render('```math\nx^2\n```')
    expect(countKatex(html)).toBe(1)
    expect(html).not.toContain('hljs')
  })

  it('handles an unclosed fence (mid-stream) without throwing', () => {
    const html = renderToStaticMarkup(<Markdown content={'Text\n\n```python\ndef f('} streaming />)
    expect(html).toContain('hljs-keyword')
  })

  it('highlights text the sanitizer let through, without reviving HTML', () => {
    const html = render('```html\n<script>alert(1)</script>\n```')
    expect(html).not.toContain('<script>')
    expect(html).toContain('hljs-tag')
  })
})

describe('svg diagrams', () => {
  const svg = (inner: string, attrs = ''): string =>
    render(`Before\n\n<svg viewBox="0 0 100 50"${attrs}>${inner}</svg>\n\nAfter`)

  it('keeps drawing elements and their geometry', () => {
    const html = svg(
      '<line x1="0" y1="40" x2="100" y2="40" stroke="currentColor" stroke-width="2"/>' +
        '<polyline points="0,40 50,40 100,0" fill="none" stroke="currentColor" class="accent"/>' +
        '<text x="50" y="48" text-anchor="middle">K</text>'
    )
    expect(html).toContain('viewBox="0 0 100 50"')
    expect(html).toContain('<line x1="0" y1="40" x2="100" y2="40" stroke="currentColor"')
    expect(html).toContain('stroke-width="2"')
    expect(html).toContain('points="0,40 50,40 100,0"')
    expect(html).toContain('class="accent"')
    expect(html).toContain('text-anchor="middle"')
    expect(html).toContain('>K</text>')
  })

  it('drops hard-coded colours so diagrams follow the theme', () => {
    const html = svg('<rect x="0" y="0" width="10" height="10" fill="#ff0000" stroke="red"/>')
    expect(html).toContain('<rect x="0" y="0" width="10" height="10"')
    expect(html).not.toContain('#ff0000')
    expect(html).not.toContain('red')
  })

  it('strips scripts, handlers, links and references', () => {
    const html = svg(
      '<script>alert(1)</script><circle cx="5" cy="5" r="5"/>' +
        '<use href="#x"/><image href="https://x.test/i.png"/><path d="M0 0" onclick="alert(1)"/>' +
        '<foreignObject><div>hi</div></foreignObject>',
      ' onload="alert(1)"'
    )
    expect(html).not.toMatch(/script|onload|onclick|href|<use|<image|foreignObject/i)
    expect(html).toContain('<circle cx="5" cy="5" r="5">')
    expect(html).toContain('<path d="M0 0">')
  })

  it('renders a multi-line diagram in a figure as one block, untouched by markdown', () => {
    const html = render(
      '<figure>\n<svg viewBox="0 0 10 10">\n<text x="1" y="5">*a* $x$</text>\n</svg>\n<figcaption>Payoff</figcaption>\n</figure>'
    )
    expect(html).not.toContain('<p>')
    expect(html).toContain('<text x="1" y="5">*a* $x$</text>')
    expect(html).toContain('<figcaption>Payoff</figcaption>')
  })
})

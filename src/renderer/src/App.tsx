import { useState } from 'react'
import { Markdown } from './markdown/Markdown'

// Temporary playground for the markdown renderer; replaced by the chat UI later.
const SAMPLE =
  String.raw`# Solving quadratics

A **quadratic** is any equation of the form $ax^2 + bx + c = 0$ where $a \neq 0$.
Models often use bracket delimiters too: \(b^2 - 4ac\) is the <term def="The part under the square root; its sign tells you how many real roots there are">discriminant</term>.

<callout type="tip" title="The quadratic formula">
$$
x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}
$$
</callout>

## Worked example

Solve \(x^2 - 5x + 6 = 0\).

1. Identify coefficients: $a = 1$, $b = -5$, $c = 6$.
2. Compute the discriminant:
   \[
   \Delta = (-5)^2 - 4(1)(6) = 1
   \]
   <hint title="Why does Δ = 1 matter?">A positive discriminant means **two distinct real roots**.</hint>
3. Plug in and simplify.

<answer>$x = 2$ or $x = 3$, since $(x-2)(x-3) = 0$.</answer>

<callout type="warning" title="Common mistake">Forgetting that $-b$ flips the sign: with $b = -5$, $-b = +5$.</callout>

| Discriminant | Roots |
|---|---|
| $\Delta > 0$ | two real |
| $\Delta = 0$ | one repeated |
| $\Delta < 0$ | two complex |

Inline HTML works too: <span style="color: tomato; font-weight: 600">styled text</span>, <mark>highlights</mark>, H<sub>2</sub>O, <kbd>⌘</kbd> + <kbd>K</kbd>, and

<details><summary>native details</summary>with $\LaTeX$ inside</details>

Code is left alone:

` +
  '```python\nimport math\n# \\(x\\) stays literal here\nroots = [(-b + s * math.sqrt(b*b - 4*a*c)) / (2*a) for s in (1, -1)]\n```' +
  String.raw`

Takes ~5 minutes. Footnotes work[^1]. Bad LaTeX doesn't crash: $\frac{1}{$

[^1]: Rendered with KaTeX.
`

function App(): React.JSX.Element {
  const [source, setSource] = useState(SAMPLE)

  return (
    <div className="playground">
      <header className="playground__header">
        <h1>Markdown renderer playground</h1>
        <span>Edit on the left · GFM, LaTeX, inline HTML, custom tutor tags</span>
      </header>
      <textarea
        className="playground__source"
        value={source}
        onChange={(e) => setSource(e.target.value)}
        spellCheck={false}
        aria-label="Markdown source"
      />
      <div className="playground__preview">
        <Markdown content={source} />
      </div>
    </div>
  )
}

export default App

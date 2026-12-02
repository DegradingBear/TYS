// A sample goal so a new install has something to explore before lesson generation exists.

export const SAMPLE_GOAL = {
  title: 'Solve any quadratic equation',
  description:
    'I want to be able to solve quadratic equations confidently, choose the quickest method, and explain why it works.'
}

export const SAMPLE_LESSONS: { title: string; objective: string; content?: string }[] = [
  {
    title: 'The quadratic formula',
    objective:
      'Solve any quadratic with the formula and use the discriminant to predict the roots.',
    content: String.raw`# The quadratic formula

A **quadratic equation** has the form $ax^2 + bx + c = 0$ with $a \neq 0$. Every quadratic can be solved with one formula.

<callout type="tip" title="The quadratic formula">
$$
x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}
$$
</callout>

The expression under the square root, $b^2 - 4ac$, is the <term def="The part under the square root; its sign tells you how many real roots there are">discriminant</term>, written $\Delta$.

## Worked example

Solve $x^2 - 5x + 6 = 0$.

1. Identify the coefficients: $a = 1$, $b = -5$, $c = 6$.
2. Compute the discriminant:
   $$
   \Delta = (-5)^2 - 4(1)(6) = 25 - 24 = 1
   $$
   <hint title="Why does Δ = 1 matter?">A positive discriminant means **two distinct real roots**.</hint>
3. Substitute into the formula:
   $$
   x = \frac{5 \pm \sqrt{1}}{2} = \frac{5 \pm 1}{2}
   $$

<answer>$x = 3$ or $x = 2$. Check: $(x-2)(x-3) = x^2 - 5x + 6$.</answer>

<callout type="warning" title="Common mistake">Forgetting that $-b$ flips the sign: with $b = -5$, $-b = +5$.</callout>

## What the discriminant tells you

| Discriminant | Roots |
|---|---|
| $\Delta > 0$ | two distinct real roots |
| $\Delta = 0$ | one repeated real root |
| $\Delta < 0$ | no real roots (two complex roots) |

## Try it

Solve $2x^2 + 3x - 2 = 0$.

<hint>Here $a = 2$, so the denominator is $2a = 4$.</hint>

<answer>$\Delta = 9 + 16 = 25$, so $x = \frac{-3 \pm 5}{4}$, giving $x = \tfrac{1}{2}$ or $x = -2$.</answer>
`
  },
  {
    title: 'Completing the square',
    objective: 'Rewrite a quadratic in vertex form and use it to solve equations.'
  },
  {
    title: 'Choosing the fastest method',
    objective:
      'Decide between factoring, completing the square and the formula for a given equation.'
  }
]

import type { AgentTool, RunAgentOptions, RunAgentResult } from './types'

/**
 * A scripted stand-in for the model, used for test goals (see shared/testMode.ts). It
 * streams canned text and calls the app's real tools with canned inputs, so the planner,
 * plan edits, lesson writer and tutor run through the same code and UI as with a real
 * provider, without any model calls. Delays make the streaming visible.
 */
export async function runFakeAgent(
  opts: RunAgentOptions,
  timing: { chunkMs: number; toolMs: number } = { chunkMs: 25, toolMs: 350 }
): Promise<RunAgentResult> {
  const io = new FakeIO(opts, timing)
  switch (opts.task) {
    case 'planner':
      return planner(io, lastUserText(opts))
    case 'lesson-writer':
      return lessonWriter(io, lastUserText(opts))
    case 'tutor':
      return tutor(io, lastUserText(opts))
    case 'profile':
      // Test feedback never changes the real learner profile.
      await io.say('{"action": "none"}')
      return io.done()
  }
}

const lastUserText = (opts: RunAgentOptions): string =>
  [...opts.history].reverse().find((t) => t.role === 'user')?.content ?? ''

class FakeIO {
  private steps = 0

  constructor(
    private opts: RunAgentOptions,
    private timing: { chunkMs: number; toolMs: number }
  ) {}

  /** Streams `text` in small chunks, as a model would. */
  async say(text: string): Promise<void> {
    if (this.steps++ > 0) this.opts.onText('\n\n')
    for (let i = 0; i < text.length; i += 12) {
      await this.wait(this.timing.chunkMs)
      this.opts.onText(text.slice(i, i + 12))
    }
  }

  /** Calls one of the turn's tools by name; a missing tool is skipped (returns ''). */
  async call(name: string, input: unknown): Promise<string> {
    const tool: AgentTool | undefined = this.opts.tools.find((t) => t.name === name)
    if (!tool) return ''
    const prepared = tool.prepare(input)
    if (!prepared.ok) throw new Error(`Fake agent: bad input for ${name}: ${prepared.error}`)
    this.opts.onActivity?.(prepared.label)
    await this.wait(this.timing.toolMs)
    return prepared.run()
  }

  has(name: string): boolean {
    return this.opts.tools.some((t) => t.name === name)
  }

  done(endedByTool = false): RunAgentResult {
    return { endedByTool, truncated: false }
  }

  private async wait(ms: number): Promise<void> {
    if (this.opts.signal.aborted) throw new Error('Stopped.')
    if (ms > 0) await new Promise((r) => setTimeout(r, ms))
    if (this.opts.signal.aborted) throw new Error('Stopped.')
  }
}

// ---------- planner ----------

const NOTE = '_Test goal: these replies are scripted, nothing is sent to the AI._'

function fakeLesson(n: number, title: string): Record<string, unknown> {
  return {
    title,
    goal: `Scripted test lesson ${n}, so the lesson path and writer can be tried for free.`,
    prerequisites: n > 1 ? [`Test lesson ${n - 1}`] : [],
    topics: ['A first idea', 'A worked example', 'A practice question'],
    objectives: ['Click through a lesson without using AI credits'],
    materials: [],
    sources: []
  }
}

const PLAN_TITLES = [
  'Getting started (test)',
  'The core idea (test)',
  'Putting it together (test)',
  'Practice and review (test)',
  'Extra lesson from your request (test)'
]

async function planner(io: FakeIO, input: string): Promise<RunAgentResult> {
  const stage = Number(/Stage (\d)/.exec(input)?.[1] ?? 1)

  if (io.has('add_lesson')) {
    // Stage 5: editing an accepted plan.
    await io.say(`${NOTE}\n\nAdding a lesson at the end, as a pretend edit.`)
    await io.call('add_lesson', fakeLesson(9, 'Lesson added by an edit (test)'))
    await io.say('Done: the new lesson is at the end of the path.')
    return io.done()
  }

  if (stage === 1) {
    await io.say(`${NOTE}\n\nThanks. Next, pick where you are starting from.`)
    await io.call('offer_spectrum', {
      question: 'Where are you starting from? (test scale)',
      points: [
        { label: 'Brand new', description: 'Never met the topic before.' },
        { label: 'Heard of it', description: 'Know the words, not the ideas.' },
        { label: 'Some basics', description: 'Can do simple examples.' },
        { label: 'Fairly confident', description: 'Want to fill the gaps.' }
      ]
    })
    return io.done(true)
  }

  if (stage === 2) {
    await io.say(`${NOTE}\n\nWorking backwards from the goal to build a concept map.`)
    const top = parseIds(
      await io.call('add_concepts', {
        needed_for: 'goal',
        concepts: [
          { title: 'Test concept A', why: 'The goal needs it directly.' },
          { title: 'Test concept B', why: 'The goal needs it directly.' }
        ]
      })
    )
    const below = parseIds(
      await io.call('add_concepts', {
        needed_for: top[0] ?? 'goal',
        concepts: [
          { title: 'Foundation 1', why: 'Concept A builds on it.' },
          { title: 'Foundation 2', why: 'Concept A builds on it.' }
        ]
      })
    )
    if (below[1]) await io.call('mark_known', { concept_ids: [below[1]] })
    const current = /^Title: (.+)$/m.exec(input)?.[1]?.trim() ?? ''
    const title = current.startsWith('Test') ? current : `Test: ${current}`.slice(0, 80)
    await io.call('set_goal_title', { title: title.length >= 3 ? title : 'Test goal' })
    await io.say('Here is a short plan.')
    await io.call('propose_plan', {
      summary: 'A scripted four-lesson plan for trying out the app.',
      lessons: PLAN_TITLES.slice(0, 4).map((t, i) => fakeLesson(i + 1, t))
    })
    return io.done(true)
  }

  // Stage 4: a plan is waiting for review; any reply gets a revised plan.
  await io.say(`${NOTE}\n\nRevised plan, with one more lesson.`)
  await io.call('propose_plan', {
    summary: 'The scripted plan, revised to five lessons.',
    lessons: PLAN_TITLES.map((t, i) => fakeLesson(i + 1, t))
  })
  return io.done(true)
}

function parseIds(result: string): string[] {
  try {
    const parsed: unknown = JSON.parse(result)
    return Array.isArray(parsed)
      ? parsed.flatMap((c: { id?: unknown }) => (typeof c?.id === 'string' ? [c.id] : []))
      : []
  } catch {
    return []
  }
}

// ---------- lesson writer and tutor ----------

async function lessonWriter(io: FakeIO, input: string): Promise<RunAgentResult> {
  const title = /^Title: (.+)$/m.exec(input)?.[1]?.trim() || 'Test lesson'
  if (io.has('list_materials')) await io.call('list_materials', {})
  await io.say(sampleLesson(title))
  return io.done()
}

async function tutor(io: FakeIO, question: string): Promise<RunAgentResult> {
  const q = question.length > 160 ? `${question.slice(0, 157)}…` : question
  await io.say(
    `**Scripted reply** (test goal, no AI call). You asked: “${q}”\n\nA formula to check rendering: $a^2 + b^2 = c^2$.`
  )
  return io.done()
}

function sampleLesson(title: string): string {
  return `# ${title}

${NOTE}

This lesson is scripted so you can see how lessons look and behave. It uses each kind of block a real lesson can contain.

<callout type="tip" title="Key idea">
A **callout** holds the one thing to remember, and can contain maths: $E = mc^2$.
</callout>

## A worked example

Solve $x^2 - 5x + 6 = 0$.

1. Factor: $(x - 2)(x - 3) = 0$.
2. So $x = 2$ or $x = 3$.

<hint title="Stuck on factoring?">
Look for two numbers that multiply to $6$ and add to $-5$.
</hint>

$$
x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}
$$

<figure>
<svg viewBox="0 0 320 170" width="320" role="img" aria-label="Parabola crossing the x-axis at 2 and 3">
<line x1="20" y1="120" x2="300" y2="120" stroke="currentColor"/>
<polygon points="300,120 292,116 292,124" fill="currentColor"/>
<path class="accent" d="M100 44.5 Q160 255.5 220 44.5" fill="none" stroke="currentColor" stroke-width="2"/>
<circle class="accent" cx="128" cy="120" r="4" fill="currentColor"/>
<circle class="accent" cx="192" cy="120" r="4" fill="currentColor"/>
<text x="122" y="138" text-anchor="end">2</text>
<text x="198" y="138">3</text>
<text x="306" y="124">x</text>
</svg>
<figcaption>The roots are where the curve meets the x-axis.</figcaption>
</figure>

## Some code

\`\`\`python
def roots(a, b, c):
    d = b * b - 4 * a * c
    return ((-b + d ** 0.5) / (2 * a), (-b - d ** 0.5) / (2 * a))
\`\`\`

| Method | Best when |
| --- | --- |
| Factoring | Small whole-number roots |
| Formula | Always works |

## Check yourself

What are the roots of $x^2 - 1 = 0$?

<answer title="Show answer">
$x = 1$ and $x = -1$.
</answer>
`
}

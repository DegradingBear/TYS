import type Anthropic from '@anthropic-ai/sdk'
import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { runApiAgent, type StepParams, type StepStreamFactory } from './apiAgent'
import { prepareTurn } from './fallback'
import { defineTool, type AgentTool, type RunAgentOptions } from './types'

type Block = Anthropic.Beta.BetaContentBlock

/** One scripted model step: streamed text, then a final message (or a failure). */
interface Step {
  text?: string[]
  content?: unknown[]
  stop?: string
  fail?: Error
}

// Test doubles only need the fields the loop reads; the SDK types require many more.
const message = (content: unknown[], stop: string): Anthropic.Beta.BetaMessage =>
  ({ content, stop_reason: stop }) as unknown as Anthropic.Beta.BetaMessage

function fakeSteps(steps: Step[]): { factory: StepStreamFactory; params: StepParams[] } {
  const params: StepParams[] = []
  let i = 0
  const factory: StepStreamFactory = (p) => {
    params.push(p)
    const step = steps[i++] ?? { content: [], stop: 'end_turn' }
    let onText: (t: string) => void = () => undefined
    let onBlock: (b: Block) => void = () => undefined
    return {
      onText: (cb) => void (onText = cb),
      onContentBlock: (cb) => void (onBlock = cb),
      finalMessage: async () => {
        for (const t of step.text ?? []) onText(t)
        for (const b of step.content ?? []) onBlock(b as Block)
        if (step.fail) throw step.fail
        return message(
          step.content ?? [{ type: 'text', text: (step.text ?? []).join('') }],
          step.stop ?? 'end_turn'
        )
      }
    }
  }
  return { factory, params }
}

function options(extra: Partial<RunAgentOptions> = {}): RunAgentOptions & { out: string[] } {
  const out: string[] = []
  return {
    provider: 'api',
    task: 'tutor',
    system: 'sys',
    history: [{ role: 'user', content: 'hi' }],
    tools: [],
    web: false,
    effort: 'low',
    signal: new AbortController().signal,
    onText: (t) => out.push(t),
    ...extra,
    out
  }
}

const toolUse = (id: string, name: string, input: unknown): unknown => ({
  type: 'tool_use',
  id,
  name,
  input
})

const echoTool = (
  run = vi.fn(async (a: { msg: string }) => `echo ${a.msg}`),
  endsTurn = false
): AgentTool =>
  defineTool({
    name: 'echo',
    description: 'echo',
    shape: { msg: z.string() },
    run,
    endsTurn,
    describe: (a) => `Echoing ${a.msg}`
  })

describe('runApiAgent', () => {
  it('streams a plain reply', async () => {
    const { factory } = fakeSteps([{ text: ['Hel', 'lo'] }])
    const o = options()
    const res = await runApiAgent(o, factory)
    expect(o.out.join('')).toBe('Hello')
    expect(res).toEqual({ endedByTool: false, truncated: false })
  })

  it('runs tools, feeds results back, and joins steps with a blank line', async () => {
    const run = vi.fn(async (a: { msg: string }) => `echo ${a.msg}`)
    const onActivity = vi.fn()
    const { factory, params } = fakeSteps([
      {
        text: ['Let me check.'],
        content: [{ type: 'text', text: 'Let me check.' }, toolUse('t1', 'echo', { msg: 'x' })],
        stop: 'tool_use'
      },
      { text: ['Done.'] }
    ])
    const o = options({ tools: [echoTool(run)], onActivity })
    await runApiAgent(o, factory)
    expect(run).toHaveBeenCalledWith({ msg: 'x' })
    expect(onActivity).toHaveBeenCalledWith('Echoing x')
    expect(o.out.join('')).toBe('Let me check.\n\nDone.')
    const last = params[1].messages.at(-1)!
    expect(last).toMatchObject({
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 't1', content: 'echo x' }]
    })
  })

  it('stops after a turn-ending tool without another request', async () => {
    const { factory, params } = fakeSteps([
      { content: [toolUse('t1', 'echo', { msg: 'x' })], stop: 'tool_use' },
      { text: ['should not run'] }
    ])
    const res = await runApiAgent(options({ tools: [echoTool(undefined, true)] }), factory)
    expect(res.endedByTool).toBe(true)
    expect(params).toHaveLength(1)
  })

  it('returns an error result for invalid tool input instead of running the tool', async () => {
    const run = vi.fn(async () => 'ran')
    const { factory, params } = fakeSteps([
      { content: [toolUse('t1', 'echo', { msg: 42 })], stop: 'tool_use' },
      { text: ['ok'] }
    ])
    await runApiAgent(options({ tools: [echoTool(run)] }), factory)
    expect(run).not.toHaveBeenCalled()
    expect(params[1].messages.at(-1)).toMatchObject({
      content: [{ type: 'tool_result', is_error: true, tool_use_id: 't1' }]
    })
  })

  it('takes back text streamed by a step that is retried', async () => {
    const { factory, params } = fakeSteps([
      { text: ['Partial ans'], fail: new Error('connection dropped') },
      { text: ['Full answer.'] }
    ])
    let reply = ''
    const o = options({
      onText: (t) => (reply += t),
      onStepReset: (discarded) => (reply = reply.slice(0, reply.length - discarded.length))
    })
    await runApiAgent(o, factory)
    expect(params).toHaveLength(2)
    expect(reply).toBe('Full answer.')
  })

  it('gives up after repeated failures', async () => {
    const fail = new Error('connection dropped')
    const { factory } = fakeSteps([{ fail }, { fail }, { fail }, { text: ['never'] }])
    await expect(runApiAgent(options(), factory)).rejects.toThrow('connection dropped')
  })

  it('continues a paused turn by sending it back', async () => {
    const paused = [{ type: 'text', text: 'Searching…' }]
    const { factory, params } = fakeSteps([
      { content: paused, stop: 'pause_turn' },
      { text: ['Found it.'] }
    ])
    await runApiAgent(options(), factory)
    expect(params[1].messages.at(-1)).toEqual({ role: 'assistant', content: paused })
  })

  it('reports a reply cut off at max_tokens, and fails a cut-off tool call', async () => {
    const cut = fakeSteps([{ text: ['A long rep'], stop: 'max_tokens' }])
    expect(await runApiAgent(options(), cut.factory)).toEqual({
      endedByTool: false,
      truncated: true
    })
    const cutTool = fakeSteps([
      { content: [toolUse('t1', 'echo', { msg: 'x' })], stop: 'max_tokens' }
    ])
    await expect(runApiAgent(options({ tools: [echoTool()] }), cutTool.factory)).rejects.toThrow(
      /cut off/
    )
  })

  it('fails on refusal', async () => {
    const { factory } = fakeSteps([{ content: [], stop: 'refusal' }])
    await expect(runApiAgent(options(), factory)).rejects.toThrow(/declined/)
  })

  it('does not retry after a cancel', async () => {
    const controller = new AbortController()
    controller.abort()
    const { factory, params } = fakeSteps([{ fail: new Error('aborted') }, { text: ['no'] }])
    await expect(runApiAgent(options({ signal: controller.signal }), factory)).rejects.toThrow(
      'aborted'
    )
    expect(params).toHaveLength(1)
  })

  it('only runs tool calls made after a fallback, and echoes the trimmed turn', async () => {
    const run = vi.fn(async (a: { msg: string }) => `echo ${a.msg}`)
    const content = [
      { type: 'thinking', thinking: '', signature: 's' },
      { type: 'text', text: 'Partial' },
      toolUse('declined', 'echo', { msg: 'before' }),
      { type: 'fallback', from: { model: 'a' }, to: { model: 'b' }, trigger: {} },
      toolUse('t2', 'echo', { msg: 'after' })
    ]
    const { factory, params } = fakeSteps([{ content, stop: 'tool_use' }, { text: ['ok'] }])
    await runApiAgent(options({ tools: [echoTool(run)] }), factory)
    expect(run).toHaveBeenCalledTimes(1)
    expect(run).toHaveBeenCalledWith({ msg: 'after' })
    const echoed = params[1].messages.at(-2)!.content as { type: string }[]
    expect(echoed.map((b) => b.type)).toEqual(['text', 'fallback', 'tool_use'])
    expect(params[1].messages.at(-1)).toMatchObject({ content: [{ tool_use_id: 't2' }] })
  })
})

describe('prepareTurn', () => {
  const b = (x: unknown): Block => x as Block

  it('leaves a turn without a fallback unchanged', () => {
    const content = [b({ type: 'thinking' }), b(toolUse('a', 'x', {}))]
    expect(prepareTurn(content)).toEqual({ echo: content, toolUses: [content[1]] })
  })

  it('keeps paired server-tool blocks before the boundary and drops unpaired ones', () => {
    const content = [
      b({ type: 'server_tool_use', id: 's1', name: 'web_search', input: {} }),
      b({ type: 'web_search_tool_result', tool_use_id: 's1', content: [] }),
      b({ type: 'server_tool_use', id: 's2', name: 'web_search', input: {} }),
      b({ type: 'redacted_thinking', data: 'x' }),
      b({ type: 'fallback' }),
      b({ type: 'thinking' })
    ]
    const { echo } = prepareTurn(content)
    expect(echo.map((x) => x.type)).toEqual([
      'server_tool_use',
      'web_search_tool_result',
      'fallback',
      'thinking'
    ])
  })

  it('uses the last fallback block as the boundary', () => {
    const content = [
      b({ type: 'text', text: '1' }),
      b({ type: 'fallback' }),
      b(toolUse('a', 'x', {})),
      b({ type: 'fallback' }),
      b(toolUse('b', 'x', {}))
    ]
    const { echo, toolUses } = prepareTurn(content)
    expect(toolUses.map((t) => t.id)).toEqual(['b'])
    expect(echo.map((x) => x.type)).toEqual(['text', 'fallback', 'tool_use'])
  })
})

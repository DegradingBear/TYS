import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { runClaudeCodeAgent, type AgentSdk, type ClaudeCodeRunOptions } from './claudeCodeAgent'
import { defineTool } from './types'

type Handler = (args: unknown) => Promise<{ content: { text: string }[]; isError?: boolean }>
type Hook = () => Promise<{ continue?: boolean }>

/** What a scripted fake CLI can do: call a tool, run the PostToolUse hook, check for an interrupt. */
interface FakeCli {
  callTool: (
    name: string,
    args: unknown
  ) => Promise<{ content: { text: string }[]; isError?: boolean }>
  postToolUse: () => Promise<{ continue?: boolean }>
  interrupted: () => boolean
  options: Record<string, unknown>
}

/** A fake Agent SDK whose query() yields what `script` yields. */
function fakeSdk(script: (cli: FakeCli) => AsyncGenerator<unknown>): {
  sdk: AgentSdk
  interrupt: ReturnType<typeof vi.fn>
} {
  const handlers = new Map<string, Handler>()
  const interrupt = vi.fn(async () => undefined)
  const sdk = {
    tool: (name: string, _d: string, _s: unknown, handler: Handler) => ({ name, handler }),
    createSdkMcpServer: (o: { tools: { name: string; handler: Handler }[] }) => {
      for (const t of o.tools) handlers.set(t.name, t.handler)
      return { type: 'sdk' }
    },
    query: ({ options }: { options: Record<string, unknown> }) => {
      const hooks = options.hooks as { PostToolUse: { hooks: Hook[] }[] }
      const cli: FakeCli = {
        callTool: (name, args) => handlers.get(name)!(args),
        postToolUse: () => hooks.PostToolUse[0].hooks[0](),
        interrupted: () => interrupt.mock.calls.length > 0,
        options
      }
      const gen = script(cli)
      return Object.assign(gen, { interrupt })
    }
  }
  // The fake implements only what runClaudeCodeAgent calls.
  return { sdk: sdk as unknown as AgentSdk, interrupt }
}

const text = (t: string): unknown => ({
  type: 'stream_event',
  parent_tool_use_id: null,
  event: { type: 'content_block_delta', delta: { type: 'text_delta', text: t } }
})
const start = (): unknown => ({
  type: 'stream_event',
  parent_tool_use_id: null,
  event: { type: 'message_start' }
})
const result = (extra: Record<string, unknown> = {}): unknown => ({
  type: 'result',
  subtype: 'success',
  is_error: false,
  session_id: 'sess',
  stop_reason: 'end_turn',
  ...extra
})

function options(
  extra: Partial<ClaudeCodeRunOptions> = {}
): ClaudeCodeRunOptions & { out: string[] } {
  const out: string[] = []
  return {
    provider: 'claude-code',
    task: 'tutor',
    system: 'sys',
    history: [{ role: 'user', content: 'hi' }],
    tools: [],
    web: false,
    effort: 'low',
    signal: new AbortController().signal,
    onText: (t) => out.push(t),
    claudePath: null,
    workDir: mkdtempSync(join(tmpdir(), 'tyss-agent-')),
    ...extra,
    out
  }
}

const askTool = defineTool({
  name: 'ask',
  description: 'ask the learner',
  shape: { q: z.string() },
  run: () => 'shown',
  endsTurn: true
})

describe('runClaudeCodeAgent', () => {
  it('streams text, joins steps, and returns the session when persisted', async () => {
    const { sdk } = fakeSdk(async function* () {
      yield start()
      yield text('One.')
      yield start()
      yield text('Two.')
      yield result()
    })
    const o = options({ claudeSession: { persist: true } })
    const res = await runClaudeCodeAgent(o, sdk)
    expect(o.out.join('')).toBe('One.\n\nTwo.')
    expect(res).toEqual({ endedByTool: false, truncated: false, sessionId: 'sess' })
  })

  it('only offers the app tools (plus web when asked) and denies everything else', async () => {
    let seen: Record<string, unknown> = {}
    const { sdk } = fakeSdk(async function* (cli) {
      seen = cli.options
      yield result()
    })
    await runClaudeCodeAgent(options({ tools: [askTool], web: true }), sdk)
    expect(seen.tools).toEqual(['WebSearch', 'WebFetch'])
    expect(seen.allowedTools).toEqual(['mcp__app__ask', 'WebSearch', 'WebFetch'])
    expect(seen.permissionMode).toBe('dontAsk')
    expect(seen.settingSources).toEqual([])
    // Keeps the user's claude.ai connectors (and their tool definitions) out of the request.
    expect(seen.strictMcpConfig).toBe(true)
  })

  it('ends the turn after a turn-ending tool via the PostToolUse hook', async () => {
    let hookOutput: unknown
    const { sdk, interrupt } = fakeSdk(async function* (cli) {
      yield start()
      await cli.callTool('ask', { q: 'level?' })
      hookOutput = await cli.postToolUse()
      yield result({ subtype: 'error_during_execution', is_error: true })
    })
    const res = await runClaudeCodeAgent(options({ tools: [askTool] }), sdk)
    expect(hookOutput).toMatchObject({ continue: false })
    expect(res.endedByTool).toBe(true)
    expect(interrupt).not.toHaveBeenCalled()
  })

  it('interrupts if the CLI starts another step anyway, and treats that as a normal end', async () => {
    const { sdk, interrupt } = fakeSdk(async function* (cli) {
      yield start()
      await cli.callTool('ask', { q: 'level?' })
      yield start()
      if (cli.interrupted()) throw new Error('Request was aborted')
      yield text('should not get here')
    })
    const o = options({ tools: [askTool] })
    const res = await runClaudeCodeAgent(o, sdk)
    expect(interrupt).toHaveBeenCalledTimes(1)
    expect(res.endedByTool).toBe(true)
    expect(o.out).toEqual([])
  })

  it('reports a real failure even after a non-ending tool', async () => {
    const plain = defineTool({ name: 'look', description: '', shape: {}, run: () => 'ok' })
    const { sdk } = fakeSdk(async function* (cli) {
      yield start()
      await cli.callTool('look', {})
      throw new Error('auth failed')
    })
    await expect(runClaudeCodeAgent(options({ tools: [plain] }), sdk)).rejects.toThrow(
      'auth failed'
    )
  })

  it('reports a cancel by the caller as an error and removes its abort listener', async () => {
    const controller = new AbortController()
    const remove = vi.spyOn(controller.signal, 'removeEventListener')
    const { sdk } = fakeSdk(async function* (cli) {
      yield start()
      await cli.callTool('ask', { q: 'x' })
      controller.abort()
      throw new Error('aborted')
    })
    await expect(
      runClaudeCodeAgent(options({ tools: [askTool], signal: controller.signal }), sdk)
    ).rejects.toThrow('aborted')
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function))
  })

  it('takes back text streamed before an API retry', async () => {
    const { sdk } = fakeSdk(async function* () {
      yield start()
      yield text('Partial ans')
      yield { type: 'system', subtype: 'api_retry' }
      yield start()
      yield text('Full answer.')
      yield result()
    })
    let reply = ''
    await runClaudeCodeAgent(
      options({
        onText: (t) => (reply += t),
        onStepReset: (d) => (reply = reply.slice(0, reply.length - d.length))
      }),
      sdk
    )
    expect(reply).toBe('Full answer.')
  })

  it('flags a reply cut off at max_tokens', async () => {
    const { sdk } = fakeSdk(async function* () {
      yield text('long')
      yield result({ stop_reason: 'max_tokens' })
    })
    expect((await runClaudeCodeAgent(options(), sdk)).truncated).toBe(true)
  })

  it('returns tool input errors to the model without running the tool', async () => {
    const run = vi.fn(() => 'ran')
    const t = defineTool({ name: 't', description: '', shape: { n: z.number() }, run })
    let out: unknown
    const { sdk } = fakeSdk(async function* (cli) {
      out = await cli.callTool('t', { n: 'nope' })
      yield result()
    })
    await runClaudeCodeAgent(options({ tools: [t] }), sdk)
    expect(run).not.toHaveBeenCalled()
    expect(out).toMatchObject({ isError: true })
  })

  it('maps run errors to an error result and failed max-turns to an error', async () => {
    const boom = defineTool({
      name: 'b',
      description: '',
      shape: {},
      run: () => {
        throw new Error('nope')
      }
    })
    let out: unknown
    const { sdk } = fakeSdk(async function* (cli) {
      out = await cli.callTool('b', {})
      yield result({ subtype: 'error_max_turns', is_error: true })
    })
    await expect(runClaudeCodeAgent(options({ tools: [boom] }), sdk)).rejects.toThrow(
      /too many steps/
    )
    expect(out).toMatchObject({ isError: true, content: [{ text: 'nope' }] })
  })
})

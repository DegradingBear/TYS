import { mkdirSync } from 'fs'
import type * as AgentSdkModule from '@anthropic-ai/claude-agent-sdk'
import { transcriptPrompt } from './transcript'
import {
  DEFAULT_MAX_STEPS,
  describeWebTool,
  type AgentTool,
  type RunAgentOptions,
  type RunAgentResult
} from './types'

const SERVER = 'app'

/** The parts of the Agent SDK this uses; the default loads the real (ESM-only) module. */
export type AgentSdk = Pick<typeof AgentSdkModule, 'query' | 'createSdkMcpServer' | 'tool'>

export interface ClaudeCodeRunOptions extends RunAgentOptions {
  claudePath: string | null
  /** App-owned working directory (sessions are stored per directory). */
  workDir: string
}

/**
 * Runs one agent turn through the user's local Claude Code (Agent SDK), with the app's
 * tools served from an in-process MCP server. Only those tools (plus WebSearch/WebFetch
 * when `web` is on) are available: no shell, no file access, no user settings or CLAUDE.md.
 *
 * A tool with `endsTurn` stops the turn right after it runs: a PostToolUse hook returns
 * `continue: false`. If the CLI ignores that and starts another model step anyway, the
 * query is interrupted at that step's start.
 */
export async function runClaudeCodeAgent(
  opts: ClaudeCodeRunOptions,
  sdk?: AgentSdk
): Promise<RunAgentResult> {
  const { query, createSdkMcpServer, tool } =
    sdk ?? (await import('@anthropic-ai/claude-agent-sdk'))
  mkdirSync(opts.workDir, { recursive: true })

  const abortController = new AbortController()
  const forwardAbort = (): void => abortController.abort()
  if (opts.signal.aborted) abortController.abort()
  else opts.signal.addEventListener('abort', forwardAbort, { once: true })

  let endRequested = false
  const server = createSdkMcpServer({
    name: SERVER,
    version: '1.0.0',
    tools: opts.tools.map((t) =>
      tool(t.name, t.description, t.shape, async (args) => {
        const result = await runTool(t, args, opts.onActivity)
        if (t.endsTurn && !result.isError) endRequested = true
        return result
      })
    )
  })
  const builtIn = opts.web ? ['WebSearch', 'WebFetch'] : []
  const resumeId = opts.claudeSession?.resumeId

  const q = query({
    prompt: resumeId
      ? opts.history[opts.history.length - 1].content
      : transcriptPrompt(opts.history),
    options: {
      systemPrompt: opts.system,
      tools: builtIn,
      mcpServers: { [SERVER]: server },
      // Pre-approve exactly these tools; anything else is denied without asking.
      allowedTools: [...opts.tools.map((t) => `mcp__${SERVER}__${t.name}`), ...builtIn],
      permissionMode: 'dontAsk',
      settingSources: [],
      // Only the app's own MCP server: otherwise the CLI also loads the user's claude.ai
      // connectors (Gmail, Docs, ...), sending tens of thousands of tokens of unusable tool
      // definitions and server instructions on every step.
      strictMcpConfig: true,
      hooks: {
        PostToolUse: [
          {
            hooks: [
              async () =>
                endRequested ? { continue: false, stopReason: 'Waiting for the learner.' } : {}
            ]
          }
        ]
      },
      maxTurns: opts.maxSteps ?? DEFAULT_MAX_STEPS,
      effort: opts.effort,
      includePartialMessages: true,
      resume: resumeId,
      persistSession: opts.claudeSession?.persist ?? false,
      cwd: opts.workDir,
      abortController,
      ...(opts.claudePath ? { pathToClaudeCodeExecutable: opts.claudePath } : {}),
      env: { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: 'tyss/1.0.0' }
    }
  })

  let sessionId: string | undefined
  let truncated = false
  let interrupted = false
  let wroteText = false
  let stepText = ''
  const ended = (): RunAgentResult => ({
    endedByTool: true,
    truncated: false,
    sessionId: opts.claudeSession?.persist ? sessionId : undefined
  })

  try {
    for await (const msg of q) {
      if (msg.type === 'stream_event' && msg.parent_tool_use_id === null) {
        const ev = msg.event
        if (ev.type === 'message_start') {
          // The turn should have stopped after a turn-ending tool; stop it ourselves.
          if (endRequested && !interrupted) {
            interrupted = true
            void q.interrupt().catch(() => undefined)
          }
          if (stepText) wroteText = true
          stepText = ''
        } else if (
          ev.type === 'content_block_delta' &&
          ev.delta.type === 'text_delta' &&
          !endRequested
        ) {
          const text = !stepText && wroteText ? `\n\n${ev.delta.text}` : ev.delta.text
          stepText += text
          opts.onText(text)
        }
      } else if (msg.type === 'system' && msg.subtype === 'api_retry') {
        // The CLI re-sends the step: what it streamed so far is void.
        if (stepText) opts.onStepReset?.(stepText)
        stepText = ''
      } else if (msg.type === 'assistant' && msg.parent_tool_use_id === null) {
        for (const block of msg.message.content) {
          if (
            block.type === 'tool_use' &&
            (block.name === 'WebSearch' || block.name === 'WebFetch')
          ) {
            opts.onActivity?.(
              describeWebTool(block.name === 'WebSearch' ? 'search' : 'fetch', block.input)
            )
          }
        }
      } else if (msg.type === 'result') {
        sessionId = msg.session_id
        // Stopped by the hook (or our interrupt) after a turn-ending tool: a normal end.
        if (endRequested) return ended()
        if (msg.subtype === 'error_max_turns') {
          throw new Error('Stopped: the request took too many steps.')
        }
        if (msg.subtype !== 'success')
          throw new Error(`Claude Code stopped early (${msg.subtype}).`)
        if (msg.is_error) throw new Error(msg.result || 'Claude Code returned an error.')
        truncated = msg.stop_reason === 'max_tokens'
      }
    }
  } catch (err) {
    // A cancel by the caller is reported as-is; our own interrupt after a turn-ending
    // tool is a normal end; anything else is a real failure.
    if (!opts.signal.aborted && endRequested && interrupted) return ended()
    throw err
  } finally {
    opts.signal.removeEventListener('abort', forwardAbort)
  }
  if (endRequested) return ended()
  return {
    endedByTool: false,
    truncated,
    sessionId: opts.claudeSession?.persist ? sessionId : undefined
  }
}

async function runTool(
  t: AgentTool,
  args: unknown,
  onActivity: RunAgentOptions['onActivity']
): Promise<{ content: { type: 'text'; text: string }[]; isError?: boolean }> {
  const call = t.prepare(args)
  if (!call.ok) return { content: [{ type: 'text', text: call.error }], isError: true }
  onActivity?.(call.label)
  try {
    return { content: [{ type: 'text', text: await call.run() }] }
  } catch (err) {
    return {
      content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }],
      isError: true
    }
  }
}

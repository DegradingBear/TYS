import { app } from 'electron'
import { mkdirSync } from 'fs'
import { join } from 'path'
import { transcriptPrompt } from './transcript'
import { DEFAULT_MAX_STEPS, type RunAgentOptions, type RunAgentResult } from './types'

const SERVER = 'app'

/**
 * Runs one agent turn through the user's local Claude Code (Agent SDK), with the app's
 * tools served from an in-process MCP server. Only those tools (plus WebSearch/WebFetch
 * when `web` is on) are available: no shell, no file access, no user settings or CLAUDE.md.
 */
export async function runClaudeCodeAgent(
  opts: RunAgentOptions & { claudePath: string | null }
): Promise<RunAgentResult> {
  // The Agent SDK is ESM-only; load it lazily from the CommonJS main bundle.
  const { query, createSdkMcpServer, tool } = await import('@anthropic-ai/claude-agent-sdk')

  // Sessions are stored per working directory, so use a fixed, app-owned one.
  const cwd = join(app.getPath('userData'), 'claude-code')
  mkdirSync(cwd, { recursive: true })

  const abortController = new AbortController()
  if (opts.signal.aborted) abortController.abort()
  opts.signal.addEventListener('abort', () => abortController.abort(), { once: true })

  let endRequested = false
  const server = createSdkMcpServer({
    name: SERVER,
    version: '1.0.0',
    tools: opts.tools.map((t) =>
      tool(t.name, t.description, t.shape, async (args) => {
        opts.onActivity?.(t.describe?.(args) ?? `Using ${t.name}`)
        try {
          const text = await t.run(args)
          if (t.endsTurn) endRequested = true
          return { content: [{ type: 'text' as const, text }] }
        } catch (err) {
          return {
            content: [
              { type: 'text' as const, text: err instanceof Error ? err.message : String(err) }
            ],
            isError: true
          }
        }
      })
    )
  })
  const builtIn = opts.web ? ['WebSearch', 'WebFetch'] : []

  const resumeId = opts.claudeSession?.resumeId
  const prompt = resumeId
    ? opts.history[opts.history.length - 1].content
    : transcriptPrompt(opts.history)

  const q = query({
    prompt,
    options: {
      systemPrompt: opts.system,
      tools: builtIn,
      mcpServers: { [SERVER]: server },
      // Pre-approve exactly these tools; anything else is denied without asking.
      allowedTools: [...opts.tools.map((t) => `mcp__${SERVER}__${t.name}`), ...builtIn],
      permissionMode: 'dontAsk',
      settingSources: [],
      maxTurns: opts.maxSteps ?? DEFAULT_MAX_STEPS,
      effort: opts.effort,
      includePartialMessages: true,
      resume: resumeId,
      persistSession: opts.claudeSession?.persist ?? false,
      cwd,
      abortController,
      ...(opts.claudePath ? { pathToClaudeCodeExecutable: opts.claudePath } : {}),
      env: { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: 'tyss/1.0.0' }
    }
  })

  let sessionId: string | undefined
  let wroteText = false
  let stepHasText = false
  try {
    for await (const msg of q) {
      if (msg.type === 'stream_event' && msg.parent_tool_use_id === null) {
        const ev = msg.event
        if (ev.type === 'message_start') {
          // A tool that waits for the learner was called: don't let the model carry on.
          if (endRequested) {
            abortController.abort()
            break
          }
          stepHasText = false
        } else if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
          if (!stepHasText && wroteText) opts.onText('\n\n')
          stepHasText = wroteText = true
          opts.onText(ev.delta.text)
        }
      } else if (msg.type === 'assistant' && msg.parent_tool_use_id === null) {
        for (const block of msg.message.content) {
          if (
            block.type === 'tool_use' &&
            (block.name === 'WebSearch' || block.name === 'WebFetch')
          ) {
            const input = block.input as { query?: string; url?: string }
            opts.onActivity?.(
              block.name === 'WebSearch'
                ? `Searching the web: ${input.query ?? ''}`.trim()
                : `Reading ${input.url ?? 'a web page'}`
            )
          }
        }
      } else if (msg.type === 'result') {
        sessionId = msg.session_id
        if (msg.subtype === 'error_max_turns') {
          throw new Error('Stopped: the request took too many steps.')
        }
        if (msg.subtype !== 'success')
          throw new Error(`Claude Code stopped early (${msg.subtype}).`)
        if (msg.is_error) throw new Error(msg.result || 'Claude Code returned an error.')
      }
    }
  } catch (err) {
    // We stopped it ourselves after a turn-ending tool: that's a normal end.
    if (endRequested && !opts.signal.aborted) return { endedByTool: true }
    throw err
  }
  return {
    endedByTool: endRequested,
    sessionId: opts.claudeSession?.persist ? sessionId : undefined
  }
}

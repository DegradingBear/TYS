import { app } from 'electron'
import { mkdirSync } from 'fs'
import { join } from 'path'
import type { ProviderCall } from './apiProvider'
import { transcriptPrompt } from './prompt'

/**
 * Streams a tutor reply through the user's local Claude Code install (Agent SDK), using
 * whatever login that install has. Returns the session id so the next turn can resume it.
 */
export async function streamFromClaudeCode(
  call: ProviderCall & { sessionId?: string; claudePath: string | null }
): Promise<{ sessionId?: string }> {
  // The Agent SDK is ESM-only; load it lazily from the CommonJS main bundle.
  const { query } = await import('@anthropic-ai/claude-agent-sdk')

  // Sessions are stored per working directory, so use a fixed, app-owned one. This also
  // keeps Claude Code from picking up the user's project files or CLAUDE.md.
  const cwd = join(app.getPath('userData'), 'claude-code')
  mkdirSync(cwd, { recursive: true })

  const abortController = new AbortController()
  if (call.signal.aborted) abortController.abort()
  call.signal.addEventListener('abort', () => abortController.abort(), { once: true })

  // A resumed session already holds the earlier turns; a new one gets them as a transcript.
  const prompt = call.sessionId
    ? call.history[call.history.length - 1].content
    : transcriptPrompt(call.history)

  const q = query({
    prompt,
    options: {
      systemPrompt: call.system,
      // A tutor chat needs no tools: no shell, no file access.
      tools: [],
      // Ignore the user's Claude Code settings, hooks and CLAUDE.md files.
      settingSources: [],
      maxTurns: 1,
      includePartialMessages: true,
      resume: call.sessionId,
      cwd,
      abortController,
      ...(call.claudePath ? { pathToClaudeCodeExecutable: call.claudePath } : {}),
      env: { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: 'tyss/1.0.0' }
    }
  })

  let sessionId: string | undefined
  for await (const msg of q) {
    if (msg.type === 'stream_event' && msg.parent_tool_use_id === null) {
      const ev = msg.event
      if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
        call.onText(ev.delta.text)
      }
    } else if (msg.type === 'result') {
      sessionId = msg.session_id
      if (msg.subtype !== 'success') {
        throw new Error(`Claude Code stopped early (${msg.subtype}).`)
      }
      if (msg.is_error) {
        throw new Error(msg.result || 'Claude Code returned an error.')
      }
    }
  }
  return { sessionId }
}

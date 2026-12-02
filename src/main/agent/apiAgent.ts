import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { API_MODEL } from '../../shared/chat'
import { DEFAULT_MAX_STEPS, type RunAgentOptions, type RunAgentResult } from './types'

type BetaMessageParam = Anthropic.Beta.BetaMessageParam
type BetaToolUnion = Anthropic.Beta.BetaToolUnion
type BetaToolResultBlockParam = Anthropic.Beta.BetaToolResultBlockParam

/**
 * Runs one agent turn on the Claude API: a streaming tool loop (client tools run here;
 * web search/fetch run on Anthropic's servers) until the model ends its turn, a tool that
 * waits for the learner is called, or the step limit is hit.
 */
export async function runApiAgent(
  opts: RunAgentOptions & { apiKey?: string }
): Promise<RunAgentResult> {
  let client: Anthropic
  try {
    // With no saved key, the SDK falls back to ANTHROPIC_API_KEY / an `ant auth login` profile.
    client = opts.apiKey ? new Anthropic({ apiKey: opts.apiKey }) : new Anthropic()
  } catch {
    throw new Error('No API key set. Add one in Settings.')
  }

  const tools: BetaToolUnion[] = opts.tools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: jsonSchema(t.shape),
    // Stream large tool inputs (e.g. a whole lesson plan) as they are generated;
    // inputs are validated against the schema below before running.
    eager_input_streaming: true
  }))
  if (opts.web) {
    tools.push(
      { type: 'web_search_20260209', name: 'web_search', max_uses: 25 },
      { type: 'web_fetch_20260209', name: 'web_fetch', max_uses: 25 }
    )
  }

  const messages: BetaMessageParam[] = opts.history.map((t) => ({
    role: t.role,
    content: t.content
  }))
  let wroteText = false
  let retries = 0

  try {
    for (let step = 0; step < (opts.maxSteps ?? DEFAULT_MAX_STEPS); step++) {
      let stepHasText = false
      const stream = client.beta.messages.stream(
        {
          model: API_MODEL,
          max_tokens: 64000,
          // On a safety decline, the API re-runs the request on a suitable fallback model.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          output_config: { effort: opts.effort },
          // Cache the tools + system prompt, and the growing conversation within the loop.
          cache_control: { type: 'ephemeral' },
          system: [{ type: 'text', text: opts.system, cache_control: { type: 'ephemeral' } }],
          tools,
          messages
        },
        { signal: opts.signal }
      )
      stream.on('text', (text) => {
        if (!stepHasText && wroteText) opts.onText('\n\n')
        stepHasText = wroteText = true
        opts.onText(text)
      })
      stream.on('contentBlock', (block) => {
        if (block.type === 'server_tool_use') opts.onActivity?.(describeServerTool(block))
      })

      let message: Anthropic.Beta.BetaMessage
      try {
        message = await stream.finalMessage()
        retries = 0
      } catch (err) {
        // Re-issue the step for an unparseable streamed tool input or a dropped
        // connection (not API errors), a couple of times.
        if (err instanceof Anthropic.APIError || opts.signal.aborted || retries++ >= 2) throw err
        continue
      }

      if (message.stop_reason === 'refusal') {
        throw new Error('The model declined to continue with this request.')
      }
      // A long server-tool turn paused: send it back so the server continues it.
      if (message.stop_reason === 'pause_turn') {
        messages.push({ role: 'assistant', content: message.content })
        continue
      }
      const toolUses = message.content.filter(
        (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use'
      )
      if (!toolUses.length) return { endedByTool: false }
      if (message.stop_reason === 'max_tokens') {
        throw new Error('The reply was cut off while calling a tool.')
      }

      messages.push({ role: 'assistant', content: message.content })
      const results: BetaToolResultBlockParam[] = []
      let ended = false
      for (const use of toolUses) {
        const tool = opts.tools.find((t) => t.name === use.name)
        if (!tool) {
          results.push(errorResult(use.id, `Unknown tool "${use.name}".`))
          continue
        }
        const parsed = z.object(tool.shape).safeParse(use.input ?? {})
        if (!parsed.success) {
          results.push(errorResult(use.id, `Invalid input: ${parsed.error.message}`))
          continue
        }
        opts.onActivity?.(tool.describe?.(parsed.data) ?? `Using ${tool.name}`)
        try {
          const content = await tool.run(parsed.data)
          results.push({ type: 'tool_result', tool_use_id: use.id, content })
          if (tool.endsTurn) ended = true
        } catch (err) {
          results.push(errorResult(use.id, err instanceof Error ? err.message : String(err)))
        }
      }
      // The learner has to respond before the model continues.
      if (ended) return { endedByTool: true }
      messages.push({ role: 'user', content: results })
    }
    throw new Error('Stopped: the request took too many steps.')
  } catch (err) {
    throw friendlyError(err, !!opts.apiKey)
  }
}

function jsonSchema(shape: z.ZodRawShape): Anthropic.Beta.BetaTool.InputSchema {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(z.object(shape)) as Record<
    string,
    unknown
  >
  return schema as Anthropic.Beta.BetaTool.InputSchema
}

function errorResult(id: string, content: string): BetaToolResultBlockParam {
  return { type: 'tool_result', tool_use_id: id, content, is_error: true }
}

function describeServerTool(block: Anthropic.Beta.BetaServerToolUseBlock): string {
  const input = (block.input ?? {}) as { query?: string; url?: string }
  if (block.name === 'web_search') return `Searching the web: ${input.query ?? ''}`.trim()
  if (block.name === 'web_fetch') return `Reading ${input.url ?? 'a web page'}`
  return `Using ${block.name}`
}

export function friendlyError(err: unknown, hadSavedKey: boolean): Error {
  if (err instanceof Anthropic.APIUserAbortError) return err
  // No saved key and nothing in the environment: the SDK fails before sending anything.
  if (
    !hadSavedKey &&
    err instanceof Anthropic.AnthropicError &&
    !(err instanceof Anthropic.APIError)
  ) {
    return new Error('No API key set. Add one in Settings (gear icon).')
  }
  if (err instanceof Anthropic.AuthenticationError) {
    return new Error('The API key was rejected. Check it in Settings.')
  }
  if (err instanceof Anthropic.PermissionDeniedError) {
    return new Error('This API key does not have access to the model.')
  }
  if (err instanceof Anthropic.RateLimitError) {
    return new Error('Rate limited by the API. Wait a moment and try again.')
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return new Error('Could not reach the Claude API. Check your internet connection.')
  }
  if (err instanceof Anthropic.APIError) {
    return new Error(`API error${err.status ? ` ${err.status}` : ''}: ${err.message}`)
  }
  return err instanceof Error ? err : new Error(String(err))
}

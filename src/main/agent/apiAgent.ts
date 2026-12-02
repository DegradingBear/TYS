import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { API_MODEL } from '../../shared/chat'
import { prepareTurn } from './fallback'
import {
  DEFAULT_MAX_STEPS,
  describeWebTool,
  type AgentTool,
  type RunAgentOptions,
  type RunAgentResult
} from './types'

type BetaMessage = Anthropic.Beta.BetaMessage
type BetaContentBlock = Anthropic.Beta.BetaContentBlock
type BetaMessageParam = Anthropic.Beta.BetaMessageParam
type BetaToolUnion = Anthropic.Beta.BetaToolUnion
type BetaToolResultBlockParam = Anthropic.Beta.BetaToolResultBlockParam
export type StepParams = Anthropic.Beta.Messages.MessageCreateParamsStreaming

/** One streamed model step, reduced to what the loop needs (so tests can fake it). */
export interface StepStream {
  onText: (cb: (text: string) => void) => void
  onContentBlock: (cb: (block: BetaContentBlock) => void) => void
  finalMessage: () => Promise<BetaMessage>
}

/** Starts one streamed step. The default uses the Anthropic SDK; tests pass a fake. */
export type StepStreamFactory = (params: StepParams, signal: AbortSignal) => StepStream

/** How many times one step is re-sent after a dropped connection or unparseable stream. */
const MAX_STEP_RETRIES = 2

/** The default step factory: a real Anthropic client (saved key, else env/profile). */
export function anthropicSteps(apiKey: string | undefined): StepStreamFactory {
  let client: Anthropic
  try {
    client = apiKey ? new Anthropic({ apiKey }) : new Anthropic()
  } catch {
    throw new Error('No API key set. Add one in Settings.')
  }
  return (params, signal) => {
    const stream = client.beta.messages.stream(params, { signal })
    return {
      onText: (cb) => void stream.on('text', cb),
      onContentBlock: (cb) => void stream.on('contentBlock', cb),
      finalMessage: () => stream.finalMessage()
    }
  }
}

/**
 * Runs one agent turn on the Claude API: a streaming tool loop (client tools run here;
 * web search/fetch run on Anthropic's servers) until the model ends its turn, a tool that
 * waits for the learner is called, or the step limit is hit.
 */
export async function runApiAgent(
  opts: RunAgentOptions & { apiKey?: string },
  startStep?: StepStreamFactory
): Promise<RunAgentResult> {
  try {
    return await toolLoop(opts, startStep ?? anthropicSteps(opts.apiKey))
  } catch (err) {
    throw friendlyError(err, !!opts.apiKey)
  }
}

async function toolLoop(
  opts: RunAgentOptions,
  startStep: StepStreamFactory
): Promise<RunAgentResult> {
  const tools = toolDefinitions(opts.tools, opts.web)
  const messages: BetaMessageParam[] = opts.history.map((t) => ({
    role: t.role,
    content: t.content
  }))
  let wroteText = false
  let retries = 0

  for (let step = 0; step < (opts.maxSteps ?? DEFAULT_MAX_STEPS); step++) {
    // Text forwarded during this step, so a retry can take it back (onStepReset).
    let stepText = ''
    const emit = (text: string): void => {
      stepText += text
      opts.onText(text)
    }
    const hadTextBefore = wroteText

    const stream = startStep(stepParams(opts, tools, messages), opts.signal)
    stream.onText((text) => {
      if (!stepText && hadTextBefore) emit('\n\n')
      emit(text)
    })
    stream.onContentBlock((block) => {
      if (block.type === 'server_tool_use') {
        opts.onActivity?.(
          describeWebTool(block.name === 'web_fetch' ? 'fetch' : 'search', block.input)
        )
      }
    })

    let message: BetaMessage
    try {
      message = await stream.finalMessage()
      retries = 0
    } catch (err) {
      // Re-send the step for a dropped connection or an unparseable streamed tool input
      // (never for API errors or a cancel), and take back what it streamed.
      if (
        err instanceof Anthropic.APIError ||
        opts.signal.aborted ||
        retries++ >= MAX_STEP_RETRIES
      ) {
        throw err
      }
      if (stepText) opts.onStepReset?.(stepText)
      step--
      continue
    }
    if (stepText) wroteText = true

    if (message.stop_reason === 'refusal') {
      throw new Error('The model declined to continue with this request.')
    }
    const { echo, toolUses } = prepareTurn(message.content)
    // A long server-tool turn paused: send it back so the server continues it.
    if (message.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content: echo })
      continue
    }
    if (!toolUses.length) {
      return { endedByTool: false, truncated: message.stop_reason === 'max_tokens' }
    }
    if (message.stop_reason === 'max_tokens') {
      throw new Error('The reply was cut off while calling a tool.')
    }

    messages.push({ role: 'assistant', content: echo })
    const { results, ended } = await runTools(opts, toolUses)
    // The learner has to respond before the model continues.
    if (ended) return { endedByTool: true, truncated: false }
    messages.push({ role: 'user', content: results })
  }
  throw new Error('Stopped: the request took too many steps.')
}

function stepParams(
  opts: RunAgentOptions,
  tools: BetaToolUnion[],
  messages: BetaMessageParam[]
): StepParams {
  return {
    model: API_MODEL,
    max_tokens: 64000,
    stream: true,
    // On a safety decline, the API re-runs the request on a suitable fallback model.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: opts.effort },
    // Cache the tools + system prompt, and the growing conversation within the loop.
    cache_control: { type: 'ephemeral' },
    system: [{ type: 'text', text: opts.system, cache_control: { type: 'ephemeral' } }],
    tools,
    // A copy: the loop keeps appending to its own array after this step starts.
    messages: [...messages]
  }
}

function toolDefinitions(tools: AgentTool[], web: boolean): BetaToolUnion[] {
  const defs: BetaToolUnion[] = tools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: jsonSchema(t.shape),
    // Stream large tool inputs (e.g. a whole lesson plan) as they are generated;
    // `prepare` validates each input against the schema before it runs.
    eager_input_streaming: true
  }))
  if (web) {
    defs.push(
      { type: 'web_search_20260209', name: 'web_search', max_uses: 25 },
      { type: 'web_fetch_20260209', name: 'web_fetch', max_uses: 25 }
    )
  }
  return defs
}

async function runTools(
  opts: RunAgentOptions,
  toolUses: Anthropic.Beta.BetaToolUseBlock[]
): Promise<{ results: BetaToolResultBlockParam[]; ended: boolean }> {
  const results: BetaToolResultBlockParam[] = []
  let ended = false
  for (const use of toolUses) {
    const tool = opts.tools.find((t) => t.name === use.name)
    const call = tool
      ? tool.prepare(use.input)
      : ({ ok: false, error: `Unknown tool "${use.name}".` } as const)
    if (!call.ok) {
      results.push(errorResult(use.id, call.error))
      continue
    }
    opts.onActivity?.(call.label)
    try {
      results.push({ type: 'tool_result', tool_use_id: use.id, content: await call.run() })
      if (tool?.endsTurn) ended = true
    } catch (err) {
      results.push(errorResult(use.id, err instanceof Error ? err.message : String(err)))
    }
  }
  return { results, ended }
}

function jsonSchema(shape: z.ZodRawShape): Anthropic.Beta.BetaTool.InputSchema {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(z.object(shape)) as Record<
    string,
    unknown
  >
  return { ...schema, type: 'object' }
}

function errorResult(id: string, content: string): BetaToolResultBlockParam {
  return { type: 'tool_result', tool_use_id: id, content, is_error: true }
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

import Anthropic from '@anthropic-ai/sdk'
import { API_MODEL, type ChatTurn } from '../../shared/chat'

export interface ProviderCall {
  system: string
  history: ChatTurn[]
  signal: AbortSignal
  onText: (text: string) => void
}

/** Streams a tutor reply from the Claude API. */
export async function streamFromApi(call: ProviderCall & { apiKey?: string }): Promise<void> {
  let client: Anthropic
  try {
    // With no saved key, the SDK falls back to ANTHROPIC_API_KEY / an `ant auth login` profile.
    client = call.apiKey ? new Anthropic({ apiKey: call.apiKey }) : new Anthropic()
  } catch {
    throw new Error('No API key set. Add one in the tutor settings.')
  }

  try {
    const stream = client.beta.messages.stream(
      {
        model: API_MODEL,
        max_tokens: 32000,
        // On a safety decline, the API re-runs the request on a suitable fallback model.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        // Tutor chat doesn't need deep reasoning on every turn; medium keeps replies quick.
        output_config: { effort: 'medium' },
        // The lesson lives in the system prompt; cache it so each turn doesn't re-pay for it.
        system: [{ type: 'text', text: call.system, cache_control: { type: 'ephemeral' } }],
        messages: call.history.map((t) => ({ role: t.role, content: t.content }))
      },
      { signal: call.signal }
    )
    stream.on('text', call.onText)
    const message = await stream.finalMessage()
    if (message.stop_reason === 'refusal') {
      throw new Error('The model declined to answer this message.')
    }
  } catch (err) {
    throw toFriendlyError(err, !!call.apiKey)
  }
}

function toFriendlyError(err: unknown, hadSavedKey: boolean): Error {
  if (err instanceof Anthropic.APIUserAbortError) return err
  // No saved key and nothing in the environment: the SDK fails before sending anything.
  if (
    !hadSavedKey &&
    err instanceof Anthropic.AnthropicError &&
    !(err instanceof Anthropic.APIError)
  ) {
    return new Error('No API key set. Add one in the tutor settings (gear icon).')
  }
  if (err instanceof Anthropic.AuthenticationError) {
    return new Error('The API key was rejected. Check it in the tutor settings.')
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

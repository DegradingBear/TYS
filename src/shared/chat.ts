// Types shared by the main process, preload and renderer.

export type ProviderId = 'api' | 'claude-code'

export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
}

export interface ChatRequest {
  requestId: string
  lessonId: string
  /** Conversation to continue, or null to start a new one. */
  chatId: string | null
  /** The new user message, or null to retry the reply to the last one. */
  text: string | null
}

export interface ChatSendResult {
  /** The conversation the reply belongs to (newly created when `chatId` was null). */
  chatId: string
}

export type ChatEvent =
  | { requestId: string; type: 'delta'; text: string }
  /** A step was retried: drop the last `length` characters of the streamed reply. */
  | { requestId: string; type: 'reset'; length: number }
  | { requestId: string; type: 'done' }
  | { requestId: string; type: 'error'; message: string }

export interface SettingsView {
  provider: ProviderId
  /** An API key is saved in the app (encrypted). */
  hasApiKey: boolean
  /** Path of the local `claude` executable, or null if none was found. */
  claudePath: string | null
  apiModel: string
}

export interface SettingsUpdate {
  provider?: ProviderId
  /** A string saves the key; null removes it. */
  apiKey?: string | null
}

export const API_MODEL = 'claude-opus-5-5'
export const API_MODEL_LABEL = 'Claude Opus 5.5'

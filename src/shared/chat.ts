// Types shared by the main process, preload and renderer.

export type ProviderId = 'api' | 'claude-code'

export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
}

export interface LessonContext {
  title: string
  markdown: string
}

export interface ChatRequest {
  requestId: string
  provider: ProviderId
  lesson: LessonContext
  /** Full conversation, ending with the new user message. */
  history: ChatTurn[]
  /**
   * Claude Code only: session to resume. Only pass it when that session has seen every
   * turn in `history` except the last; otherwise the transcript is sent instead.
   */
  claudeSessionId?: string
}

export type ChatEvent =
  | { requestId: string; type: 'delta'; text: string }
  | { requestId: string; type: 'done'; claudeSessionId?: string }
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

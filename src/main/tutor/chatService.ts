import { ipcMain, type WebContents } from 'electron'
import type { ChatEvent, ChatRequest, SettingsUpdate } from '../../shared/chat'
import { findClaudeExecutable, getApiKey, getSettingsView, updateSettings } from '../settings'
import { streamFromApi } from './apiProvider'
import { streamFromClaudeCode } from './claudeCodeProvider'
import { buildTutorSystemPrompt } from './prompt'

const MAX_LESSON_CHARS = 2_000_000
const active = new Map<string, AbortController>()

/** Registers the IPC handlers the preload's `window.api` calls. */
export function registerChatIpc(): void {
  ipcMain.handle('settings:get', () => getSettingsView())
  ipcMain.handle('settings:update', (_e, update: SettingsUpdate) => updateSettings(update))

  ipcMain.handle('chat:send', (e, req: ChatRequest) => {
    validate(req)
    const controller = new AbortController()
    active.set(req.requestId, controller)
    void run(e.sender, req, controller).finally(() => active.delete(req.requestId))
  })

  ipcMain.handle('chat:cancel', (_e, requestId: string) => {
    active.get(requestId)?.abort()
  })
}

async function run(
  sender: WebContents,
  req: ChatRequest,
  controller: AbortController
): Promise<void> {
  const emit = (ev: ChatEvent): void => {
    if (!sender.isDestroyed()) sender.send('chat:event', ev)
  }
  const call = {
    system: buildTutorSystemPrompt(req.lesson),
    history: req.history,
    signal: controller.signal,
    onText: (text: string) => emit({ requestId: req.requestId, type: 'delta', text })
  }

  try {
    if (req.provider === 'claude-code') {
      const { sessionId } = await streamFromClaudeCode({
        ...call,
        sessionId: req.claudeSessionId,
        claudePath: await findClaudeExecutable()
      })
      emit({ requestId: req.requestId, type: 'done', claudeSessionId: sessionId })
    } else {
      await streamFromApi({ ...call, apiKey: getApiKey() })
      emit({ requestId: req.requestId, type: 'done' })
    }
  } catch (err) {
    if (controller.signal.aborted) {
      emit({ requestId: req.requestId, type: 'done' })
      return
    }
    console.error('[chat]', err)
    emit({
      requestId: req.requestId,
      type: 'error',
      message: err instanceof Error ? err.message : String(err)
    })
  }
}

/** The renderer shows untrusted content, so check the request shape before using it. */
function validate(req: ChatRequest): void {
  const ok =
    req &&
    typeof req.requestId === 'string' &&
    (req.provider === 'api' || req.provider === 'claude-code') &&
    typeof req.lesson?.title === 'string' &&
    typeof req.lesson?.markdown === 'string' &&
    req.lesson.markdown.length <= MAX_LESSON_CHARS &&
    Array.isArray(req.history) &&
    req.history.length > 0 &&
    req.history.every(
      (t) => (t.role === 'user' || t.role === 'assistant') && typeof t.content === 'string'
    ) &&
    req.history[req.history.length - 1].role === 'user' &&
    (req.claudeSessionId === undefined || typeof req.claudeSessionId === 'string')
  if (!ok) throw new Error('Invalid chat request')
}

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  ChatEvent,
  ChatRequest,
  ChatSendResult,
  SettingsUpdate,
  SettingsView
} from '../shared/chat'
import type {
  AttachedFile,
  ChatSummary,
  GoalDetail,
  GoalSummary,
  GoalUpdate,
  LessonDetail,
  LessonProgress,
  MaterialUpdate,
  NewGoalInput,
  StoredMessage
} from '../shared/data'

const invoke = <T>(channel: string, ...args: unknown[]): Promise<T> =>
  ipcRenderer.invoke(channel, ...args)

/**
 * The renderer's only bridge to the main process. Expose narrow, typed functions here,
 * never raw `ipcRenderer`: the renderer shows model-generated HTML, so anything exposed
 * here should be treated as reachable by it.
 */
const api = {
  goals: {
    list: () => invoke<GoalSummary[]>('goals:list'),
    get: (id: string) => invoke<GoalDetail | null>('goals:get', id),
    create: (input: NewGoalInput) => invoke<string>('goals:create', input),
    update: (id: string, update: GoalUpdate) => invoke<void>('goals:update', id, update),
    delete: (id: string) => invoke<void>('goals:delete', id),
    createSample: () => invoke<string>('goals:createSample')
  },
  materials: {
    addText: (goalId: string, name: string, text: string, description = '') =>
      invoke<string>('materials:addText', goalId, name, text, description),
    /** Opens a file picker; returns the files that were attached. */
    addFiles: (goalId: string) => invoke<AttachedFile[]>('materials:addFiles', goalId),
    update: (id: string, update: MaterialUpdate) => invoke<void>('materials:update', id, update),
    remove: (id: string) => invoke<void>('materials:remove', id)
  },
  lessons: {
    get: (id: string) => invoke<LessonDetail | null>('lessons:get', id),
    move: (id: string, position: number) => invoke<void>('lessons:move', id, position),
    delete: (id: string) => invoke<void>('lessons:delete', id),
    opened: (id: string) => invoke<void>('lessons:opened', id),
    addTime: (id: string, seconds: number) => invoke<void>('lessons:addTime', id, seconds),
    setProgress: (id: string, progress: LessonProgress) =>
      invoke<void>('lessons:setProgress', id, progress)
  },
  chats: {
    list: (lessonId: string) => invoke<ChatSummary[]>('chats:list', lessonId),
    messages: (chatId: string) => invoke<StoredMessage[]>('chats:messages', chatId),
    delete: (chatId: string) => invoke<void>('chats:delete', chatId)
  },
  chat: {
    send: (req: ChatRequest) => invoke<ChatSendResult>('chat:send', req),
    cancel: (requestId: string) => invoke<void>('chat:cancel', requestId),
    /** Subscribes to streamed chat events; returns an unsubscribe function. */
    onEvent: (cb: (ev: ChatEvent) => void): (() => void) => {
      const listener = (_e: IpcRendererEvent, ev: ChatEvent): void => cb(ev)
      ipcRenderer.on('chat:event', listener)
      return () => ipcRenderer.removeListener('chat:event', listener)
    }
  },
  profile: {
    get: () => invoke<string>('profile:get'),
    set: (content: string) => invoke<void>('profile:set', content)
  },
  settings: {
    get: () => invoke<SettingsView>('settings:get'),
    update: (update: SettingsUpdate) => invoke<SettingsView>('settings:update', update)
  }
}

contextBridge.exposeInMainWorld('api', api)

export type Api = typeof api

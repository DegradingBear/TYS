import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import type { LessonSpec, NewGoalFromPrompt, PlanEvent, PlanReply, PlanState } from '../shared/plan'
import type {
  ChatEvent,
  ChatRequest,
  ChatSendResult,
  SettingsUpdate,
  SettingsView
} from '../shared/chat'
import type {
  AttachResult,
  ChatSummary,
  GoalDetail,
  GoalSummary,
  GoalUpdate,
  LessonDetail,
  LessonWriteEvent,
  LessonProgress,
  MaterialUpdate,
  NewGoalInput,
  StoredMessage
} from '../shared/data'
import type { SearchGroup } from '../shared/search'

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
    createSample: () => invoke<string>('goals:createSample'),
    /** Creates a goal from the new-goal prompt (and attaches files); returns its id. */
    createFromPrompt: (input: NewGoalFromPrompt) => invoke<string>('goals:createFromPrompt', input)
  },
  materials: {
    addText: (goalId: string, name: string, text: string, description = '') =>
      invoke<string>('materials:addText', goalId, name, text, description),
    /** Opens a file picker; returns the files that were attached. */
    addFiles: (goalId: string) => invoke<AttachResult>('materials:addFiles', goalId),
    update: (id: string, update: MaterialUpdate) => invoke<void>('materials:update', id, update),
    remove: (id: string) => invoke<void>('materials:remove', id)
  },
  files: {
    /** Opens a file picker; returns the chosen files (not attached yet). */
    pick: () =>
      invoke<{ path: string; name: string; size: number; tooLarge: boolean }[]>('files:pick'),
    /** Path of a file dropped onto the page. */
    pathFor: (file: File): string => webUtils.getPathForFile(file)
  },
  plan: {
    get: (goalId: string) => invoke<PlanState | null>('plan:get', goalId),
    open: (goalId: string) => invoke<void>('plan:open', goalId),
    send: (goalId: string, reply: PlanReply) => invoke<void>('plan:send', goalId, reply),
    retry: (goalId: string) => invoke<void>('plan:retry', goalId),
    cancel: (goalId: string) => invoke<void>('plan:cancel', goalId),
    accept: (goalId: string) => invoke<number>('plan:accept', goalId),
    onEvent: (cb: (ev: PlanEvent) => void): (() => void) => {
      const listener = (_e: IpcRendererEvent, ev: PlanEvent): void => cb(ev)
      ipcRenderer.on('plan:event', listener)
      return () => ipcRenderer.removeListener('plan:event', listener)
    }
  },
  lessons: {
    /** Starts writing a planned lesson (joins a write in progress; no-op if already written). */
    write: (id: string) => invoke<void>('lessons:write', id),
    /** Discards a written lesson's content and writes it again. Refused while writing. */
    rewrite: (id: string) => invoke<void>('lessons:rewrite', id),
    /** Whether the lesson is being written right now. */
    writing: (id: string) => invoke<boolean>('lessons:writing', id),
    /** Stops a write in progress (nothing is saved). */
    stopWriting: (id: string) => invoke<void>('lessons:stopWriting', id),
    /** The planner's brief for a lesson, if it has one. */
    spec: (id: string) => invoke<LessonSpec | null>('lessons:spec', id),
    /** Subscribes to lesson-writer events; returns an unsubscribe function. */
    onWriteEvent: (cb: (ev: LessonWriteEvent) => void): (() => void) => {
      const listener = (_e: IpcRendererEvent, ev: LessonWriteEvent): void => cb(ev)
      ipcRenderer.on('lessons:writeEvent', listener)
      return () => ipcRenderer.removeListener('lessons:writeEvent', listener)
    },
    /** Optional feedback when finishing a lesson. */
    feedback: (id: string, text: string) => invoke<void>('lessons:feedback', id, text),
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
  // TEMPORARY (dev notes): appends a note to dev-feedback.md in the project root.
  devFeedback: {
    add: (text: string, where: string) => invoke<void>('devFeedback:add', text, where)
  },
  search: {
    query: (text: string) => invoke<SearchGroup[]>('search:query', text)
  },
  settings: {
    get: () => invoke<SettingsView>('settings:get'),
    update: (update: SettingsUpdate) => invoke<SettingsView>('settings:update', update)
  }
}

contextBridge.exposeInMainWorld('api', api)

export type Api = typeof api

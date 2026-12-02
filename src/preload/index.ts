import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { ChatEvent, ChatRequest, SettingsUpdate, SettingsView } from '../shared/chat'

/**
 * The renderer's only bridge to the main process. Expose narrow, typed functions here,
 * never raw `ipcRenderer`: the renderer shows model-generated HTML, so anything exposed
 * here should be treated as reachable by it.
 */
const api = {
  chat: {
    send: (req: ChatRequest): Promise<void> => ipcRenderer.invoke('chat:send', req),
    cancel: (requestId: string): Promise<void> => ipcRenderer.invoke('chat:cancel', requestId),
    /** Subscribes to streamed chat events; returns an unsubscribe function. */
    onEvent: (cb: (ev: ChatEvent) => void): (() => void) => {
      const listener = (_e: IpcRendererEvent, ev: ChatEvent): void => cb(ev)
      ipcRenderer.on('chat:event', listener)
      return () => ipcRenderer.removeListener('chat:event', listener)
    }
  },
  settings: {
    get: (): Promise<SettingsView> => ipcRenderer.invoke('settings:get'),
    update: (update: SettingsUpdate): Promise<SettingsView> =>
      ipcRenderer.invoke('settings:update', update)
  }
}

contextBridge.exposeInMainWorld('api', api)

export type Api = typeof api

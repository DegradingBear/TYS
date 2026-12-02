import { contextBridge } from 'electron'

/**
 * The renderer's only bridge to the main process. Expose narrow, typed functions here
 * (e.g. `chat.send`, `sessions.list`), never raw `ipcRenderer`: the renderer shows
 * model-generated HTML, so anything exposed here should be treated as reachable by it.
 */
const api = {}

contextBridge.exposeInMainWorld('api', api)

export type Api = typeof api

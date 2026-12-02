import { app, shell, BrowserWindow, dialog } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { registerChatIpc } from './tutor/chatService'
import { registerDataIpc } from './dataIpc'
import { registerDevFeedbackIpc } from './devFeedback' // TEMPORARY (dev notes)
import { registerFeedbackIpc } from './feedback'
import { registerLessonWriterIpc } from './lessonWriter/ipc'
import { registerPlannerIpc } from './planner/plannerService'
import { setPromptsRoot } from './prompts'
import { closeDb, getDb } from './db'
import { moveLegacyData } from './legacyData'
import { registerSettingsIpc } from './settings'
import { registerSearchIpc } from './search/searchIpc'
import { loadWindowState, trackWindowState } from './windowState'

// Before anything opens the database: bring over data from when the app was called TYSS.
moveLegacyData(app.getPath('userData'))

const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])

/** Opens a URL in the system browser, but only for safe protocols. */
function openExternalSafely(url: string): void {
  try {
    if (EXTERNAL_PROTOCOLS.has(new URL(url).protocol)) void shell.openExternal(url)
  } catch {
    // malformed URL: ignore
  }
}

function createWindow(): void {
  const saved = loadWindowState()
  const mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    ...saved?.bounds,
    minWidth: 640,
    minHeight: 480,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      // The renderer displays model-generated HTML, so it gets no Node access at all.
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    if (saved?.maximized) mainWindow.maximize()
    mainWindow.show()
  })
  trackWindowState(mainWindow)

  // Links in tutor messages open in the system browser, never inside the app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternalSafely(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== mainWindow.webContents.getURL()) {
      event.preventDefault()
      openExternalSafely(url)
    }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.tys.app')

  // F12 toggles DevTools in development; Cmd/Ctrl+R reload is disabled in production.
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // Prompt templates: the repo's prompts/ folder in development, bundled resources when packaged.
  setPromptsRoot(
    app.isPackaged ? join(process.resourcesPath, 'prompts') : join(__dirname, '..', '..', 'prompts')
  )

  // Create/migrate the database before any window can ask for data.
  try {
    getDb()
  } catch (err) {
    console.error('[db]', err)
    dialog.showErrorBox(
      'TYS could not open its database',
      err instanceof Error ? err.message : String(err)
    )
    app.quit()
    return
  }
  registerSettingsIpc()
  registerDataIpc()
  registerChatIpc()
  registerPlannerIpc()
  registerFeedbackIpc()
  registerLessonWriterIpc()
  registerSearchIpc()
  registerDevFeedbackIpc() // TEMPORARY (dev notes)
  createWindow()

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('will-quit', () => closeDb())

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

import { BrowserWindow, dialog, ipcMain } from 'electron'
import { copyFileSync, readFileSync, rmSync, statSync } from 'fs'
import { basename, extname, join } from 'path'
import type { GoalUpdate, LessonProgress, NewGoalInput } from '../shared/data'
import { SAMPLE_GOAL, SAMPLE_LESSONS } from '../shared/sampleGoal'
import { getDb, materialsDir } from './db'
import * as repo from './db/repo'

const GOAL_STATUSES = new Set(['active', 'completed', 'archived'])
const PROGRESS = new Set(['not_started', 'in_progress', 'completed'])
const MAX_TEXT = 1_000_000
const MAX_FILE_BYTES = 50 * 1024 * 1024
const TEXT_EXTENSIONS = new Set(['.txt', '.md', '.markdown', '.csv', '.tex', '.json'])
const MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.csv': 'text/csv',
  '.tex': 'application/x-tex',
  '.json': 'application/json'
}

const str = (v: unknown, max = MAX_TEXT): string => {
  if (typeof v !== 'string' || v.length > max) throw new Error('Invalid input')
  return v
}
const nonEmpty = (v: unknown, max?: number): string => {
  const s = str(v, max)
  if (!s.trim()) throw new Error('This field is required')
  return s
}

/** IPC handlers for goals, materials, lessons, chats and the learner profile. */
export function registerDataIpc(): void {
  const db = getDb

  // goals
  ipcMain.handle('goals:list', () => repo.listGoals(db()))
  ipcMain.handle('goals:get', (_e, id: unknown) => repo.getGoal(db(), str(id)))
  ipcMain.handle('goals:create', (_e, input: NewGoalInput) =>
    repo.createGoal(db(), {
      title: nonEmpty(input?.title, 300),
      description: str(input?.description ?? ''),
      notes: input?.notes === undefined ? undefined : str(input.notes)
    })
  )
  ipcMain.handle('goals:update', (_e, id: unknown, update: GoalUpdate) => {
    const u: GoalUpdate = {}
    if (update?.title !== undefined) u.title = nonEmpty(update.title, 300)
    if (update?.description !== undefined) u.description = str(update.description)
    if (update?.status !== undefined) {
      if (!GOAL_STATUSES.has(update.status)) throw new Error('Invalid status')
      u.status = update.status
    }
    repo.updateGoal(db(), str(id), u)
  })
  ipcMain.handle('goals:delete', (_e, id: unknown) => {
    for (const f of repo.deleteGoal(db(), str(id))) removeMaterialFile(f)
  })
  ipcMain.handle('goals:createSample', () => {
    const goalId = repo.createGoal(db(), SAMPLE_GOAL)
    for (const l of SAMPLE_LESSONS) {
      repo.createLesson(db(), goalId, {
        title: l.title,
        objective: l.objective,
        contentMarkdown: l.content ?? null,
        generatedWith: l.content ? 'sample' : null
      })
    }
    return goalId
  })

  // materials
  ipcMain.handle('materials:addText', (_e, goalId: unknown, name: unknown, text: unknown) =>
    repo.addTextMaterial(db(), str(goalId), nonEmpty(name, 200), nonEmpty(text))
  )
  ipcMain.handle('materials:addFiles', async (e, goalId: unknown) => {
    const id = str(goalId)
    const win = BrowserWindow.fromWebContents(e.sender)
    const opts: Electron.OpenDialogOptions = {
      title: 'Attach files to this goal',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Documents and images', extensions: Object.keys(MIME).map((x) => x.slice(1)) },
        { name: 'All files', extensions: ['*'] }
      ]
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled) return 0
    let added = 0
    for (const src of res.filePaths) {
      const size = statSync(src).size
      if (size > MAX_FILE_BYTES) continue
      const ext = extname(src).toLowerCase()
      const stored = `${crypto.randomUUID()}${ext}`
      copyFileSync(src, join(materialsDir(), stored))
      repo.addFileMaterial(db(), id, {
        name: basename(src),
        filePath: stored,
        mimeType: MIME[ext] ?? null,
        sizeBytes: size,
        // Plain-text files are readable right away; PDFs/images get text extracted later.
        text: TEXT_EXTENSIONS.has(ext) ? readFileSync(src, 'utf8').slice(0, MAX_TEXT) : null
      })
      added++
    }
    return added
  })
  ipcMain.handle('materials:remove', (_e, id: unknown) => {
    const file = repo.removeMaterial(db(), str(id))
    if (file) removeMaterialFile(file)
  })

  // lessons
  ipcMain.handle('lessons:get', (_e, id: unknown) => repo.getLesson(db(), str(id)))
  ipcMain.handle('lessons:move', (_e, id: unknown, position: unknown) => {
    if (typeof position !== 'number' || !Number.isInteger(position))
      throw new Error('Invalid position')
    repo.moveLesson(db(), str(id), position)
  })
  ipcMain.handle('lessons:delete', (_e, id: unknown) => repo.deleteLesson(db(), str(id)))
  ipcMain.handle('lessons:opened', (_e, id: unknown) => repo.markLessonOpened(db(), str(id)))
  ipcMain.handle('lessons:addTime', (_e, id: unknown, seconds: unknown) => {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds)) throw new Error('Invalid time')
    repo.addLessonTime(db(), str(id), seconds)
  })
  ipcMain.handle('lessons:setProgress', (_e, id: unknown, progress: LessonProgress) => {
    if (!PROGRESS.has(progress)) throw new Error('Invalid progress')
    repo.setLessonProgress(db(), str(id), progress)
  })

  // chats
  ipcMain.handle('chats:list', (_e, lessonId: unknown) => repo.listChats(db(), str(lessonId)))
  ipcMain.handle('chats:messages', (_e, chatId: unknown) => repo.getChatMessages(db(), str(chatId)))
  ipcMain.handle('chats:delete', (_e, chatId: unknown) => repo.deleteChat(db(), str(chatId)))

  // learner profile
  ipcMain.handle('profile:get', () => repo.getLearnerProfile(db()))
  ipcMain.handle('profile:set', (_e, content: unknown) =>
    repo.setLearnerProfile(db(), str(content))
  )
}

function removeMaterialFile(relative: string): void {
  // Stored names are generated UUIDs; refuse anything that could point outside the folder.
  if (basename(relative) !== relative) return
  rmSync(join(materialsDir(), relative), { force: true })
}

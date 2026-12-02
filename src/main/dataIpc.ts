import { BrowserWindow, dialog, ipcMain } from 'electron'
import { rmSync } from 'fs'
import { basename, join } from 'path'
import type {
  AttachedFile,
  GoalUpdate,
  LessonProgress,
  MaterialUpdate,
  NewGoalInput
} from '../shared/data'
import { SAMPLE_GOAL, SAMPLE_LESSONS } from '../shared/sampleGoal'
import { getDb, materialsDir } from './db'
import * as repo from './db/repo'
import { attachFiles, MIME } from './materials/attach'

const GOAL_STATUSES = new Set(['active', 'completed', 'archived'])
const PROGRESS = new Set(['not_started', 'in_progress', 'completed'])
const MAX_TEXT = 1_000_000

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
  ipcMain.handle(
    'materials:addText',
    (_e, goalId: unknown, name: unknown, text: unknown, description: unknown) =>
      repo.addTextMaterial(
        db(),
        str(goalId),
        nonEmpty(name, 200),
        nonEmpty(text),
        description === undefined ? '' : str(description, 500)
      )
  )
  ipcMain.handle('materials:addFiles', async (e, goalId: unknown): Promise<AttachedFile[]> => {
    const id = str(goalId)
    if (!repo.getGoal(db(), id)) throw new Error('Goal not found')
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
    if (res.canceled) return []
    return attachFiles(db(), id, res.filePaths, materialsDir())
  })
  ipcMain.handle('materials:update', (_e, id: unknown, update: MaterialUpdate) => {
    const u: MaterialUpdate = {}
    if (update?.name !== undefined) u.name = nonEmpty(update.name, 200)
    if (update?.description !== undefined) u.description = str(update.description, 500)
    repo.updateMaterial(db(), str(id), u)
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

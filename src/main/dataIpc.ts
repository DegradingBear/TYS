import { BrowserWindow, dialog, type IpcMainInvokeEvent } from 'electron'
import { rm } from 'fs/promises'
import { basename, join } from 'path'
import { z } from 'zod'
import type { AttachResult } from '../shared/data'
import { SAMPLE_GOAL, SAMPLE_LESSONS } from '../shared/sampleGoal'
import { getDb, materialsDir } from './db'
import * as repo from './db/repo'
import { handle, Id } from './ipc'
import { attachFiles, MAX_MATERIAL_TEXT_CHARS, MIME } from './materials/attach'

// Argument schemas. IPC input comes from the renderer, so it's checked before use.
const Title = z.string().trim().min(1, 'This field is required').max(300)
const LongText = z.string().max(MAX_MATERIAL_TEXT_CHARS)
const MaterialName = z.string().trim().min(1, 'A name is required').max(200)
const MaterialDescription = z.string().max(500)
const GoalStatus = z.enum(['active', 'completed', 'archived'])
const LessonProgress = z.enum(['not_started', 'in_progress', 'completed'])

/** IPC handlers for goals, materials, lessons, chats and the learner profile. */
export function registerDataIpc(): void {
  const db = getDb

  // goals
  handle('goals:list', z.tuple([]), () => repo.listGoals(db()))
  handle('goals:get', z.tuple([Id]), ([id]) => repo.getGoal(db(), id))
  handle(
    'goals:create',
    z.tuple([
      z.object({ title: Title, description: LongText.default(''), notes: LongText.optional() })
    ]),
    ([input]) => repo.createGoal(db(), input)
  )
  handle(
    'goals:update',
    z.tuple([
      Id,
      z.object({
        title: Title.optional(),
        description: LongText.optional(),
        status: GoalStatus.optional()
      })
    ]),
    ([id, update]) => repo.updateGoal(db(), id, update)
  )
  handle('goals:delete', z.tuple([Id]), async ([id]) => {
    await Promise.all(repo.deleteGoal(db(), id).map(removeMaterialFile))
  })
  handle('goals:createSample', z.tuple([]), () => {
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
  handle(
    'materials:addText',
    z.tuple([
      Id,
      MaterialName,
      LongText.refine((t) => t.trim().length > 0, 'Text is required'),
      MaterialDescription.default('')
    ]),
    ([goalId, name, text, description]) =>
      repo.addTextMaterial(db(), goalId, name, text, description)
  )
  handle('materials:addFiles', z.tuple([Id]), async ([goalId], e): Promise<AttachResult> => {
    if (!repo.getGoal(db(), goalId)) throw new Error('Goal not found')
    const paths = await pickFiles(e, 'Attach files to this goal')
    return paths.length
      ? attachFiles(db(), goalId, paths, materialsDir())
      : { attached: [], skipped: [] }
  })
  handle(
    'materials:update',
    z.tuple([
      Id,
      z.object({ name: MaterialName.optional(), description: MaterialDescription.optional() })
    ]),
    ([id, update]) => {
      if (!repo.updateMaterial(db(), id, update)) throw new Error('Material not found')
    }
  )
  handle('materials:remove', z.tuple([Id]), async ([id]) => {
    const file = repo.removeMaterial(db(), id)
    if (file) await removeMaterialFile(file)
  })

  // lessons
  handle('lessons:get', z.tuple([Id]), ([id]) => repo.getLesson(db(), id))
  handle('lessons:move', z.tuple([Id, z.number().int()]), ([id, position]) =>
    repo.moveLesson(db(), id, position)
  )
  handle('lessons:delete', z.tuple([Id]), ([id]) => repo.deleteLesson(db(), id))
  handle('lessons:opened', z.tuple([Id]), ([id]) => repo.markLessonOpened(db(), id))
  handle('lessons:addTime', z.tuple([Id, z.number().finite()]), ([id, seconds]) =>
    repo.addLessonTime(db(), id, seconds)
  )
  handle('lessons:setProgress', z.tuple([Id, LessonProgress]), ([id, progress]) =>
    repo.setLessonProgress(db(), id, progress)
  )

  // chats
  handle('chats:list', z.tuple([Id]), ([lessonId]) => repo.listChats(db(), lessonId))
  handle('chats:messages', z.tuple([Id]), ([chatId]) => repo.getChatMessages(db(), chatId))
  handle('chats:delete', z.tuple([Id]), ([chatId]) => repo.deleteChat(db(), chatId))

  // learner profile
  handle('profile:get', z.tuple([]), () => repo.getLearnerProfile(db()))
  handle('profile:set', z.tuple([z.string().max(20_000)]), ([content]) =>
    repo.setLearnerProfile(db(), content)
  )
}

/** Shows the native file picker for documents and images; returns the chosen paths. */
export async function pickFiles(e: IpcMainInvokeEvent, title: string): Promise<string[]> {
  const win = BrowserWindow.fromWebContents(e.sender)
  const opts: Electron.OpenDialogOptions = {
    title,
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Documents and images', extensions: Object.keys(MIME).map((x) => x.slice(1)) },
      { name: 'All files', extensions: ['*'] }
    ]
  }
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  return res.canceled ? [] : res.filePaths
}

async function removeMaterialFile(relative: string): Promise<void> {
  // Stored names are generated UUIDs; refuse anything that could point outside the folder.
  if (basename(relative) !== relative) return
  await rm(join(materialsDir(), relative), { force: true })
}

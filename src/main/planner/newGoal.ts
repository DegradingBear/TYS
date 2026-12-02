import { BrowserWindow, dialog } from 'electron'
import { rm, stat } from 'fs/promises'
import { basename, join } from 'path'
import { getDb, materialsDir } from '../db'
import * as plan from '../db/planRepo'
import * as repo from '../db/repo'
import { attachFiles, MAX_FILE_BYTES, MIME } from '../materials/attach'
import { renderPrompt } from '../prompts'

export interface PickedFile {
  path: string
  name: string
  size: number
  tooLarge: boolean
}

/**
 * Creates a goal from the new-goal prompt, attaches the files and opens its planning
 * chat. All-or-nothing: if any file can't be attached, the goal (and anything already
 * copied for it) is removed again, so a retry doesn't leave a half-made duplicate.
 */
export async function createGoalWithFiles(prompt: string, filePaths: string[]): Promise<string> {
  for (const p of filePaths) {
    const info = await stat(p).catch(() => null)
    if (!info?.isFile()) throw new Error(`Can't read ${basename(p)}.`)
  }
  const db = getDb()
  const goalId = plan.createGoalFromPrompt(db, prompt, renderPrompt('planner/intake.md'))
  try {
    await attachFiles(db, goalId, filePaths, materialsDir())
  } catch (err) {
    const copied = repo.deleteGoal(db, goalId)
    await Promise.all(
      copied.map((f) => rm(join(materialsDir(), basename(f)), { force: true }).catch(() => {}))
    )
    throw err
  }
  return goalId
}

/** File picker for the new-goal screen; files are attached when the goal is created. */
export async function pickFiles(win: BrowserWindow | null): Promise<PickedFile[]> {
  const opts: Electron.OpenDialogOptions = {
    title: 'Add files',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Documents and images', extensions: Object.keys(MIME).map((x) => x.slice(1)) },
      { name: 'All files', extensions: ['*'] }
    ]
  }
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  if (res.canceled) return []
  return Promise.all(
    res.filePaths.map(async (path) => {
      const { size } = await stat(path)
      return { path, name: basename(path), size, tooLarge: size > MAX_FILE_BYTES }
    })
  )
}

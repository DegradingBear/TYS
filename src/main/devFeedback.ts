// TEMPORARY (dev notes): the "Feedback" button in the top bar appends notes to
// dev-feedback.md in the project root, for collecting things to fix while testing.
// Remove this file, its registration in index.ts, `devFeedback` in the preload and
// src/renderer/src/devFeedback/ when done.
import { app } from 'electron'
import { appendFile } from 'fs/promises'
import { join } from 'path'
import { z } from 'zod'
import { handle } from './ipc'

/** In dev, getAppPath() is the project root, so the file sits next to package.json. */
export const devFeedbackPath = (): string => join(app.getAppPath(), 'dev-feedback.md')

export function registerDevFeedbackIpc(): void {
  handle(
    'devFeedback:add',
    z.tuple([z.string().trim().min(1).max(20_000), z.string().max(500)]),
    async ([text, where]) => {
      const stamp = new Date().toLocaleString()
      await appendFile(devFeedbackPath(), `## ${stamp} · ${where}\n\n${text}\n\n`, 'utf8')
    }
  )
}

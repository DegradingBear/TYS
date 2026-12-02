import { BrowserWindow } from 'electron'
import { z } from 'zod'
import type { LessonWriteEvent } from '../../shared/data'
import { runAgent } from '../agent/runAgent'
import { getDb } from '../db'
import { getLessonSpec, markInterruptedWrites } from '../db/lessonRepo'
import { handle, Id } from '../ipc'
import { materialsAgentTools } from '../materials/agentTools'
import { getSettingsView } from '../settings'
import { buildWriterTurn } from './context'
import { createLessonWriter } from './writer'

function broadcast(ev: LessonWriteEvent): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.webContents.isDestroyed()) w.webContents.send('lessons:writeEvent', ev)
  }
}

/** IPC for the lesson writer: write, rewrite, stop, and whether a write is running. */
export function registerLessonWriterIpc(): void {
  // Nothing is running yet, so any 'running' write was cut off when the app last quit.
  markInterruptedWrites(getDb())
  const writer = createLessonWriter({
    db: getDb,
    provider: async () => (await getSettingsView()).provider,
    runAgent,
    buildTurn: buildWriterTurn,
    tools: materialsAgentTools,
    emit: broadcast
  })
  const LessonArg = z.tuple([Id])

  // Both start the write and return without waiting for it: progress arrives as events.
  handle('lessons:write', LessonArg, async ([id]) => {
    void writer.write(id).catch((err) => console.error('[lesson writer]', err))
  })
  handle('lessons:rewrite', LessonArg, ([id]) => {
    if (writer.isWriting(id)) throw new Error('This lesson is being written right now.')
    void writer.rewrite(id).catch((err) => console.error('[lesson writer]', err))
  })
  handle('lessons:writing', LessonArg, ([id]) => writer.isWriting(id))
  handle('lessons:stopWriting', LessonArg, ([id]) => writer.stop(id))
  handle('lessons:spec', LessonArg, ([id]) => getLessonSpec(getDb(), id))
}

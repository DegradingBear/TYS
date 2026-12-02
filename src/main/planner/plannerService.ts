import { BrowserWindow, dialog, ipcMain } from 'electron'
import { existsSync, statSync } from 'fs'
import { basename } from 'path'
import type { NewGoalFromPrompt, PlanEvent, PlanReply, PlanState } from '../../shared/plan'
import { runAgent } from '../agent/runAgent'
import { getDb, materialsDir } from '../db'
import * as plan from '../db/planRepo'
import * as repo from '../db/repo'
import { attachFiles, MAX_FILE_BYTES, MIME } from '../materials/attach'
import { materialsAgentTools } from '../materials/agentTools'
import { renderPrompt } from '../prompts'
import { getSettingsView } from '../settings'
import {
  planStage,
  renderConceptMap,
  renderConversation,
  renderDraft,
  renderMaterials,
  STAGE_TEXT
} from './state'
import { plannerTools } from './tools'

const MAX_PROMPT_CHARS = 20_000
const MAX_FILES = 50
const running = new Map<string, AbortController>()

function broadcast(ev: PlanEvent): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.webContents.isDestroyed()) w.webContents.send('plan:event', ev)
  }
}

export function getPlanState(goalId: string): PlanState | null {
  const db = getDb()
  const goal = repo.getGoal(db, goalId)
  if (!goal) return null
  return {
    goalId,
    goalTitle: goal.title,
    planStatus: goal.planStatus,
    items: plan.listPlanItems(db, goalId),
    concepts: plan.getConceptMap(db, goalId),
    draft: plan.getPlanDraft(db, goalId),
    busy: running.has(goalId)
  }
}

/** Runs the planner for one turn: from the current state to its next message, widget or plan. */
async function runPlanner(goalId: string): Promise<void> {
  if (running.has(goalId)) return
  const controller = new AbortController()
  running.set(goalId, controller)
  broadcast({ goalId, type: 'changed' })

  const db = getDb()
  let segment = ''
  // Text streams live; it's saved as a message whenever the planner switches to a tool.
  const flush = (): void => {
    if (segment.trim()) {
      plan.appendPlanItem(db, goalId, { role: 'assistant', kind: 'text', content: segment.trim() })
    }
    segment = ''
  }

  try {
    const goal = repo.getGoal(db, goalId)!
    const items = plan.listPlanItems(db, goalId)
    const draft = plan.getPlanDraft(db, goalId)
    const state = renderPrompt('planner/state.md', {
      stage: STAGE_TEXT[planStage(items, !!draft)],
      goal_request: goal.description,
      learner_profile: repo.getLearnerProfile(db).trim() || '(empty)',
      materials_summary: renderMaterials(goal.materials),
      conversation: renderConversation(items),
      concept_map: renderConceptMap(plan.getConceptMap(db, goalId)),
      draft_plan: renderDraft(draft)
    })
    const { provider } = await getSettingsView()
    await runAgent({
      provider,
      system: renderPrompt('planner/system.md'),
      // The planner gets the whole situation as one message each turn, so both providers
      // see the same thing and nothing depends on a provider-side session.
      history: [{ role: 'user', content: state }],
      tools: [
        ...plannerTools(db, goalId, () => broadcast({ goalId, type: 'changed' })),
        ...materialsAgentTools(db, goalId)
      ],
      web: true,
      // Plan quality matters more than speed here.
      effort: 'high',
      maxSteps: 120,
      signal: controller.signal,
      onText: (text) => {
        segment += text
        broadcast({ goalId, type: 'delta', text })
      },
      onActivity: (label) => {
        flush()
        plan.appendPlanItem(db, goalId, { role: 'assistant', kind: 'activity', content: label })
        broadcast({ goalId, type: 'changed' })
      }
    })
    flush()
    broadcast({ goalId, type: 'done' })
  } catch (err) {
    flush()
    if (controller.signal.aborted) {
      broadcast({ goalId, type: 'done' })
    } else {
      console.error('[planner]', err)
      broadcast({
        goalId,
        type: 'error',
        message: err instanceof Error ? err.message : String(err)
      })
    }
  } finally {
    running.delete(goalId)
    broadcast({ goalId, type: 'changed' })
  }
}

export function registerPlannerIpc(): void {
  ipcMain.handle('plan:get', (_e, goalId: unknown) => getPlanState(str(goalId)))

  ipcMain.handle('plan:send', (_e, goalId: unknown, reply: PlanReply) => {
    const id = str(goalId)
    const db = getDb()
    if (!repo.getGoal(db, id)) throw new Error('Goal not found')
    if (running.has(id)) throw new Error('The planner is still working.')
    if (reply?.pick) {
      const item = plan.getPlanItem(db, id, str(reply.pick.itemId))
      const index = reply.pick.index
      if (!item || (item.kind !== 'spectrum' && item.kind !== 'choice')) {
        throw new Error('That question is no longer available.')
      }
      const labels =
        item.kind === 'spectrum' ? item.data.points.map((p) => p.label) : item.data.options
      if (!Number.isInteger(index) || index < 0 || index >= labels.length) {
        throw new Error('Invalid choice')
      }
      plan.setPlanItemData(db, item.id, { ...item.data, selected: index })
      const text =
        item.kind === 'spectrum'
          ? `I'd place myself at: ${labels[index]} (point ${index + 1} of ${labels.length})`
          : labels[index]
      plan.appendPlanItem(db, id, { role: 'user', kind: 'text', content: text })
    } else {
      const text = str(reply?.text, MAX_PROMPT_CHARS).trim()
      if (!text) throw new Error('Nothing to send.')
      plan.appendPlanItem(db, id, { role: 'user', kind: 'text', content: text })
    }
    if (repo.getGoal(db, id)!.planStatus === 'none') plan.setPlanStatus(db, id, 'planning')
    void runPlanner(id)
  })

  /** Re-runs the planner on the current state (after an error). */
  ipcMain.handle('plan:retry', (_e, goalId: unknown) => {
    void runPlanner(str(goalId))
  })

  ipcMain.handle('plan:cancel', (_e, goalId: unknown) => {
    running.get(str(goalId))?.abort()
  })

  ipcMain.handle('plan:accept', (_e, goalId: unknown) => {
    const id = str(goalId)
    if (running.has(id)) throw new Error('The planner is still working.')
    const n = plan.acceptPlan(getDb(), id)
    broadcast({ goalId: id, type: 'changed' })
    return n
  })

  /** Opens (or reopens) the planning chat for a goal that has none yet. */
  ipcMain.handle('plan:open', (_e, goalId: unknown) => {
    const id = str(goalId)
    const db = getDb()
    const goal = repo.getGoal(db, id)
    if (!goal) throw new Error('Goal not found')
    if (!plan.listPlanItems(db, id).length) {
      plan.appendPlanItem(db, id, {
        role: 'user',
        kind: 'text',
        content: goal.description || goal.title
      })
      plan.appendPlanItem(db, id, {
        role: 'assistant',
        kind: 'text',
        content: renderPrompt('planner/intake.md')
      })
    }
    if (goal.planStatus === 'none') plan.setPlanStatus(db, id, 'planning')
  })

  ipcMain.handle('goals:createFromPrompt', async (_e, input: NewGoalFromPrompt) => {
    const prompt = str(input?.prompt, MAX_PROMPT_CHARS).trim()
    if (!prompt) throw new Error('Describe what you want to learn.')
    const paths = Array.isArray(input?.filePaths) ? input.filePaths.slice(0, MAX_FILES) : []
    for (const p of paths) {
      if (typeof p !== 'string' || !existsSync(p) || !statSync(p).isFile()) {
        throw new Error(`Can't read ${typeof p === 'string' ? basename(p) : 'a file'}.`)
      }
    }
    const db = getDb()
    const goalId = plan.createGoalFromPrompt(db, prompt, renderPrompt('planner/intake.md'))
    await attachFiles(db, goalId, paths, materialsDir())
    return goalId
  })

  /** File picker for the new-goal screen (files are attached when the goal is created). */
  ipcMain.handle('files:pick', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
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
    return res.filePaths.map((path) => ({
      path,
      name: basename(path),
      size: statSync(path).size,
      tooLarge: statSync(path).size > MAX_FILE_BYTES
    }))
  })
}

function str(v: unknown, max = 1000): string {
  if (typeof v !== 'string' || v.length > max) throw new Error('Invalid input')
  return v
}

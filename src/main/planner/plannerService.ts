import { BrowserWindow } from 'electron'
import { z } from 'zod'
import { openWidget, type PlanState } from '../../shared/plan'
import { getDb } from '../db'
import * as plan from '../db/planRepo'
import * as repo from '../db/repo'
import { handle, Id as GoalId, NoArgs } from '../ipc'
import { renderPrompt } from '../prompts'
import { broadcastPlanEvent } from './events'
import { createGoalWithFiles, pickFiles } from './newGoal'
import { cancelPlanner, isPlannerRunning, runPlanner } from './run'

const MAX_PROMPT_CHARS = 20_000
const MAX_FILES = 50

const Reply = z.union([
  z.object({ pick: z.object({ itemId: z.string().min(1), index: z.number().int().min(0) }) }),
  z.object({ text: z.string().trim().min(1, 'Nothing to send.').max(MAX_PROMPT_CHARS) })
])
const NewGoal = z.object({
  prompt: z.string().trim().min(1, 'Describe what you want to learn.').max(MAX_PROMPT_CHARS),
  filePaths: z.array(z.string().min(1)).max(MAX_FILES)
})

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
    busy: isPlannerRunning(goalId),
    run: plan.getPlanRun(db, goalId)
  }
}

/** A goal that exists and has no planner run in progress. */
function idleGoal(id: string): string {
  if (!repo.getGoal(getDb(), id)) throw new Error('Goal not found.')
  if (isPlannerRunning(id)) throw new Error('The planner is still working.')
  return id
}

/** Records the learner's reply: typed text, or a click on the widget that is open now. */
export function recordReply(goalId: string, reply: z.infer<typeof Reply>): void {
  const db = getDb()
  if (!('pick' in reply)) {
    plan.appendPlanItem(db, goalId, { role: 'user', kind: 'text', content: reply.text })
    return
  }
  const widget = openWidget(plan.listPlanItems(db, goalId))
  if (!widget || widget.id !== reply.pick.itemId) {
    throw new Error('That question has already been answered or replaced.')
  }
  if (widget.kind !== 'spectrum' && widget.kind !== 'choice') throw new Error('Not a question.')
  const labels =
    widget.kind === 'spectrum' ? widget.data.points.map((p) => p.label) : widget.data.options
  const { index } = reply.pick
  if (index >= labels.length) throw new Error('Invalid choice.')
  plan.setPlanItemData(db, widget.id, { ...widget.data, selected: index })
  plan.appendPlanItem(db, goalId, {
    role: 'user',
    kind: 'text',
    content:
      widget.kind === 'spectrum'
        ? `I'd place myself at: ${labels[index]} (point ${index + 1} of ${labels.length})`
        : labels[index]
  })
}

/**
 * A goal without a planning conversation yet gets one: planning from scratch, or, if it
 * already has lessons (made before planning existed, or the sample), editing them.
 */
function startConversation(goalId: string): void {
  const db = getDb()
  const goal = repo.getGoal(db, goalId)!
  if (goal.planStatus === 'none') {
    plan.setPlanStatus(db, goalId, goal.lessonCount ? 'accepted' : 'planning')
  }
}

export function registerPlannerIpc(): void {
  // Runs left 'running' when the app last quit were cut off.
  plan.markInterruptedRuns(getDb())

  const GoalArg = z.tuple([GoalId])
  handle('plan:get', GoalArg, ([goalId]) => getPlanState(goalId))

  handle('plan:send', z.tuple([GoalId, Reply]), ([goalId, reply]) => {
    const id = idleGoal(goalId)
    recordReply(id, reply)
    startConversation(id)
    void runPlanner(id)
  })

  /** Runs the planner again on the current state (Resume after an error or interruption). */
  handle('plan:retry', GoalArg, ([goalId]) => {
    void runPlanner(idleGoal(goalId))
  })

  handle('plan:cancel', GoalArg, ([goalId]) => cancelPlanner(goalId))

  handle('plan:accept', GoalArg, ([goalId]) => {
    const id = idleGoal(goalId)
    const n = plan.acceptPlan(getDb(), id)
    broadcastPlanEvent({ goalId: id, type: 'changed' })
    return n
  })

  /** Opens the planning chat for a goal that has none yet (e.g. one made before planning existed). */
  handle('plan:open', GoalArg, ([goalId]) => {
    const id = idleGoal(goalId)
    const db = getDb()
    const goal = repo.getGoal(db, id)!
    // A goal that already has lessons (e.g. the sample) goes straight to editing them.
    if (!plan.listPlanItems(db, id).length && !goal.lessonCount) {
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
    startConversation(id)
  })

  handle('goals:createFromPrompt', z.tuple([NewGoal]), ([{ prompt, filePaths }]) =>
    createGoalWithFiles(prompt, filePaths)
  )

  handle('files:pick', NoArgs, (_args, e) => pickFiles(BrowserWindow.fromWebContents(e.sender)))
}

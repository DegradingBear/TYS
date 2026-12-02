import { runAgent } from '../agent/runAgent'
import { getDb } from '../db'
import * as plan from '../db/planRepo'
import { materialsAgentTools } from '../materials/agentTools'
import { providerForGoal } from '../testMode'
import { broadcastPlanEvent } from './events'
import { LiveText } from './liveText'
import { buildPlannerTurn } from './turn'
import { plannerTools } from './tools'

const running = new Map<string, AbortController>()

export function isPlannerRunning(goalId: string): boolean {
  return running.has(goalId)
}

export function cancelPlanner(goalId: string): void {
  running.get(goalId)?.abort()
}

/**
 * Runs the planner for one turn: from the current state to its next message, widget or
 * plan. The outcome is stored (plan_run_state) so the UI can offer Resume afterwards.
 */
export async function runPlanner(goalId: string): Promise<void> {
  if (running.has(goalId)) return
  const controller = new AbortController()
  running.set(goalId, controller)
  const db = getDb()
  const changed = (): void => broadcastPlanEvent({ goalId, type: 'changed' })
  plan.setPlanRun(db, goalId, 'running')
  changed()

  const live = new LiveText(
    db,
    goalId,
    (itemId, text) => broadcastPlanEvent({ goalId, type: 'delta', itemId, text }),
    changed
  )

  try {
    const { system, input, stage } = buildPlannerTurn(db, goalId)
    const provider = await providerForGoal(db, goalId)
    const result = await runAgent({
      provider,
      task: 'planner',
      system,
      // The planner gets the whole situation as one message each turn, so both providers
      // see the same thing and nothing depends on a provider-side session.
      history: [{ role: 'user', content: input }],
      tools: [
        ...plannerTools(db, goalId, changed, stage === 5 ? 'edit' : 'plan'),
        ...materialsAgentTools(db, goalId)
      ],
      web: true,
      // Plan quality matters more than speed here.
      effort: 'high',
      maxSteps: 120,
      signal: controller.signal,
      onText: (text) => live.append(text),
      onStepReset: (discarded) => live.discard(discarded),
      onActivity: (label) => {
        live.finish()
        plan.appendPlanItem(db, goalId, { role: 'assistant', kind: 'activity', content: label })
        changed()
      }
    })
    live.finish()
    if (result.truncated) {
      plan.appendPlanItem(db, goalId, {
        role: 'assistant',
        kind: 'text',
        content: '_(The planner’s reply was cut off. Use Resume to let it continue.)_'
      })
      plan.setPlanRun(db, goalId, 'interrupted')
    } else {
      plan.setPlanRun(db, goalId, 'done')
    }
  } catch (err) {
    live.finish()
    if (controller.signal.aborted) {
      plan.setPlanRun(db, goalId, 'interrupted')
    } else {
      const message = err instanceof Error ? err.message : String(err)
      console.error('[planner]', err)
      plan.setPlanRun(db, goalId, 'error', message)
      broadcastPlanEvent({ goalId, type: 'error', message })
    }
  } finally {
    running.delete(goalId)
    changed()
    broadcastPlanEvent({ goalId, type: 'done' })
  }
}

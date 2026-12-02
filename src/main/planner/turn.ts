import type { Db } from '../db/client'
import * as plan from '../db/planRepo'
import * as repo from '../db/repo'
import { renderPrompt } from '../prompts'
import {
  planStage,
  renderConceptMap,
  renderConversation,
  renderDraft,
  renderLessons,
  renderMaterials,
  STAGE_TEXT,
  type PlanStage
} from './state'

/**
 * Everything the planner sees for its next turn: the fixed system prompt, and one
 * message describing the current state (rebuilt from the database every turn).
 */
export function buildPlannerTurn(
  db: Db,
  goalId: string
): { system: string; input: string; stage: PlanStage } {
  const goal = repo.getGoal(db, goalId)
  if (!goal) throw new Error('Goal not found.')
  const items = plan.listPlanItems(db, goalId)
  const draft = plan.getPlanDraft(db, goalId)
  const stage = planStage(items, !!draft, goal.planStatus === 'accepted')
  return {
    stage,
    system: renderPrompt('planner/system.md'),
    input: renderPrompt('planner/state.md', {
      stage: STAGE_TEXT[stage],
      goal_title: goal.title,
      lessons: renderLessons(plan.listPlanLessons(db, goalId)),
      goal_request: goal.description,
      learner_profile: repo.getLearnerProfile(db).trim() || '(empty)',
      materials_summary: renderMaterials(goal.materials),
      conversation: renderConversation(items),
      concept_map: renderConceptMap(plan.getConceptMap(db, goalId)),
      draft_plan: renderDraft(draft)
    })
  }
}

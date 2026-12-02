import { z } from 'zod'
import type { LessonSpec } from '../../shared/plan'
import type { Db } from '../db/client'
import * as plan from '../db/planRepo'
import * as repo from '../db/repo'
import { defineTool, type AgentTool } from '../agent/types'

/**
 * The lesson planner's tools for one goal. They record the planner's work in the
 * database (and call `onChange` so the screen updates live); `offer_spectrum`,
 * `ask_choice` and `propose_plan` show something to the learner and end the turn.
 */
export function plannerTools(db: Db, goalId: string, onChange: () => void): AgentTool[] {
  const conceptTitle = (id: string): string =>
    plan.getConceptMap(db, goalId).find((c) => c.id === id)?.title ?? id
  const goalMaterialIds = (): Set<string> =>
    new Set(repo.getGoal(db, goalId)?.materials.map((m) => m.id) ?? [])
  const changed = <T>(value: T): T => {
    onChange()
    return value
  }

  return [
    defineTool({
      name: 'set_goal_title',
      description: 'Give the goal a short title (under 60 characters), shown on the home page.',
      shape: { title: z.string().min(3).max(80) },
      describe: (a) => `Naming the goal "${a.title}"`,
      run: ({ title }) => {
        plan.setGoalTitle(db, goalId, title)
        return changed('Title set.')
      }
    }),

    defineTool({
      name: 'describe_material',
      description:
        'Set the one-line description of an attached material (e.g. "Past paper, June 2023, Paper 1") so it can be found later. Use for materials whose description is empty.',
      shape: {
        material_id: z.string().min(1),
        description: z.string().min(3).max(200)
      },
      describe: () => 'Describing an attached file',
      run: ({ material_id, description }) => {
        if (!goalMaterialIds().has(material_id)) throw new Error('No such material in this goal.')
        repo.updateMaterial(db, material_id, { description })
        return changed('Description saved.')
      }
    }),

    defineTool({
      name: 'offer_spectrum',
      description:
        'Show the learner a clickable left-to-right scale of starting points, from most foundational (first) to most advanced (last), tailored to their background and the goal. They click where they are. Ends your turn.',
      shape: {
        question: z.string().min(5).max(300).describe('One sentence shown above the scale'),
        points: z
          .array(
            z.object({
              label: z.string().min(2).max(80).describe('Short, concrete level'),
              description: z
                .string()
                .max(240)
                .describe('What being at this point means: what they already know')
            })
          )
          .min(3)
          .max(8)
      },
      endsTurn: true,
      describe: () => 'Preparing a starting-point scale',
      run: ({ question, points }) => {
        plan.appendPlanItem(db, goalId, {
          role: 'assistant',
          kind: 'spectrum',
          content: question,
          data: { question, points }
        })
        return changed('Shown to the learner. End your turn now and wait for their choice.')
      }
    }),

    defineTool({
      name: 'ask_choice',
      description:
        'Ask the learner to pick one of a few options (they can also type their own answer). Only for decisions you genuinely need from them. Ends your turn.',
      shape: {
        question: z.string().min(5).max(300),
        options: z.array(z.string().min(1).max(120)).min(2).max(6)
      },
      endsTurn: true,
      describe: () => 'Asking a question',
      run: ({ question, options }) => {
        plan.appendPlanItem(db, goalId, {
          role: 'assistant',
          kind: 'choice',
          content: question,
          data: { question, options }
        })
        return changed('Shown to the learner. End your turn now and wait for their answer.')
      }
    }),

    defineTool({
      name: 'add_concepts',
      description:
        'Add concepts to the concept map. needed_for is "goal" for concepts the goal needs directly, or the id of an existing concept whose prerequisites these are. A concept with the same title as an existing one is reused. Returns the ids.',
      shape: {
        needed_for: z.string().min(1).describe('"goal" or a concept id'),
        concepts: z
          .array(
            z.object({
              title: z.string().min(2).max(100).describe('A teachable idea or skill'),
              why: z.string().max(300).describe('Why it is needed for needed_for')
            })
          )
          .min(1)
          .max(8)
      },
      describe: (a) =>
        a.needed_for === 'goal'
          ? 'Working out what the goal needs'
          : `Working out what "${conceptTitle(a.needed_for)}" needs`,
      run: ({ needed_for, concepts }) =>
        changed(JSON.stringify(plan.addConcepts(db, goalId, needed_for, concepts)))
    }),

    defineTool({
      name: 'mark_known',
      description:
        'Mark concepts the learner already understands (given their chosen starting point). Known concepts are not expanded further or taught. Pass known: false to undo.',
      shape: {
        concept_ids: z.array(z.string().min(1)).min(1),
        known: z.boolean().optional().describe('Default true')
      },
      describe: (a) => `Marking ${a.concept_ids.length} concept(s) as already known`,
      run: ({ concept_ids, known }) =>
        changed(
          `Updated ${plan.setConceptsKnown(db, goalId, concept_ids, known ?? true)} concept(s).`
        )
    }),

    defineTool({
      name: 'remove_concept',
      description: 'Remove a concept (and its links) from the concept map.',
      shape: { concept_id: z.string().min(1) },
      describe: (a) => `Removing "${conceptTitle(a.concept_id)}"`,
      run: ({ concept_id }) =>
        changed(plan.removeConcept(db, goalId, concept_id) ? 'Removed.' : 'No such concept.')
    }),

    defineTool({
      name: 'propose_plan',
      description:
        'Propose the complete ordered list of lessons (replaces any earlier proposal). Each lesson follows the lesson format in your instructions. Shown to the learner to review and accept. Ends your turn.',
      shape: {
        summary: z.string().max(600).describe('One or two sentences on how the plan is structured'),
        lessons: z
          .array(
            z.object({
              title: z.string().min(2).max(120),
              goal: z.string().min(10).max(800),
              prerequisites: z.array(z.string().max(200)).max(15),
              topics: z.array(z.string().max(150)).min(1).max(15),
              objectives: z.array(z.string().max(250)).min(1).max(8),
              materials: z
                .array(z.object({ material_id: z.string(), use: z.string().max(300) }))
                .max(10),
              sources: z
                .array(
                  z.object({
                    title: z.string().max(200),
                    url: z
                      .string()
                      .url()
                      .refine((u) => /^https?:\/\//i.test(u), 'Must be an http(s) URL')
                  })
                )
                .max(10)
            })
          )
          .min(1)
          .max(40)
      },
      endsTurn: true,
      describe: (a) => `Writing up a ${a.lessons.length}-lesson plan`,
      run: ({ summary, lessons }) => {
        const valid = goalMaterialIds()
        const specs: LessonSpec[] = lessons.map((l) => ({
          title: l.title,
          goal: l.goal,
          prerequisites: l.prerequisites,
          topics: l.topics,
          objectives: l.objectives,
          materials: l.materials
            .filter((m) => valid.has(m.material_id))
            .map((m) => ({ materialId: m.material_id, use: m.use })),
          sources: l.sources
        }))
        plan.setPlanDraft(db, goalId, specs)
        plan.appendPlanItem(db, goalId, {
          role: 'assistant',
          kind: 'plan',
          content: summary,
          data: { summary, lessons: specs }
        })
        return changed('Plan shown to the learner. End your turn now.')
      }
    })
  ]
}

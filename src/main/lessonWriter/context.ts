import type { LessonSpec } from '../../shared/plan'
import type { Db } from '../db/client'
import { listOutline, type OutlineLesson } from '../db/lessonRepo'
import { countMaterials } from '../db/materialsRepo'
import * as plan from '../db/planRepo'
import * as repo from '../db/repo'
import { materialsNote } from '../materials/agentTools'
import { renderPrompt } from '../prompts'

/** How many earlier lessons the writer sees a summary of. */
const PREVIOUS_LESSONS = 2

export interface WriterTurn {
  goalId: string
  /** prompts/lesson-writer/system.md: the same for every lesson (cacheable). */
  system: string
  /** prompts/lesson-writer/brief.md filled in for this lesson. */
  input: string
}

const bullets = (items: string[], empty = '(none)'): string =>
  items.length ? items.map((x) => `- ${x}`).join('\n') : empty

/** A lesson without a planner brief (e.g. added by hand): a minimal brief from its title. */
function fallbackSpec(l: OutlineLesson): LessonSpec {
  return {
    title: l.title,
    goal: l.objective,
    prerequisites: [],
    topics: [l.title],
    objectives: l.objective ? [l.objective] : [],
    materials: [],
    sources: []
  }
}

function previousSummary(l: OutlineLesson, number: number): string {
  const spec = l.spec ?? fallbackSpec(l)
  const done = l.progress === 'completed' ? 'completed' : 'not completed yet'
  return [
    `Lesson ${number}: ${l.title} (${done})`,
    `  Taught: ${spec.topics.join('; ') || '(no topics recorded)'}`,
    `  Learner can now: ${spec.objectives.join('; ') || '(no objectives recorded)'}`
  ].join('\n')
}

/**
 * Builds the writer's prompts for one lesson from the database: the brief, goal, outline,
 * recent lessons, learner profile and all feedback on this goal. Material text is NOT
 * included: the writer reads materials through the tools when it wants them.
 */
export function buildWriterTurn(db: Db, lessonId: string): WriterTurn {
  const lesson = repo.getLesson(db, lessonId)
  if (!lesson) throw new Error('Lesson not found.')
  const goal = repo.getGoal(db, lesson.goalId)
  if (!goal) throw new Error('Goal not found.')

  const outline = listOutline(db, goal.id)
  const index = outline.findIndex((l) => l.id === lessonId)
  const me = outline[index]
  const spec = me.spec ?? fallbackSpec(me)
  const materialName = new Map(goal.materials.map((m) => [m.id, m.name]))

  const previous = outline
    .slice(Math.max(0, index - PREVIOUS_LESSONS), index)
    .map((l) => previousSummary(l, l.position + 1))
  const feedback = plan.listGoalFeedback(db, goal.id)
  const profile = repo.getLearnerProfile(db).trim()

  const input = renderPrompt('lesson-writer/brief.md', {
    lesson_number: String(index + 1),
    lesson_count: String(outline.length),
    goal_title: goal.title,
    goal_description: goal.description || '(no description)',
    learner_profile: profile || '(empty)',
    outline: outline
      .map(
        (l, i) =>
          `${l.id === lessonId ? '→' : l.progress === 'completed' ? '✓' : ' '} ${i + 1}. ${l.title}`
      )
      .join('\n'),
    previous_lessons: previous.length
      ? previous.join('\n\n')
      : '(this is the first lesson in the goal)',
    feedback: feedback.length
      ? feedback.map((f) => `- On "${f.lessonTitle}": ${f.content}`).join('\n')
      : '(no feedback yet)',
    materials_note: materialsNote(countMaterials(db, goal.id)) || '(none attached)',
    title: spec.title,
    why: spec.goal || '(not given)',
    prerequisites: bullets(spec.prerequisites),
    topics: bullets(spec.topics),
    objectives: bullets(spec.objectives),
    materials: bullets(
      spec.materials.map(
        (m) => `${materialName.get(m.materialId) ?? 'material'} (id ${m.materialId}): ${m.use}`
      )
    ),
    sources: bullets(spec.sources.map((s) => `${s.title}: ${s.url}`))
  })

  return { goalId: goal.id, system: renderPrompt('lesson-writer/system.md'), input }
}

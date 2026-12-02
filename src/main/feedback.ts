import { z } from 'zod'
import { runAgent } from './agent/runAgent'
import { getDb } from './db'
import { handle, Id } from './ipc'
import * as plan from './db/planRepo'
import * as repo from './db/repo'
import { renderPrompt } from './prompts'
import { getSettingsView } from './settings'

/** The profile is meant to stay short; reject updates that would bloat it. */
export const MAX_PROFILE_CHARS = 1500

const Decision = z.union([
  z.object({ action: z.literal('none') }),
  z.object({ action: z.literal('update'), profile: z.string() })
])

/**
 * Parses the model's reply to feedback/profile-update.md. Returns the new profile, or
 * null to leave it unchanged (also for anything malformed or too long).
 */
export function parseProfileDecision(reply: string, current: string): string | null {
  const json = reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1)
  let decision: z.infer<typeof Decision>
  try {
    decision = Decision.parse(JSON.parse(json))
  } catch {
    return null
  }
  if (decision.action !== 'update') return null
  const profile = decision.profile.trim()
  if (!profile || profile === current.trim() || profile.length > MAX_PROFILE_CHARS) return null
  return profile
}

export interface FeedbackContext {
  lessonTitle: string
  goalTitle: string
  feedback: string
}

export interface ProfileUpdaterDeps {
  read: () => string
  write: (profile: string) => void
  /** Asks the model; returns the new profile, or null to keep the current one. */
  decide: (current: string, ctx: FeedbackContext) => Promise<string | null>
}

/** How many times to re-decide when the profile changed while the model was thinking. */
const MAX_ATTEMPTS = 2

/**
 * Applies feedback to the profile one submission at a time. Each update reads the profile,
 * asks the model, and writes only if the profile hasn't changed in the meantime (another
 * update, or an edit in Settings); if it has, it decides again on the new profile.
 */
export function createProfileUpdater(
  deps: ProfileUpdaterDeps
): (ctx: FeedbackContext) => Promise<boolean> {
  let queue: Promise<unknown> = Promise.resolve()
  const apply = async (ctx: FeedbackContext): Promise<boolean> => {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const before = deps.read()
      const next = await deps.decide(before, ctx)
      if (next === null) return false
      if (deps.read() !== before) continue
      deps.write(next)
      return true
    }
    return false
  }
  return (ctx) => {
    const job = queue.then(() => apply(ctx))
    queue = job.catch(() => undefined)
    return job
  }
}

/** Asks the model (provider from Settings) whether the profile should change. */
async function decideWithModel(current: string, ctx: FeedbackContext): Promise<string | null> {
  const { provider } = await getSettingsView()
  let reply = ''
  await runAgent({
    provider,
    task: 'profile',
    system: 'You keep a learner profile concise and accurate. Reply with JSON only.',
    history: [
      {
        role: 'user',
        content: renderPrompt('feedback/profile-update.md', {
          lesson_title: ctx.lessonTitle,
          goal_title: ctx.goalTitle,
          current_profile: current.trim() || '(empty)',
          feedback: ctx.feedback
        })
      }
    ],
    tools: [],
    web: false,
    effort: 'low',
    maxSteps: 1,
    signal: new AbortController().signal,
    onText: (t) => {
      reply += t
    },
    onStepReset: (discarded) => {
      reply = reply.slice(0, reply.length - discarded.length)
    }
  })
  return parseProfileDecision(reply, current)
}

const FeedbackArgs = z.tuple([Id, z.string().max(5000)])

export function registerFeedbackIpc(): void {
  const updateProfile = createProfileUpdater({
    read: () => repo.getLearnerProfile(getDb()),
    write: (profile) => repo.setLearnerProfile(getDb(), profile),
    decide: decideWithModel
  })

  /** Saves feedback on a lesson; in the background, may fold lasting points into the profile. */
  handle('lessons:feedback', FeedbackArgs, ([lessonId, text]) => {
    const feedback = text.trim()
    if (!feedback) return
    const db = getDb()
    const lesson = repo.getLesson(db, lessonId)
    if (!lesson) throw new Error('Lesson not found')
    plan.addLessonFeedback(db, lesson.id, feedback)
    // Test goals (scripted, see shared/testMode.ts) never change the real profile.
    if (repo.isTestGoal(db, lesson.goalId)) return
    void updateProfile({ lessonTitle: lesson.title, goalTitle: lesson.goalTitle, feedback }).catch(
      (err) => console.error('[feedback] profile update failed', err)
    )
  })
}

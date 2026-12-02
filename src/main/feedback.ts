import { ipcMain } from 'electron'
import { z } from 'zod'
import { runAgent } from './agent/runAgent'
import { getDb } from './db'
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

async function maybeUpdateProfile(lessonId: string, feedback: string): Promise<void> {
  const db = getDb()
  const lesson = repo.getLesson(db, lessonId)
  if (!lesson) return
  const current = repo.getLearnerProfile(db)
  const { provider } = await getSettingsView()
  let reply = ''
  await runAgent({
    provider,
    system: 'You keep a learner profile concise and accurate. Reply with JSON only.',
    history: [
      {
        role: 'user',
        content: renderPrompt('feedback/profile-update.md', {
          lesson_title: lesson.title,
          goal_title: lesson.goalTitle,
          current_profile: current.trim() || '(empty)',
          feedback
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
    }
  })
  const updated = parseProfileDecision(reply, current)
  if (updated) repo.setLearnerProfile(db, updated)
}

export function registerFeedbackIpc(): void {
  /** Saves feedback on a lesson; in the background, may fold lasting points into the profile. */
  ipcMain.handle('lessons:feedback', (_e, lessonId: unknown, text: unknown) => {
    if (typeof lessonId !== 'string' || typeof text !== 'string' || text.length > 5000) {
      throw new Error('Invalid input')
    }
    const feedback = text.trim()
    if (!feedback) return
    const db = getDb()
    if (!repo.getLesson(db, lessonId)) throw new Error('Lesson not found')
    plan.addLessonFeedback(db, lessonId, feedback)
    void maybeUpdateProfile(lessonId, feedback).catch((err) =>
      console.error('[feedback] profile update failed', err)
    )
  })
}

import { API_MODEL } from '../../shared/chat'
import type { LessonWriteEvent } from '../../shared/data'
import type { AgentProvider, AgentTool, RunAgentOptions, RunAgentResult } from '../agent/types'
import type { Db } from '../db/client'
import {
  resetLessonContent,
  saveWriteDraft,
  saveWrittenLesson,
  setWriteState
} from '../db/lessonRepo'
import * as repo from '../db/repo'
import { SaveThrottle } from '../planner/liveText'
import type { WriterTurn } from './context'
import { LessonDraft } from './draft'

/** Live text is sent to the renderer at most this often (ms); the full text each time. */
export const DELTA_INTERVAL_MS = 120

export const STOPPED_MESSAGE = 'Stopped. The lesson was not saved.'

export const TRUNCATED_MESSAGE =
  'The lesson got too long and was cut off, so it was not saved. Retry: the writer will be asked again (feedback like "shorter lessons" helps).'

export interface LessonWriterDeps {
  db: () => Db
  /** The provider for this goal (the fake for test goals). */
  provider: (goalId: string) => Promise<AgentProvider>
  runAgent: (opts: RunAgentOptions) => Promise<RunAgentResult>
  buildTurn: (db: Db, lessonId: string) => WriterTurn
  tools: (db: Db, goalId: string) => AgentTool[]
  emit: (ev: LessonWriteEvent) => void
  now?: () => number
}

export interface LessonWriter {
  /**
   * Starts writing a planned lesson; joins the run if one is already going, and does
   * nothing if the lesson already has content. Resolves when that write finishes
   * (successfully or not); callers that only need to start it can ignore the promise.
   */
  write: (lessonId: string) => Promise<void>
  /** Discards a written lesson's content and writes it again. Refuses while writing. */
  rewrite: (lessonId: string) => Promise<void>
  isWriting: (lessonId: string) => boolean
  /** Stops a write in progress; nothing is saved. */
  stop: (lessonId: string) => void
}

/**
 * One write per lesson at a time. The lesson is saved only when the writer finishes
 * normally; errors, stops and cut-off lessons leave it 'planned' and emit an error event.
 */
export function createLessonWriter(deps: LessonWriterDeps): LessonWriter {
  const running = new Map<string, { controller: AbortController; done: Promise<void> }>()
  const now = deps.now ?? Date.now

  async function run(lessonId: string, controller: AbortController): Promise<void> {
    const db = deps.db()
    setWriteState(db, lessonId, 'running')
    const draft = new LessonDraft()
    // The draft so far is saved every few seconds (not as the lesson), so a reopened page
    // or one after a restart can show it.
    const throttle = new SaveThrottle(now)
    const saveDraft = (force = false): void => {
      if (throttle.due(force)) saveWriteDraft(db, lessonId, draft.value)
    }
    let lastDelta = 0
    let pending: ReturnType<typeof setTimeout> | null = null
    const sendDelta = (): void => {
      if (pending) clearTimeout(pending)
      pending = null
      lastDelta = now()
      deps.emit({ lessonId, type: 'delta', text: draft.value })
    }
    // Throttled: the full text is re-sent each time, so per-token sends would be quadratic.
    const delta = (): void => {
      if (now() - lastDelta >= DELTA_INTERVAL_MS) sendDelta()
      else if (!pending) pending = setTimeout(sendDelta, DELTA_INTERVAL_MS)
    }

    try {
      const turn = deps.buildTurn(db, lessonId)
      const provider = await deps.provider(turn.goalId)
      if (controller.signal.aborted) throw new Error('Stopped.')
      const result = await deps.runAgent({
        provider,
        task: 'lesson-writer',
        system: turn.system,
        history: [{ role: 'user', content: turn.input }],
        tools: deps.tools(db, turn.goalId),
        web: true,
        effort: 'high',
        maxSteps: 40,
        signal: controller.signal,
        onText: (text) => {
          draft.append(text)
          delta()
          saveDraft()
        },
        onStepReset: (discarded) => {
          draft.discard(discarded)
          delta()
          saveDraft(true)
        },
        onActivity: (label) => {
          draft.toolStarted()
          sendDelta()
          saveDraft(true)
          deps.emit({ lessonId, type: 'activity', label })
        }
      })
      if (pending) clearTimeout(pending)
      if (controller.signal.aborted) throw new Error('Stopped.')
      // A cut-off lesson is worse than none: it would read as finished.
      if (result.truncated) throw new Error(TRUNCATED_MESSAGE)
      const markdown = draft.value.trim()
      if (!markdown) throw new Error('The writer finished without writing a lesson. Retry.')
      saveWrittenLesson(
        db,
        lessonId,
        markdown,
        provider === 'fake'
          ? 'fake (test goal)'
          : `${provider === 'api' ? API_MODEL : 'claude-code'} (${provider})`
      )
      deps.emit({ lessonId, type: 'delta', text: markdown })
      deps.emit({ lessonId, type: 'done' })
    } catch (err) {
      if (pending) clearTimeout(pending)
      const stopped = controller.signal.aborted
      const message = stopped ? STOPPED_MESSAGE : err instanceof Error ? err.message : String(err)
      if (!stopped) console.error('[lesson writer]', err)
      // The draft is kept (as a draft) so the page can still show what was written.
      try {
        saveDraft(true)
        setWriteState(db, lessonId, stopped ? 'interrupted' : 'error', stopped ? null : message)
      } catch (saveErr) {
        console.error('[lesson writer]', saveErr)
      }
      deps.emit({ lessonId, type: 'error', message })
    }
  }

  function start(lessonId: string): Promise<void> {
    const existing = running.get(lessonId)
    if (existing) return existing.done
    const controller = new AbortController()
    const done = run(lessonId, controller).finally(() => running.delete(lessonId))
    running.set(lessonId, { controller, done })
    return done
  }

  return {
    write(lessonId) {
      if (running.has(lessonId)) return running.get(lessonId)!.done
      const lesson = repo.getLesson(deps.db(), lessonId)
      if (!lesson) return Promise.reject(new Error('Lesson not found.'))
      if (lesson.status === 'ready') return Promise.resolve()
      return start(lessonId)
    },
    rewrite(lessonId) {
      if (running.has(lessonId)) {
        return Promise.reject(new Error('This lesson is being written right now.'))
      }
      if (!repo.getLesson(deps.db(), lessonId)) {
        return Promise.reject(new Error('Lesson not found.'))
      }
      resetLessonContent(deps.db(), lessonId)
      return start(lessonId)
    },
    isWriting: (lessonId) => running.has(lessonId),
    stop(lessonId) {
      running.get(lessonId)?.controller.abort()
    }
  }
}

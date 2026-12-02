import { useState } from 'react'
import type { LessonSummary } from '../../../shared/data'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { Menu } from '../components/Menu'
import {
  availableLessonActions,
  hasProgress,
  LESSON_ACTION_LABEL,
  progressWhenReopened,
  type LessonAction
} from './lessonActions'

/** The "⋯" menu on one lesson of the path: reorder, (un)complete, rewrite, delete. */
export function LessonMenu({
  lesson,
  index,
  count,
  onChanged
}: {
  lesson: LessonSummary
  index: number
  count: number
  onChanged: () => void
}): React.JSX.Element {
  const [dialog, setDialog] = useState<'rewrite' | 'delete' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const act = (fn: () => Promise<unknown>): void => {
    setError(null)
    fn().then(onChanged, (e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }

  const run = (a: LessonAction): void => {
    switch (a) {
      case 'up':
        return act(() => window.api.lessons.move(lesson.id, index - 1))
      case 'down':
        return act(() => window.api.lessons.move(lesson.id, index + 1))
      case 'complete':
        return act(() => window.api.lessons.setProgress(lesson.id, 'completed'))
      case 'uncomplete':
        return act(() => window.api.lessons.setProgress(lesson.id, progressWhenReopened(lesson)))
      case 'rewrite':
      case 'delete':
        return setDialog(a)
    }
  }

  return (
    <>
      <Menu
        className="path-step__menu"
        label={`Actions for "${lesson.title}"`}
        items={availableLessonActions(lesson, index, count).map((a) => ({
          label: LESSON_ACTION_LABEL[a],
          danger: a === 'delete',
          onSelect: () => run(a)
        }))}
      />
      {error ? (
        <span className="form__error path-step__error" role="alert">
          {error}
        </span>
      ) : null}
      {dialog === 'rewrite' ? (
        <ConfirmDialog
          title="Rewrite this lesson?"
          confirmLabel="Rewrite"
          onConfirm={async () => {
            await window.api.lessons.rewrite(lesson.id)
            onChanged()
          }}
          onClose={() => setDialog(null)}
        >
          <p>
            The current content of <strong>{lesson.title}</strong> is discarded and the lesson is
            written again from its plan. Your progress and tutor chats are kept.
          </p>
        </ConfirmDialog>
      ) : null}
      {dialog === 'delete' ? (
        <ConfirmDialog
          title="Delete this lesson?"
          confirmLabel="Delete lesson"
          danger
          acknowledge={
            hasProgress(lesson)
              ? 'Also delete my progress, study time and tutor chats for it'
              : undefined
          }
          onConfirm={async () => {
            await window.api.lessons.delete(lesson.id)
            onChanged()
          }}
          onClose={() => setDialog(null)}
        >
          <p>
            <strong>{lesson.title}</strong> is removed from the plan
            {hasProgress(lesson) ? ', along with your progress on it' : ''}. This can&apos;t be
            undone.
          </p>
        </ConfirmDialog>
      ) : null}
    </>
  )
}

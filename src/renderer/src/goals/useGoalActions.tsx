import { useState, type ReactNode } from 'react'
import type { GoalStatus } from '../../../shared/data'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { GoalDialog } from './GoalDialog'
import { statusFor, type GoalAction } from './goalActionList'

export interface GoalActionTarget {
  id: string
  title: string
  description: string
  status: GoalStatus
  lessonCount: number
}

export interface GoalActionsApi {
  /** Runs an action; dialogs (edit, delete) open as needed. */
  run: (action: GoalAction) => void
  /** Render this somewhere in the component using the hook (dialogs live here). */
  dialogs: ReactNode
  /** A status change is in flight. */
  pending: boolean
  error: string | null
}

/**
 * Runs goal actions (rename, edit, status changes, delete) for any UI that shows them,
 * so the home card menu, the path sidebar and the Manage page behave the same.
 * `onRename` lets a page rename inline; without it, Rename opens the edit dialog.
 */
export function useGoalActions(
  goal: GoalActionTarget,
  {
    onChanged,
    onDeleted,
    onRename
  }: { onChanged: () => void; onDeleted: () => void; onRename?: () => void }
): GoalActionsApi {
  const [dialog, setDialog] = useState<'edit' | 'delete' | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = (action: GoalAction): void => {
    const status = statusFor(action)
    if (status) {
      setPending(true)
      setError(null)
      window.api.goals.update(goal.id, { status }).then(
        () => {
          setPending(false)
          onChanged()
        },
        (e: unknown) => {
          setPending(false)
          setError(e instanceof Error ? e.message : String(e))
        }
      )
    } else if (action === 'rename' && onRename) onRename()
    else if (action === 'rename' || action === 'edit') setDialog('edit')
    else if (action === 'delete') setDialog('delete')
  }

  const dialogs =
    dialog === 'edit' ? (
      <GoalDialog
        initial={{ title: goal.title, description: goal.description }}
        onClose={() => setDialog(null)}
        onSubmit={async (v) => {
          await window.api.goals.update(goal.id, { title: v.title, description: v.description })
          setDialog(null)
          onChanged()
        }}
      />
    ) : dialog === 'delete' ? (
      <ConfirmDialog
        title="Delete this goal?"
        confirmLabel="Delete goal"
        danger
        acknowledge={
          goal.lessonCount
            ? `Also delete its ${goal.lessonCount} lesson${goal.lessonCount === 1 ? '' : 's'}, progress, tutor chats and attached files`
            : undefined
        }
        onConfirm={async () => {
          await window.api.goals.delete(goal.id)
          onDeleted()
        }}
        onClose={() => setDialog(null)}
      >
        <p>
          <strong>{goal.title}</strong> will be deleted with everything in it: its lesson plan,
          lessons, progress, tutor conversations and attached files. This can&apos;t be undone.
        </p>
        {goal.status !== 'archived' ? (
          <p className="muted">To hide it without losing anything, archive it instead.</p>
        ) : null}
      </ConfirmDialog>
    ) : null

  return { run, dialogs, pending, error }
}

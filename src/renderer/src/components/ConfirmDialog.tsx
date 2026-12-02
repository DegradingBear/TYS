import { useState, type ReactNode } from 'react'
import { Modal } from './Modal'

/**
 * Asks before doing something hard to undo. `onConfirm` runs with a pending state; the
 * dialog closes only if it succeeds, otherwise the error is shown. With `acknowledge`, the
 * confirm button stays disabled until the learner ticks that statement (for actions that
 * also destroy progress).
 */
export function ConfirmDialog({
  title,
  children,
  confirmLabel = 'Confirm',
  danger,
  acknowledge,
  onConfirm,
  onClose
}: {
  title: string
  /** What will happen, in plain words. */
  children: ReactNode
  confirmLabel?: string
  danger?: boolean
  acknowledge?: string
  onConfirm: () => Promise<void>
  onClose: () => void
}): React.JSX.Element {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ack, setAck] = useState(false)

  return (
    <Modal title={title} onClose={onClose} className="modal--confirm">
      <div className="confirm">
        <div className="confirm__body">{children}</div>
        {acknowledge ? (
          <label className="confirm__ack">
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
            {acknowledge}
          </label>
        ) : null}
        {error ? <p className="form__error">{error}</p> : null}
        <div className="form__actions">
          <button type="button" className="btn" onClick={onClose} disabled={pending}>
            Cancel
          </button>
          <button
            type="button"
            autoFocus={!acknowledge}
            className={danger ? 'btn btn--danger' : 'btn btn--primary'}
            disabled={pending || (!!acknowledge && !ack)}
            onClick={() => {
              setPending(true)
              setError(null)
              onConfirm().then(onClose, (e: unknown) => {
                setError(e instanceof Error ? e.message : String(e))
                setPending(false)
              })
            }}
          >
            {pending ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  )
}

/** A button that opens a ConfirmDialog before running `onConfirm`. */
export function ConfirmButton({
  children,
  className = 'btn btn--small',
  title,
  message,
  confirmLabel,
  danger,
  acknowledge,
  onConfirm
}: {
  children: ReactNode
  className?: string
  title: string
  message: ReactNode
  confirmLabel?: string
  danger?: boolean
  acknowledge?: string
  onConfirm: () => Promise<void>
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {children}
      </button>
      {open ? (
        <ConfirmDialog
          title={title}
          confirmLabel={confirmLabel}
          danger={danger}
          acknowledge={acknowledge}
          onConfirm={onConfirm}
          onClose={() => setOpen(false)}
        >
          {message}
        </ConfirmDialog>
      ) : null}
    </>
  )
}

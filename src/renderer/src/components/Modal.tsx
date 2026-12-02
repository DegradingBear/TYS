import { useEffect, useId, useRef, type ReactNode } from 'react'
import { CloseIcon } from '../chat/icons'
import { IconButton } from './IconButton'

/** A native <dialog> shown modally. Escape, the close button or a backdrop click closes it. */
export function Modal({
  title,
  onClose,
  children,
  className
}: {
  title: string
  onClose: () => void
  children: ReactNode
  className?: string
}): React.JSX.Element {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className={className ? `modal ${className}` : 'modal'}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.close()
      }}
      aria-labelledby={titleId}
    >
      <div className="modal__inner">
        <header className="modal__header">
          <h2 id={titleId}>{title}</h2>
          <IconButton label="Close" onClick={() => ref.current?.close()}>
            <CloseIcon />
          </IconButton>
        </header>
        {children}
      </div>
    </dialog>
  )
}

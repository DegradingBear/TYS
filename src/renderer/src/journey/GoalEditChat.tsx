import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { openWidget, plannerOwesReply, type PlanItem, type PlanState } from '../../../shared/plan'
import { CloseIcon, SendIcon, StopIcon } from '../chat/icons'
import { IconButton } from '../components/IconButton'
import { Markdown } from '../markdown/Markdown'
import { useNav } from '../nav'
import { ChoiceWidget } from '../plan/widgets'
import './goalEditChat.css'

/** Messages shown before "Show earlier". */
const VISIBLE = 4
/** Lesson-path reloads are batched: one planner turn can change many things in a row. */
const CHANGE_DEBOUNCE_MS = 250

/**
 * A compact chat for tweaking a goal after its plan was accepted ("add a lesson on X",
 * "I already know sets"). It is the goal's planning conversation, so the planner edits
 * the lessons directly (stage 5) and the exchange also appears in the full plan chat.
 * `onChanged` fires (debounced) whenever the planner changes something, so the caller
 * can reload the lesson list.
 */
export function GoalEditChat({
  goalId,
  onChanged,
  onClose
}: {
  goalId: string
  onChanged?: () => void
  onClose: () => void
}): React.JSX.Element | null {
  const { navigate } = useNav()
  const [state, setState] = useState<PlanState | null>(null)
  const [live, setLive] = useState<{ itemId: string; text: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)
  const onChangedRef = useRef(onChanged)
  useLayoutEffect(() => {
    onChangedRef.current = onChanged
  })

  useEffect(() => {
    let latest = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const notify = (): void => {
      clearTimeout(timer)
      timer = setTimeout(() => onChangedRef.current?.(), CHANGE_DEBOUNCE_MS)
    }
    const refresh = (after?: () => void): void => {
      const seq = ++latest
      void window.api.plan.get(goalId).then((s) => {
        if (seq !== latest) return
        setState(s)
        after?.()
      })
    }
    refresh()
    const off = window.api.plan.onEvent((ev) => {
      if (ev.goalId !== goalId) return
      if (ev.type === 'delta') return setLive({ itemId: ev.itemId, text: ev.text })
      if (ev.type === 'error') setError(ev.message)
      if (ev.type === 'changed' || ev.type === 'done') notify()
      refresh(ev.type === 'done' ? () => setLive(null) : undefined)
    })
    return () => {
      off()
      clearTimeout(timer)
    }
  }, [goalId])

  useLayoutEffect(() => {
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
  }, [state, live])

  if (!state) return null
  const busy = state.busy
  const disabled = busy || sending

  const send = async (reply: {
    text?: string
    pick?: { itemId: string; index: number }
  }): Promise<void> => {
    if (disabled) return
    setError(null)
    setSending(true)
    try {
      await window.api.plan.send(goalId, reply)
      if (reply.text) setDraft('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSending(false)
    }
  }

  const retry = (): void => {
    setError(null)
    void window.api.plan
      .retry(goalId)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }

  const openPlan = (): void => navigate({ page: 'plan', goalId })
  const header = (
    <header className="goal-edit__head">
      <h3 className="goal-edit__title">Change this plan</h3>
      <IconButton label="Close" small onClick={onClose}>
        <CloseIcon />
      </IconButton>
    </header>
  )

  // While a plan is still being drafted, edits belong in the full plan chat.
  if (state.planStatus === 'planning') {
    return (
      <section className="goal-edit" aria-label="Change this plan">
        {header}
        <p className="muted goal-edit__note">
          The plan isn&apos;t finished yet.{' '}
          <button type="button" className="link" onClick={openPlan}>
            Open the plan chat
          </button>
        </p>
      </section>
    )
  }

  // Only the conversation since the plan was proposed: the planning chatter before it
  // belongs to the full plan chat.
  const lastPlan = state.items.map((i) => i.kind).lastIndexOf('plan')
  const messages = state.items
    .slice(lastPlan + 1)
    .filter((i) => (i.kind === 'text' && i.content.trim()) || i.kind === 'choice')
  const hidden = expanded ? 0 : Math.max(0, messages.length - VISIBLE)
  const shown = messages.slice(hidden)
  const openWidgetId = busy ? null : (openWidget(state.items)?.id ?? null)
  const liveUnlisted = live && !state.items.some((i) => i.id === live.itemId) ? live : null
  const lastActivity = busy
    ? [...state.items].reverse().find((i) => i.kind === 'activity')?.content
    : undefined
  const owesReply = plannerOwesReply(state)
  const failure = error ?? state.run.error

  return (
    <section className="goal-edit" aria-label="Change this plan">
      {header}
      <div className="goal-edit__scroll" ref={scroller}>
        {hidden ? (
          <button type="button" className="link goal-edit__more" onClick={() => setExpanded(true)}>
            Show {hidden} earlier message{hidden === 1 ? '' : 's'}
          </button>
        ) : null}
        {!messages.length && !busy ? (
          <p className="muted goal-edit__note">
            Add a lesson, skip one you already know, or change the focus.
          </p>
        ) : null}
        {shown.map((item) => (
          <MessageView
            key={item.id}
            item={item}
            liveText={live?.itemId === item.id ? live.text : undefined}
            interactive={item.id === openWidgetId}
            onPick={(index) => void send({ pick: { itemId: item.id, index } })}
          />
        ))}
        {liveUnlisted ? (
          <div className="goal-edit__msg goal-edit__msg--assistant">
            <Markdown content={liveUnlisted.text} streaming />
          </div>
        ) : null}
        {busy ? (
          <div className="goal-edit__activity" aria-live="polite">
            {lastActivity ?? 'Working…'}
          </div>
        ) : null}
        {owesReply || (!busy && error) ? (
          <div className="goal-edit__retry">
            <span className={failure ? 'form__error' : 'muted'}>
              {failure ??
                (state.run.state === 'interrupted'
                  ? 'The planner was interrupted.'
                  : 'The planner hasn’t replied yet.')}
            </span>
            {owesReply ? (
              <button type="button" className="btn btn--small" onClick={retry}>
                {state.run.state === 'error' ? 'Retry' : 'Resume'}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      <form
        className="chat__composer goal-edit__composer"
        onSubmit={(e) => {
          e.preventDefault()
          if (draft.trim()) void send({ text: draft })
        }}
      >
        <textarea
          className="chat__input"
          rows={2}
          value={draft}
          autoFocus
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              if (draft.trim()) void send({ text: draft })
            }
          }}
          placeholder={busy ? 'Making changes…' : 'Ask for a change…'}
          aria-label="Ask for a change to this goal"
        />
        {busy ? (
          <button
            type="button"
            className="chat__send chat__send--stop"
            onClick={() => void window.api.plan.cancel(goalId)}
            aria-label="Stop"
          >
            <StopIcon />
          </button>
        ) : (
          <button
            type="submit"
            className="chat__send"
            disabled={!draft.trim() || sending}
            aria-label="Send"
          >
            <SendIcon />
          </button>
        )}
      </form>
    </section>
  )
}

function MessageView({
  item,
  liveText,
  interactive,
  onPick
}: {
  item: PlanItem
  liveText?: string
  interactive: boolean
  onPick: (index: number) => void
}): React.JSX.Element | null {
  if (item.kind === 'choice') {
    return (
      <div className="goal-edit__choice">
        <ChoiceWidget data={item.data} interactive={interactive} onPick={onPick} />
      </div>
    )
  }
  if (item.kind !== 'text') return null
  if (item.role === 'user') {
    return <div className="goal-edit__msg goal-edit__msg--user">{item.content}</div>
  }
  return (
    <div className="goal-edit__msg goal-edit__msg--assistant">
      <Markdown
        content={liveText && liveText.length >= item.content.length ? liveText : item.content}
        streaming={liveText !== undefined}
      />
    </div>
  )
}

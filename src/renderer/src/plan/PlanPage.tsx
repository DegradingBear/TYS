import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { openWidget, plannerOwesReply, type PlanItem, type PlanState } from '../../../shared/plan'
import { TopBar } from '../components/TopBar'
import { Markdown } from '../markdown/Markdown'
import { useNav } from '../nav'
import { ConceptMap } from './ConceptMap'
import { ChoiceWidget, PlanCard, Spectrum } from './widgets'

type Group = { type: 'item'; item: PlanItem } | { type: 'activity'; items: PlanItem[] }

/** Consecutive activity lines are shown together as one compact block. */
function groupItems(items: PlanItem[]): Group[] {
  const out: Group[] = []
  for (const item of items) {
    const last = out[out.length - 1]
    if (item.kind === 'activity') {
      if (last?.type === 'activity') last.items.push(item)
      else out.push({ type: 'activity', items: [item] })
    } else out.push({ type: 'item', item })
  }
  return out
}

/**
 * The lesson-plan conversation for a goal: the planner asks, researches, maps concepts and
 * proposes lessons. There is no chat box: each thing the planner asks is answered in place
 * (a question gets an answer form under it, a scale or choice is clicked, a proposed plan
 * is accepted or sent back with changes).
 */
export function PlanPage({ goalId }: { goalId: string }): React.JSX.Element {
  const { navigate } = useNav()
  const [state, setState] = useState<PlanState | null>(null)
  // The planner message currently streaming (its full text so far), ahead of what's saved.
  const [live, setLive] = useState<{ itemId: string; text: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  // The open widget or plan the learner chose to answer in their own words instead.
  const [freeAnswerFor, setFreeAnswerFor] = useState<string | null>(null)
  // null: the default, which is open while planning and closed once the plan is accepted.
  const [mapChoice, setMapChoice] = useState<boolean | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const stick = useRef(true)

  useEffect(() => {
    // Refreshes can resolve out of order: only the newest request may update the page.
    let latest = 0
    const refresh = (after?: () => void): void => {
      const seq = ++latest
      void window.api.plan.get(goalId).then((s) => {
        if (seq !== latest) return
        setState(s)
        after?.()
      })
    }
    refresh()
    return window.api.plan.onEvent((ev) => {
      if (ev.goalId !== goalId) return
      if (ev.type === 'delta') return setLive({ itemId: ev.itemId, text: ev.text })
      if (ev.type === 'error') setError(ev.message)
      // The live text is only dropped once the run is over and the saved text is loaded.
      refresh(ev.type === 'done' ? () => setLive(null) : undefined)
    })
  }, [goalId])

  useLayoutEffect(() => {
    const el = scroller.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [state, live])

  /** Resolves true once sent, so an answer form only clears on success. */
  const send = async (reply: {
    text?: string
    pick?: { itemId: string; index: number }
  }): Promise<boolean> => {
    setError(null)
    try {
      await window.api.plan.send(goalId, reply)
      setFreeAnswerFor(null)
      stick.current = true
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return false
    }
  }
  const sendText = (text: string): Promise<boolean> => send({ text })

  const accept = async (): Promise<void> => {
    try {
      await window.api.plan.accept(goalId)
      navigate({ page: 'goal', goalId })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  if (!state) return <div className="page" />
  const busy = state.busy
  const items = state.items
  const lastPlanId = [...items].reverse().find((i) => i.kind === 'plan')?.id
  const openWidgetId = busy ? null : (openWidget(items)?.id ?? null)
  const owesReply = plannerOwesReply(state)
  const failure = error ?? state.run.error
  // A streamed message whose saved item hasn't been loaded yet is shown at the end.
  const liveUnlisted = live && !items.some((i) => i.id === live.itemId) ? live : null
  const groups = groupItems(items)
  const mapOpen = mapChoice ?? state.planStatus !== 'accepted'
  const lastItem = [...items].reverse().find((i) => i.kind !== 'activity')
  // The planner ended its turn with a question: it's answered in a form under it.
  const questionId =
    !busy && !owesReply && lastItem?.kind === 'text' && lastItem.role === 'assistant'
      ? lastItem.id
      : null
  const canAcceptPlan = !!lastPlanId && !!state.draft && !busy
  // What the learner can answer in their own words instead of clicking.
  const freeAnswerTarget = openWidgetId ?? (canAcceptPlan ? lastPlanId : null)

  /** The reply area shown inside or under an item, if that item is waiting for the learner. */
  const replyFor = (item: PlanItem): ReactNode => {
    if (item.id === questionId) return <AnswerForm label="Your answer" onSend={sendText} />
    if (item.id !== freeAnswerTarget) return null
    if (freeAnswerFor === item.id) {
      return (
        <AnswerForm
          label={item.kind === 'plan' ? 'What should change?' : 'Your answer'}
          onSend={sendText}
          onCancel={() => setFreeAnswerFor(null)}
        />
      )
    }
    return (
      <button
        type="button"
        className="btn btn--small btn--ghost plan-own-words"
        onClick={() => setFreeAnswerFor(item.id)}
      >
        {item.kind === 'plan' ? 'Ask for changes' : 'Answer in my own words'}
      </button>
    )
  }

  return (
    <div className="page">
      <TopBar
        crumbs={[
          { label: 'Goals', to: { page: 'home' } },
          { label: state.goalTitle, to: { page: 'goal', goalId } },
          { label: 'Lesson plan' }
        ]}
      >
        {state.concepts.length ? (
          <button
            type="button"
            className="btn btn--small btn--ghost"
            aria-pressed={mapOpen}
            onClick={() => setMapChoice(!mapOpen)}
          >
            Concept map
          </button>
        ) : null}
      </TopBar>
      <div className="plan-layout">
        <div className="plan-chat">
          <div
            className="plan-chat__scroll"
            ref={scroller}
            onScroll={(e) => {
              const el = e.currentTarget
              stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
            }}
          >
            <div className="plan-chat__items">
              {groups.map((g, gi) =>
                g.type === 'activity' ? (
                  <ActivityGroup
                    key={g.items[0].id}
                    items={g.items}
                    live={busy && gi === groups.length - 1}
                  />
                ) : (
                  <PlanItemView
                    key={g.item.id}
                    item={g.item}
                    liveText={live?.itemId === g.item.id ? live.text : undefined}
                    interactive={g.item.id === openWidgetId}
                    onPick={(index) => void send({ pick: { itemId: g.item.id, index } })}
                    // While asking for changes, Continue is the one primary action.
                    canAccept={
                      g.item.id === lastPlanId && canAcceptPlan && freeAnswerFor !== g.item.id
                    }
                    onAccept={() => void accept()}
                    reply={replyFor(g.item)}
                  />
                )
              )}
              {liveUnlisted ? (
                <div className="plan-msg plan-msg--assistant">
                  <Markdown content={liveUnlisted.text} streaming />
                </div>
              ) : null}
              {busy ? (
                <div className="plan-busy">
                  {!live ? <span className="plan-working">Working…</span> : null}
                  <button
                    type="button"
                    className="btn btn--small btn--ghost"
                    onClick={() => void window.api.plan.cancel(goalId)}
                  >
                    Stop
                  </button>
                </div>
              ) : null}
              {owesReply || (!busy && error) ? (
                <div className="msg__retry">
                  <span className={failure ? 'form__error' : 'muted'}>
                    {failure ??
                      (state.run.state === 'interrupted'
                        ? 'The planner was interrupted.'
                        : 'The planner hasn’t replied yet.')}
                  </span>
                  {owesReply ? (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null)
                        void window.api.plan
                          .retry(goalId)
                          .catch((e: unknown) =>
                            setError(e instanceof Error ? e.message : String(e))
                          )
                      }}
                    >
                      {state.run.state === 'error' ? 'Retry' : 'Resume'}
                    </button>
                  ) : null}
                </div>
              ) : null}
              {state.planStatus === 'accepted' && !state.draft ? (
                <p className="plan-accepted">
                  Plan accepted ·{' '}
                  <button
                    type="button"
                    className="link"
                    onClick={() => navigate({ page: 'goal', goalId })}
                  >
                    View lessons
                  </button>
                </p>
              ) : null}
            </div>
          </div>
        </div>
        {mapOpen && state.concepts.length ? <ConceptMap concepts={state.concepts} /> : null}
      </div>
    </div>
  )
}

function PlanItemView({
  item,
  liveText,
  interactive,
  onPick,
  canAccept,
  onAccept,
  reply
}: {
  item: PlanItem
  /** Streaming text for this message, ahead of the saved content. */
  liveText?: string
  interactive: boolean
  onPick: (index: number) => void
  canAccept: boolean
  onAccept: () => void
  /** The learner's way to answer this item, when it's waiting for them. */
  reply: ReactNode
}): React.JSX.Element | null {
  switch (item.kind) {
    case 'text': {
      if (item.role === 'user') return <div className="plan-msg plan-msg--user">{item.content}</div>
      const text = (
        <Markdown
          content={liveText && liveText.length >= item.content.length ? liveText : item.content}
          streaming={liveText !== undefined}
        />
      )
      // A question waiting for an answer is shown as a prompt card, like the widgets.
      return reply ? (
        <div className="plan-question">
          <div className="plan-msg">{text}</div>
          {reply}
        </div>
      ) : (
        <div className="plan-msg plan-msg--assistant">{text}</div>
      )
    }
    case 'spectrum':
      return (
        <Spectrum data={item.data} interactive={interactive} onPick={onPick}>
          {reply}
        </Spectrum>
      )
    case 'choice':
      return (
        <ChoiceWidget data={item.data} interactive={interactive} onPick={onPick}>
          {reply}
        </ChoiceWidget>
      )
    case 'plan':
      return <PlanCard data={item.data} canAccept={canAccept} onAccept={onAccept} reply={reply} />
    default:
      return null
  }
}

/**
 * The learner's typed answer to the planner: a short form with one submit button.
 * ⌘/Ctrl+Enter also submits; the text is kept if sending fails.
 */
function AnswerForm({
  label,
  onSend,
  onCancel
}: {
  label: string
  onSend: (text: string) => Promise<boolean>
  onCancel?: () => void
}): React.JSX.Element {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const submit = async (): Promise<void> => {
    if (!text.trim() || sending) return
    setSending(true)
    const ok = await onSend(text)
    setSending(false)
    if (ok) setText('')
  }
  return (
    <form
      className="plan-answer"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <textarea
        rows={3}
        value={text}
        autoFocus
        aria-label={label}
        disabled={sending}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            void submit()
          }
        }}
      />
      <div className="form__actions">
        {onCancel ? (
          <button type="button" className="btn btn--small btn--ghost" onClick={onCancel}>
            Cancel
          </button>
        ) : null}
        <button
          type="submit"
          className="btn btn--primary"
          disabled={!text.trim() || sending}
          title="⌘↩"
        >
          Continue
        </button>
      </div>
    </form>
  )
}

/**
 * The planner's research steps. Finished groups fold into one "N steps" line; a live group
 * shows only what's happening now.
 */
function ActivityGroup({ items, live }: { items: PlanItem[]; live: boolean }): React.JSX.Element {
  const [expanded, setExpanded] = useState(false)
  if (live && !expanded) {
    return (
      <div className="plan-activity plan-activity--live">
        <div className="plan-activity__line">{items[items.length - 1].content}</div>
      </div>
    )
  }
  return (
    <div className="plan-activity">
      <button
        type="button"
        className="plan-activity__toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((e) => !e)}
      >
        {items.length} step{items.length === 1 ? '' : 's'}
      </button>
      {expanded
        ? items.map((i) => (
            <div key={i.id} className="plan-activity__line">
              {i.content}
            </div>
          ))
        : null}
    </div>
  )
}

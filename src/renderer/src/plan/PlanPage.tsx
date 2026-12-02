import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PlanItem, PlanState } from '../../../shared/plan'
import { SendIcon, StopIcon } from '../chat/icons'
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

/** The lesson-plan chat for a goal: the planner asks, researches, maps concepts and proposes lessons. */
export function PlanPage({ goalId }: { goalId: string }): React.JSX.Element {
  const { navigate } = useNav()
  const [state, setState] = useState<PlanState | null>(null)
  const [streaming, setStreaming] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [mapOpen, setMapOpen] = useState(true)
  const scroller = useRef<HTMLDivElement>(null)
  const stick = useRef(true)

  useEffect(() => {
    void window.api.plan.get(goalId).then(setState)
    return window.api.plan.onEvent((ev) => {
      if (ev.goalId !== goalId) return
      if (ev.type === 'delta') return setStreaming((s) => s + ev.text)
      if (ev.type === 'error') setError(ev.message)
      // Saved text replaces the live stream when the planner moves on to a tool or finishes.
      if (ev.type === 'changed' || ev.type === 'done' || ev.type === 'error') {
        void window.api.plan.get(goalId).then((s) => {
          setState(s)
          setStreaming('')
        })
      }
    })
  }, [goalId])

  useLayoutEffect(() => {
    const el = scroller.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [state, streaming])

  const send = async (reply: {
    text?: string
    pick?: { itemId: string; index: number }
  }): Promise<void> => {
    setError(null)
    try {
      await window.api.plan.send(goalId, reply)
      setDraft('')
      stick.current = true
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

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
  // Only the newest unanswered widget can be clicked.
  const lastItem = items[items.length - 1]
  const openWidgetId =
    !busy && lastItem && (lastItem.kind === 'spectrum' || lastItem.kind === 'choice')
      ? lastItem.id
      : null
  const lastIsUser = lastItem?.role === 'user'
  const groups = groupItems(items)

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
          <button type="button" className="btn btn--small" onClick={() => setMapOpen((o) => !o)}>
            {mapOpen ? 'Hide' : 'Show'} concept map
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
                    interactive={g.item.id === openWidgetId}
                    onPick={(index) => void send({ pick: { itemId: g.item.id, index } })}
                    canAccept={g.item.id === lastPlanId && !!state.draft && !busy}
                    onAccept={() => void accept()}
                  />
                )
              )}
              {streaming ? (
                <div className="plan-msg plan-msg--assistant">
                  <Markdown content={streaming} />
                </div>
              ) : null}
              {busy && !streaming ? <div className="plan-working">Working…</div> : null}
              {!busy && error ? (
                <div className="msg__retry">
                  <span className="form__error">{error}</span>
                  {lastIsUser ? (
                    <button type="button" onClick={() => void window.api.plan.retry(goalId)}>
                      Retry
                    </button>
                  ) : null}
                </div>
              ) : null}
              {state.planStatus === 'accepted' && !state.draft ? (
                <div className="plan-accepted">
                  Plan accepted.{' '}
                  <button
                    type="button"
                    className="link"
                    onClick={() => navigate({ page: 'goal', goalId })}
                  >
                    Go to the goal&apos;s lessons
                  </button>
                </div>
              ) : null}
            </div>
          </div>
          <form
            className="chat__composer plan-chat__composer"
            onSubmit={(e) => {
              e.preventDefault()
              if (draft.trim() && !busy) void send({ text: draft })
            }}
          >
            <textarea
              className="chat__input"
              rows={1}
              value={draft}
              disabled={busy}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  if (draft.trim() && !busy) void send({ text: draft })
                }
              }}
              placeholder={
                busy
                  ? 'The planner is working…'
                  : openWidgetId
                    ? 'Click an option above, or answer in your own words…'
                    : 'Reply to the planner…'
              }
              aria-label="Message to the planner"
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
                disabled={!draft.trim()}
                aria-label="Send"
              >
                <SendIcon />
              </button>
            )}
          </form>
        </div>
        {mapOpen && state.concepts.length ? <ConceptMap concepts={state.concepts} /> : null}
      </div>
    </div>
  )
}

function PlanItemView({
  item,
  interactive,
  onPick,
  canAccept,
  onAccept
}: {
  item: PlanItem
  interactive: boolean
  onPick: (index: number) => void
  canAccept: boolean
  onAccept: () => void
}): React.JSX.Element | null {
  switch (item.kind) {
    case 'text':
      return item.role === 'user' ? (
        <div className="plan-msg plan-msg--user">{item.content}</div>
      ) : (
        <div className="plan-msg plan-msg--assistant">
          <Markdown content={item.content} />
        </div>
      )
    case 'spectrum':
      return <Spectrum data={item.data} interactive={interactive} onPick={onPick} />
    case 'choice':
      return <ChoiceWidget data={item.data} interactive={interactive} onPick={onPick} />
    case 'plan':
      return <PlanCard data={item.data} canAccept={canAccept} onAccept={onAccept} />
    default:
      return null
  }
}

const VISIBLE_ACTIVITY = 4

function ActivityGroup({ items, live }: { items: PlanItem[]; live: boolean }): React.JSX.Element {
  const [expanded, setExpanded] = useState(false)
  const hidden = expanded ? 0 : Math.max(0, items.length - VISIBLE_ACTIVITY)
  return (
    <div className={`plan-activity${live ? ' plan-activity--live' : ''}`}>
      {hidden ? (
        <button type="button" className="plan-activity__more" onClick={() => setExpanded(true)}>
          {hidden} earlier step{hidden === 1 ? '' : 's'}
        </button>
      ) : null}
      {items.slice(hidden).map((i) => (
        <div key={i.id} className="plan-activity__line">
          {i.content}
        </div>
      ))}
    </div>
  )
}

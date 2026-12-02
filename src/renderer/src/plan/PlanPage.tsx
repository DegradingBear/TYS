import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { openWidget, plannerOwesReply, type PlanItem, type PlanState } from '../../../shared/plan'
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
  // The planner message currently streaming (its full text so far), ahead of what's saved.
  const [live, setLive] = useState<{ itemId: string; text: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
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
  const openWidgetId = busy ? null : (openWidget(items)?.id ?? null)
  const owesReply = plannerOwesReply(state)
  const failure = error ?? state.run.error
  // A streamed message whose saved item hasn't been loaded yet is shown at the end.
  const liveUnlisted = live && !items.some((i) => i.id === live.itemId) ? live : null
  const groups = groupItems(items)
  const mapOpen = mapChoice ?? state.planStatus !== 'accepted'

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
                    canAccept={g.item.id === lastPlanId && !!state.draft && !busy}
                    onAccept={() => void accept()}
                  />
                )
              )}
              {liveUnlisted ? (
                <div className="plan-msg plan-msg--assistant">
                  <Markdown content={liveUnlisted.text} streaming />
                </div>
              ) : null}
              {busy && !live ? <div className="plan-working">Working…</div> : null}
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
  liveText,
  interactive,
  onPick,
  canAccept,
  onAccept
}: {
  item: PlanItem
  /** Streaming text for this message, ahead of the saved content. */
  liveText?: string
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
          <Markdown
            content={liveText && liveText.length >= item.content.length ? liveText : item.content}
            streaming={liveText !== undefined}
          />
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

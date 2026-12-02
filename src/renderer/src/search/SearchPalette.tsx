import { useEffect, useMemo, useRef, useState } from 'react'
import { SEARCH_GROUPS, type SearchGroup, type SearchResult } from '../../../shared/search'
import type { Route } from '../nav'
import { routeFor } from './routes'
import { snippetParts } from './snippet'
import './search.css'

const DEBOUNCE_MS = 120

const LABELS = new Map(SEARCH_GROUPS.map((g) => [g.kind, g.label]))

/** ⌘K palette: search everything, arrows to choose, Enter to open, Esc to close. */
export function SearchPalette({
  onOpen,
  onClose
}: {
  onOpen: (route: Route) => void
  onClose: () => void
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [groups, setGroups] = useState<SearchGroup[]>([])
  const [searched, setSearched] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [active, setActive] = useState(0)
  const seq = useRef(0)

  useEffect(() => {
    const d = dialog.current
    if (d && !d.open) d.showModal()
  }, [])

  // Debounced search; a response older than the latest request is dropped.
  useEffect(() => {
    const n = ++seq.current
    const text = query.trim()
    const timer = setTimeout(
      () => {
        if (!text) {
          setGroups([])
          setSearched('')
          setError(null)
          return
        }
        window.api.search
          .query(text)
          .then((g) => {
            if (n !== seq.current) return
            setGroups(g)
            setSearched(text)
            setError(null)
            setActive(0)
          })
          .catch((err: unknown) => {
            if (n === seq.current) setError(err instanceof Error ? err.message : String(err))
          })
      },
      text ? DEBOUNCE_MS : 0
    )
    return () => clearTimeout(timer)
  }, [query])

  const flat = useMemo(() => groups.flatMap((g) => g.results), [groups])

  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const open = (r: SearchResult | undefined): void => {
    if (r) onOpen(routeFor(r))
  }

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!flat.length) return
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive((a) => (a + step + flat.length) % flat.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      open(flat[active])
    }
  }

  let index = 0
  return (
    <dialog
      ref={dialog}
      className="search-palette"
      aria-label="Search"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) dialog.current?.close()
      }}
    >
      <div className="search-palette__inner" onKeyDown={onKeyDown}>
        <input
          className="search-palette__input"
          type="search"
          placeholder="Search goals, lessons, chats and materials…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
          role="combobox"
          aria-expanded={flat.length > 0}
          aria-controls="search-results"
          aria-activedescendant={flat.length ? `search-result-${active}` : undefined}
        />
        <div className="search-palette__results" id="search-results" role="listbox" ref={list}>
          {error ? (
            <p className="search-palette__empty">Search failed: {error}</p>
          ) : searched && !flat.length ? (
            <p className="search-palette__empty">Nothing matches “{searched}”.</p>
          ) : !query.trim() ? (
            <p className="search-palette__empty">
              Type to search. ↑↓ to choose, Enter to open, Esc to close.
            </p>
          ) : null}
          {groups.map((g) => (
            <section
              key={g.kind}
              className="search-palette__group"
              role="group"
              aria-label={LABELS.get(g.kind)}
            >
              <h3>{LABELS.get(g.kind)}</h3>
              {g.results.map((r) => {
                const i = index++
                const parts = snippetParts(r.snippet)
                // A snippet that is just the title again adds nothing.
                const plain = parts.map((p) => p.text).join('')
                const showSnippet =
                  plain.trim().toLowerCase() !== (r.title ?? '').trim().toLowerCase()
                return (
                  <div
                    key={`${r.kind}:${r.id}`}
                    id={`search-result-${i}`}
                    data-index={i}
                    role="option"
                    aria-selected={i === active}
                    className={i === active ? 'search-hit search-hit--active' : 'search-hit'}
                    onMouseMove={() => setActive(i)}
                    onClick={() => open(r)}
                  >
                    <div className="search-hit__title">
                      {r.title || 'Untitled'}
                      {r.context ? <span className="search-hit__context">{r.context}</span> : null}
                    </div>
                    {showSnippet ? (
                      <div className="search-hit__snippet">
                        {parts.map((p, j) =>
                          p.hit ? <mark key={j}>{p.text}</mark> : <span key={j}>{p.text}</span>
                        )}
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </section>
          ))}
        </div>
      </div>
    </dialog>
  )
}

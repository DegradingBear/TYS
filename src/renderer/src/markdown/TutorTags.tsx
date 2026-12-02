import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import type { ExtraProps } from 'react-markdown'

// Components used by the markdown renderer. Wired up in components.ts.

type TagProps<A extends string = never> = ExtraProps & { children?: ReactNode } & Partial<
    Record<A, string>
  >

const CALLOUT_TYPES = new Set(['info', 'tip', 'warning', 'success', 'error'])

export function Callout({ type, title, children }: TagProps<'type' | 'title'>): React.JSX.Element {
  const kind = type && CALLOUT_TYPES.has(type) ? type : 'info'
  return (
    <aside className={`md-callout md-callout--${kind}`} role="note">
      {title ? <div className="md-callout__title">{title}</div> : null}
      <div className="md-callout__body">{children}</div>
    </aside>
  )
}

export function Hint({ title, children }: TagProps<'title'>): React.JSX.Element {
  return (
    <details className="md-reveal md-reveal--hint">
      <summary>{title || 'Hint'}</summary>
      <div className="md-reveal__body">{children}</div>
    </details>
  )
}

export function Answer({ title, children }: TagProps<'title'>): React.JSX.Element {
  return (
    <details className="md-reveal md-reveal--answer">
      <summary>{title || 'Show answer'}</summary>
      <div className="md-reveal__body">{children}</div>
    </details>
  )
}

export function Term({ def, children }: TagProps<'def'>): React.JSX.Element {
  return (
    <span className="md-term" tabIndex={0} title={def} data-def={def}>
      {children}
    </span>
  )
}

export function MdLink({
  node,
  href,
  children,
  idPrefix,
  ...rest
}: ComponentPropsWithoutRef<'a'> & ExtraProps & { idPrefix: string }): React.JSX.Element {
  if (href?.startsWith('#')) {
    // The sanitizer prefixes every id with this message's idPrefix; point in-page links at the prefixed id.
    const target = href.slice(1)
    const fixed = target.startsWith(idPrefix) ? href : `#${idPrefix}${target}`
    return (
      <a {...rest} href={fixed}>
        {children}
      </a>
    )
  }
  return (
    <a {...rest} href={href} target="_blank" rel="noreferrer noopener">
      {children}
    </a>
  )
}

export function MdTable({
  node,
  ...rest
}: ComponentPropsWithoutRef<'table'> & ExtraProps): React.JSX.Element {
  return (
    <div className="md-table-wrap">
      <table {...rest} />
    </div>
  )
}

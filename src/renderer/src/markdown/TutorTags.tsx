import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import type { ExtraProps } from 'react-markdown'
import type { CUSTOM_TAGS, CustomTagName } from './customTags'

// Components used by the markdown renderer. Wired up in components.tsx.

/** The attributes customTags.ts allows on tag `N`. */
type TagAttributes<N extends CustomTagName> = Extract<
  (typeof CUSTOM_TAGS)[number],
  { name: N }
>['attributes'][number]

/** Props a custom tag's component receives: its allowed attributes (as strings) and children. */
export type CustomTagProps<N extends CustomTagName> = ExtraProps & {
  children?: ReactNode
} & Partial<Record<TagAttributes<N>, string>>

const CALLOUT_TYPES = new Set(['info', 'tip', 'warning', 'success', 'error'])

export function Callout({ type, title, children }: CustomTagProps<'callout'>): React.JSX.Element {
  const kind = type && CALLOUT_TYPES.has(type) ? type : 'info'
  return (
    <aside className={`md-callout md-callout--${kind}`} role="note">
      {title ? <div className="md-callout__title">{title}</div> : null}
      <div className="md-callout__body">{children}</div>
    </aside>
  )
}

export function Hint({ title, children }: CustomTagProps<'hint'>): React.JSX.Element {
  return (
    <details className="md-reveal md-reveal--hint">
      <summary>{title || 'Hint'}</summary>
      <div className="md-reveal__body">{children}</div>
    </details>
  )
}

export function Answer({ title, children }: CustomTagProps<'answer'>): React.JSX.Element {
  return (
    <details className="md-reveal md-reveal--answer">
      <summary>{title || 'Show answer'}</summary>
      <div className="md-reveal__body">{children}</div>
    </details>
  )
}

/** A glossary term: <dfn> with its definition as the (native, screen-reader-readable) title. */
export function Term({ def, children }: CustomTagProps<'term'>): React.JSX.Element {
  return (
    <dfn className="md-term" tabIndex={0} title={def}>
      {children}
    </dfn>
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

import type { ComponentProps, ComponentType } from 'react'
import type { Components } from 'react-markdown'
import type { CustomTagName } from './customTags'
import { CodeBlock } from './CodeBlock'
import { Answer, Callout, Hint, MdLink, MdTable, Term, type CustomTagProps } from './TutorTags'

/**
 * Every tag in CUSTOM_TAGS must have a component here, and each component's props are
 * derived from that tag's allowed attributes (renaming an attribute in customTags.ts is
 * a type error here until the component is updated).
 */
const customComponents: { [N in CustomTagName]: ComponentType<CustomTagProps<N>> } = {
  callout: Callout,
  hint: Hint,
  answer: Answer,
  term: Term
}

/**
 * Builds the element → component map for one message. `idPrefix` is that message's unique
 * id prefix, so footnotes and anchors in different messages don't collide.
 */
export function createMarkdownComponents(idPrefix: string): Components {
  const intrinsic: Components = {
    a: (props: Omit<ComponentProps<typeof MdLink>, 'idPrefix'>) => (
      <MdLink {...props} idPrefix={idPrefix} />
    ),
    table: MdTable,
    pre: CodeBlock
  }
  // react-markdown's Components type only lists intrinsic HTML elements; the custom tags
  // are rendered the same way (by tag name), so this one assertion widens the key set.
  return { ...intrinsic, ...customComponents } as Components
}

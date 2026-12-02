import type { ComponentProps } from 'react'
import type { Components } from 'react-markdown'
import type { CustomTagName } from './customTags'
import { Answer, Callout, Hint, MdLink, MdTable, Term } from './TutorTags'

/** Every tag in CUSTOM_TAGS must have a component here (enforced by the Record type). */
const customComponents: Record<CustomTagName, (props: never) => React.JSX.Element> = {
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
  // react-markdown's Components type only knows intrinsic HTML elements, so the custom tags need a cast.
  return {
    a: (props: Omit<ComponentProps<typeof MdLink>, 'idPrefix'>) => (
      <MdLink {...props} idPrefix={idPrefix} />
    ),
    table: MdTable,
    ...customComponents
  } as unknown as Components
}

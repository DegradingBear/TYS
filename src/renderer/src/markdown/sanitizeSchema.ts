import { defaultSchema, type Options as SanitizeSchema } from 'rehype-sanitize'
import { CUSTOM_TAGS } from './customTags'

/**
 * Allowlist for raw HTML coming from the model.
 *
 * Model output is untrusted: it can echo prompt-injected content from documents a
 * student uploads. The sanitizer runs *before* KaTeX, so it only has to vet what the
 * model wrote; KaTeX's own (trusted) output is added afterwards.
 *
 * Starts from GitHub's schema (no scripts, no event handlers, no iframes/forms,
 * http(s)/mailto links only) and adds:
 *  - the custom tutor tags and their attributes
 *  - a few harmless presentational tags
 *  - `class` and `style` everywhere, so the model can do inline styling. Styled content
 *    is kept inside the message box by `contain: layout paint` on `.md` (markdown.css),
 *    and the page CSP blocks remote URLs in CSS and images.
 */
const extraTags = ['mark', 'u', 'small', 'abbr', 'figure', 'figcaption', 'center']

export const sanitizeSchema: SanitizeSchema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), ...extraTags, ...CUSTOM_TAGS.map((t) => t.name)],
  attributes: {
    ...defaultSchema.attributes,
    '*': [...(defaultSchema.attributes?.['*'] ?? []), 'className', 'style'],
    ...Object.fromEntries(CUSTOM_TAGS.map((t) => [t.name, [...t.attributes]]))
  }
}

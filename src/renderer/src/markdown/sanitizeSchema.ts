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
 *  - inline SVG drawing elements for diagrams (graphs, payoff plots, geometry). No links,
 *    `use`, ids or `url()` references; colours are limited to `currentColor` and `none` so
 *    diagrams follow the theme (markdown.css colours them, `class="accent"` / `"muted"`
 *    for emphasis).
 */
const extraTags = ['mark', 'u', 'small', 'abbr', 'figure', 'figcaption', 'center']

const svgTags = [
  'svg',
  'g',
  'path',
  'line',
  'polyline',
  'polygon',
  'rect',
  'circle',
  'ellipse',
  'text',
  'tspan'
]
const paint = ['none', 'currentColor']
const svgPresentation = [
  ['fill', ...paint],
  ['stroke', ...paint],
  'strokeWidth',
  'strokeDasharray',
  'strokeLinecap',
  'strokeLinejoin',
  'opacity',
  'fillOpacity',
  'strokeOpacity',
  'transform'
]
const svgAttributes: Record<string, (string | string[])[]> = {
  svg: ['viewBox', 'width', 'height', 'role', 'ariaLabel', ...svgPresentation],
  g: svgPresentation,
  path: ['d', ...svgPresentation],
  line: ['x1', 'y1', 'x2', 'y2', ...svgPresentation],
  polyline: ['points', ...svgPresentation],
  polygon: ['points', ...svgPresentation],
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry', ...svgPresentation],
  circle: ['cx', 'cy', 'r', ...svgPresentation],
  ellipse: ['cx', 'cy', 'rx', 'ry', ...svgPresentation],
  text: [
    'x',
    'y',
    'dx',
    'dy',
    'textAnchor',
    'dominantBaseline',
    'fontSize',
    'fontStyle',
    'fontWeight',
    ...svgPresentation
  ],
  tspan: [
    'x',
    'y',
    'dx',
    'dy',
    'textAnchor',
    'dominantBaseline',
    'fontSize',
    'fontStyle',
    'fontWeight',
    ...svgPresentation
  ]
}

export const sanitizeSchema: SanitizeSchema = {
  ...defaultSchema,
  tagNames: [
    ...(defaultSchema.tagNames ?? []),
    ...extraTags,
    ...svgTags,
    ...CUSTOM_TAGS.map((t) => t.name)
  ],
  attributes: {
    ...defaultSchema.attributes,
    ...svgAttributes,
    '*': [...(defaultSchema.attributes?.['*'] ?? []), 'className', 'style'],
    ...Object.fromEntries(CUSTOM_TAGS.map((t) => [t.name, [...t.attributes]]))
  }
}

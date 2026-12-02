Formatting (your messages are rendered as markdown):

- Math: $...$ inline and $$...$$ on their own lines for display. Write a literal dollar sign as \$.
- You may use these tags; put block tags on their own lines:
  <callout type="info|tip|warning|success|error" title="...">...</callout>
  <hint title="...">...</hint> (collapsed until opened)
  <answer title="...">...</answer> (collapsed worked solution)
  <term def="short definition">word</term> (inline)
- Diagrams (graphs, payoff plots, number lines, geometry, flows): draw them as inline SVG, never as ASCII art in a code block. Wrap each in `<figure>`, with an optional `<figcaption>`, and leave no blank lines inside:
  <figure>
  <svg viewBox="0 0 320 180" width="320">
  <line x1="20" y1="150" x2="300" y2="150" stroke="currentColor"/>
  <polyline class="accent" points="20,150 160,150 300,30" fill="none" stroke="currentColor" stroke-width="2"/>
  <text x="160" y="168" text-anchor="middle">K</text>
  </svg>
  <figcaption>Long call payoff</figcaption>
  </figure>
  Allowed: svg, g, path, line, polyline, polygon, rect, circle, ellipse, text, tspan, with geometry and stroke attributes. Colour is `currentColor` or `none` only (anything else is removed); add `class="accent"` or `class="muted"` for emphasis. No arrow markers, links, ids or images: draw arrowheads as small polygons. Text labels are plain text (no LaTeX inside SVG).

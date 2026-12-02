# AGENTS.md

Guidance for anyone (human or AI) changing this codebase. Read `README.md` first for how the
app fits together. These rules come from code reviews of earlier commits: each one exists
because the mistake it prevents was actually made here.

This is a personal desktop app: the user runs their own AI on their own machine. Optimise for
correctness, maintainability and a responsive app over defence against attackers.

## Before you commit

Run all of these and fix what they report:

```bash
npx prettier --write src prompts
npm run typecheck
npx eslint .
npx vitest run
npx drizzle-kit check     # schema.ts and committed migrations agree
```

For UI or main-process changes, also build (`npx electron-vite build`) and check the change in
the running app; a scratch Electron harness with a throwaway `userData` folder is the usual way.
Never point a test or harness at the real app data folder.

## Structure

- `src/main` (Node, Electron main process) owns the database, files, settings and every model
  call. `src/renderer` only renders and calls `window.api`. `src/preload` is the only bridge and
  exposes narrow typed functions, never raw `ipcRenderer`. Shared types live in `src/shared`.
- Every IPC handler is registered with `handle(channel, z.tuple([...]), fn)` from
  `src/main/ipc.ts`, which validates the arguments first. Don't call `ipcMain.handle` directly.
- Database access goes through repository modules (`src/main/db/repo.ts`, `materialsRepo.ts`,
  `planRepo.ts`), pure functions over a `Conn` (`src/main/db/conn.ts`: database or open
  transaction) with no Electron imports, so they can be tested against `:memory:` databases
  built from the real migrations.
- Model calls go through the shared agent runner (`runAgent` in `src/main/agent`). Tools are
  defined once with `defineTool` (zod shape) and run on either provider. Don't call a provider
  SDK directly from feature code. Callers that accumulate streamed text must pass
  `onStepReset` (a retried step's text is void) and must surface `result.truncated`.
- Expensive work (PDF text extraction) runs in a worker thread (`materials/pdfWorker.ts`,
  started via `?modulePath`). Tests that touch attaching mock `./pdfInWorker`.
- Every prompt lives in `prompts/` as a markdown template. No prompt text in TypeScript beyond
  tiny glue.

## Rules

### Database

- Change the schema only in `src/main/db/schema.ts`, then `npm run db:generate` and commit the
  new migration with it. Never edit a committed migration.
- Multi-step writes (create + attach, delete + insert) run in one transaction or clean up after
  a partial failure. Type helpers that may run inside a transaction with `Conn`; never cast with
  `as unknown as Db`.
- Queries feeding lists, counts or previews select only the columns they need. Never load large
  text columns (material text, lesson content) to count rows or build a preview.

### Main process

- No CPU-heavy work or large synchronous file IO in IPC handlers: use `fs/promises`, and run
  parsing (PDFs etc.) off the main thread. A blocked main process freezes every stream and window.
- Validate IPC arguments through `handle()` (zod). Also reject requests that don't make sense
  in the current state (e.g. answering a question that was already answered, or starting a
  planner run while one is going) instead of trusting the renderer's view of the world.
- Anything dropped, skipped or truncated (oversized files, cut-off text, a reply that hit
  `max_tokens`) is reported back to the caller and shown to the user, never ignored silently.

### Agents and streaming

- Streamed output must be consistent with what is saved: a retried or abandoned step must not
  leave duplicated text on screen or in the database.
- Long-running agent work stores its outcome (running/done/error/interrupted) so the UI can
  offer Resume/Retry after an error or an app restart (see `goals.plan_run_state` and
  `lessons.write_state`; runs left
  `running` at startup become `interrupted`). Save streamed text as it grows, not only at the end.
- When using API features that change response shapes (server-side fallbacks, `pause_turn`,
  server tools), handle every shape the SDK documents and cover it with a test using a fake
  stream. Agent loops are tested with injected fakes, never by calling the real API.
- Material text is never put in a prompt by default; models read it through the materials tools.
- Every `runAgent` call passes a `task`, and AI work on a goal gets its provider from
  `providerForGoal` (`src/main/testMode.ts`), so test goals (`<test>` in the prompt) use the
  scripted fake agent. A new AI feature or planner tool needs a fake script in
  `agent/fakeAgent.ts` (covered by `fakeAgent.test.ts`), so the full UI flow keeps working
  without API calls. Test goals must never write to app-wide state such as the learner
  profile.

### Renderer

- Model output is rendered through `<Markdown>`, which sanitizes HTML before KaTeX. Keep the
  order raw → sanitize → trusted renderers; nothing after the sanitizer may turn text into HTML.
- Markdown preprocessing (`preprocess.ts`) locates code, math and HTML with the real remark
  parser and only rewrites text outside them; don't reintroduce regex guesses about where code
  is. New cases need tests for blockquotes, lists, tables, code (fenced and indented) and
  escaped characters. Prefer a remark/rehype plugin for new transforms.
- Pass `streaming` to `<Markdown>` for text that is still arriving, so it isn't fully re-rendered
  on every token.
- Async actions block re-entry while pending (disable the button) and only close forms or
  change views on success.
- Event-driven refreshes ignore stale responses (sequence number or version), so an older
  response can't overwrite newer state.
- Don't ship UI copy that promises behaviour that isn't wired up.

### Visual design and UX

The UI was redesigned to stop looking generated and busy (`docs/ux-plan.md` has the reasoning
for each change). New UI must keep to these rules; the mechanical ones are enforced by
`src/renderer/src/assets/designRules.test.ts`.

Look:

- Every colour, radius and shadow comes from a token in `assets/theme.css`, defined for both
  light and dark. No hex values, gradients or inline colours anywhere else. A new colour
  is a new token with a stated role, added to both themes.
- Colour has one meaning each. The accent means "act here / your progress" (primary
  buttons, links, focus, progress, completed lessons) and is never decoration. Status
  colours are for errors, destructive actions and lesson callouts only.
- Use the existing pieces before adding new ones:
  - Buttons: `.btn` (secondary), `.btn--primary` (one per view), `.btn--ghost` (everything
    minor), `.btn--danger` (confirm dialogs only), `.btn--small`.
  - Overflow actions: `Menu`. Icon-only buttons: `IconButton`, with icons from `chat/icons.tsx`
    (24px grid, 1.75 stroke). No emoji in the UI.
  - No one-off button, pill or badge styles.
- Radii are `--radius-sm` / `-md` / `-lg`. Only floating layers (menus, modals, the search
  palette, the writing status bar) get `--shadow-float`. Flat content gets no shadow.
- No uppercase or letter-spaced "eyebrow" labels; use sentence case everywhere.
- Hierarchy comes from size, weight and muted colour. Don't add a fourth type style when one of
  title / body / muted will do.
- Motion: one meaningful moment per page at most (e.g. path ticks drawing in); nothing loops
  except "working" indicators. Respect `prefers-reduced-motion`.

Layout and content:

- Default to no box. Group with whitespace and hairline dividers. Use a card or bordered
  panel only for something you interact with as a unit (the up-next lesson, a form, a chat).
  Never nest boxes inside boxes.
- Lists of things are rows, not grids of equal cards.
- Say each fact once per screen. Before adding a number, label or status, check whether the
  page already shows it (progress was once shown four times on one page).
- Rare or destructive actions (rename, archive, delete, rewrite) go in a ⋯ menu or a ghost
  button, never beside the primary action as equals. A page's main action is the only primary
  button.
- Copy: if deleting a sentence loses nothing for someone on their second visit, delete it.
  No hint paragraphs under headings, no "this is what this does" captions, no placeholder text
  that repeats the label. At most one short line of explanation on a page. Prefer
  `title` tooltips for one-time help.
- Hide implementation details from the learner (write states, provider names, internal ids)
  unless they need to act on them, e.g. an error with Retry.
- Model and agent activity is summarised, not streamed line by line: show the current step
  while running and fold finished steps into one expandable line.
- Every page has one obvious place to do each thing. Don't add a second route to the same
  action (a top-bar button and a sidebar link and a menu item).

Before committing a UI change, screenshot the affected pages in both light and dark mode (the
scratch Electron harness) and look at them. Check the rules above, not just that the page
renders.

### Code hygiene

- When a refactor replaces an abstraction, delete the old one (and its tests) in the same change.
- One implementation per helper (validators, formatters, tree walkers): search before adding.
- No `as unknown as` or `never`-typed props to silence the compiler. Fix the types, or confine
  an unavoidable cast to the smallest scope with a comment explaining why.
- Comments explain why. A comment that states an invariant ("name matches always rank first")
  needs a test that enforces it; comments naming files or modules must stay accurate.

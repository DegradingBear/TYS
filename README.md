# TYS

AI tutor desktop app. Electron + React + TypeScript (electron-vite).

## Scripts

```bash
npm run dev        # run the app with hot reload
npm test           # unit tests (vitest)
npm run typecheck
npm run lint
npm run build:mac  # package (also build:win / build:linux)
```

## How it works

1. **New goal**: the learner describes what they want to learn (rotating examples in the
   box) and can attach files (PDFs, notes, past papers).
2. **Lesson plan chat** (`src/main/planner/`): the planner asks about their background, then
   shows a clickable left-to-right spectrum of starting points tailored to that answer. From
   the chosen point it works **backwards** from the goal ("to understand X they need Y and
   Z…"), researching on the web and in the attached materials as it goes. The growing
   concept map is shown live. It then groups concepts into lessons and proposes a plan; each
   lesson is a brief for the lesson writer (goal, prerequisites, topics, objectives, relevant
   materials, sources). The learner can ask for changes, then **Accept plan**, which creates
   the lessons as "planned".
3. **Lesson path** (`src/renderer/src/journey/`): opening a goal shows its lessons top to
   bottom, earlier finished ones folded away, the next one highlighted, with one line of
   progress (lessons done, time studied, estimated time left). Goal actions (materials, plan
   chat, rename, complete, archive, delete) live in the ⋯ menu by the title; lessons have
   their own ⋯ menus. A **Change this plan** button under the path opens a sidebar chat (it starts
   closed, and opens by itself while an edit is running or waiting) that runs the planner in
   edit mode
   (`prompts/planner/edit.md`): it can retitle the goal and add, edit, move or remove lessons,
   with the rules (e.g. started lessons are never removed) enforced in code.
4. **Lessons** (`src/renderer/src/lesson/`, `src/main/lessonWriter/`): a planned lesson is
   written when first opened (and the next one is prefetched when a lesson is completed) by
   the lesson writer (`prompts/lesson-writer/`), from its brief, the goal outline, the
   learner profile and all feedback on the goal, with the materials tools and web access.
   Write state and the streaming draft are stored on the lesson, so a failed or interrupted
   write offers Retry. The rendered lesson has a tutor chat that folds into a tab on the right edge (⌘J). Finishing a lesson offers an optional feedback box: feedback is kept for the
   next lessons' writer, and a short model call decides whether anything belongs in the
   app-wide "About you" profile (kept deliberately short).
5. **Search and navigation**: ⌘K searches goals, lessons, chats and materials (SQLite FTS5,
   kept in sync by triggers in migration 0004). The app reopens on the last page, with the
   window where it was; ⌘[ / ⌘] go back and forward.

The tutor, planner and feedback step share one agent runner (`src/main/agent/`) that works
with either provider, chosen once for the whole app in **Settings** (gear icon or ⌘,):

- **Claude API**: Claude Opus 5.5 via `@anthropic-ai/sdk`, a streaming tool loop. App tools
  run locally; web search/fetch are Anthropic server tools. The system prompt is cached and
  server-side refusal fallback is on (`fallbacks: "default"`). The API key is stored
  encrypted with `safeStorage`; without one, `ANTHROPIC_API_KEY` is used.
- **Claude Code (local)**: the user's installed `claude` through
  `@anthropic-ai/claude-agent-sdk`, using its login. App tools are an in-process MCP server;
  only those (plus WebSearch/WebFetch for the planner) are allowed: no shell or file access,
  no user settings or CLAUDE.md.

**Test goals.** Type `<test>` anywhere in the new-goal prompt (e.g. `<test> Learn sailing`) to
make a test goal. Every AI step for it (planner, plan edits, lesson writer, tutor) runs on a
scripted fake provider (`src/main/agent/fakeAgent.ts`) that calls the real tools with canned
input, so the whole flow can be clicked through without any API calls. Test goals show a
"Test" chip, and their feedback never changes the "About you" profile.

Attached materials are never put in a prompt by default. The tutor and planner get
`list_materials` / `search_materials` / `read_material` tools for the current goal only and
decide when to use them, so goals with lots of material stay cheap.

See [AGENTS.md](AGENTS.md) for the rules every change should follow.

## Look and feel

Colours, radii and shadows are tokens in `src/renderer/src/assets/theme.css` (light and
dark); change the palette there. The design rules the UI follows are in
[`docs/ux-plan.md`](docs/ux-plan.md).

## Prompts

Every prompt lives in [`prompts/`](prompts/README.md) as markdown with `{{placeholders}}`,
read fresh on each request, so they can be tuned without code changes.

## Database

Local SQLite (`better-sqlite3` + Drizzle ORM), stored as `tys.db` in the app's data folder
(`~/Library/Application Support/tys` on macOS). Attached files go in `materials/` next to it.
Data from before the app was renamed from TYSS (the `tyss` folder) is moved there on first
start (`src/main/legacyData.ts`).

```
goals ─┬─ goal_materials     pasted text / attached files (PDFs etc.), each with a description
       ├─ plan_messages      the lesson-plan chat (text, activity, spectrum/choice widgets, plans)
       ├─ concepts ── concept_prereqs   the planner's concept map ("X needs Y")
       └─ lessons (ordered)  title, spec (planner's brief), content, status, progress, time
              ├─ lesson_feedback
              └─ chats ── chat_messages
learner_profile              one app-wide "about me" document
```

The schema lives in `src/main/db/schema.ts`. The SQL migrations generated from it are
committed in `drizzle/`, and the app applies any pending ones at startup, so a fresh clone
creates exactly the same database. To change the schema:

```bash
# 1. edit src/main/db/schema.ts
npm run db:generate   # 2. writes a new drizzle/NNNN_*.sql migration
# 3. review the SQL, commit schema + migration together
```

Never edit a migration that has been committed; add a new one instead.

### Materials

Each material has a learner-written `description` ("Past paper 2023", "Mark scheme").
Attached PDFs have their text extracted at attach time with `unpdf` (pure JS); the text is
stored in `text_content` with pages separated by form feeds (`\f`) and the number of pages in
`page_count`. If extraction fails the file is still attached, with no text.

`src/main/materials/` gives AI features read-only access to **one goal's** materials:

| Tool               | Input                                                  | Returns                                                           |
| ------------------ | ------------------------------------------------------ | ----------------------------------------------------------------- |
| `list_materials`   | none                                                   | id, name, description, type, page count, whether text is readable |
| `search_materials` | `query`, optional `limit`                              | matching ids with a snippet (name/description matches rank first) |
| `read_material`    | `material_id`, optional `pages` (`"2-4"`), `max_chars` | the text, with page labels                                        |

The tools are defined once (`tools.ts`) and exposed two ways: `createMaterialsMcpServer(db, goalId)`
is an in-process MCP server for the Claude Code provider (use with `MATERIALS_MCP_TOOL_NAMES`
in `allowedTools`), and `materialsApiTools(db, goalId)` returns tools for the Claude API tool
runner (`executeMaterialsTool` serves manual loops).

## Markdown renderer (`src/renderer/src/markdown/`)

`<Markdown content={text} />` renders model output with:

- **GFM**: tables, task lists, footnotes, strikethrough (`~~x~~` only, so "~5 min" stays literal)
- **LaTeX** via KaTeX: `$…$`, `$$…$$`, and the `\(…\)` / `\[…\]` forms models often emit
- **Raw HTML**, sanitized: scripts, event handlers, iframes, forms and `javascript:` links are removed; `class` and `style` are allowed
- **Custom tutor tags** (markdown and math work inside them):

| Tag                                                                        | Renders as                     |
| -------------------------------------------------------------------------- | ------------------------------ |
| `<callout type="info\|tip\|warning\|success\|error" title="…">…</callout>` | colored box                    |
| `<hint title="…">…</hint>`                                                 | collapsed hint                 |
| `<answer title="…">…</answer>`                                             | collapsed solution             |
| `<term def="…">word</term>`                                                | dotted-underline glossary term |

To add a tag, add an entry to `customTags.ts` (name, block/inline, allowed attributes)
and its component to `components.tsx`. The sanitizer and preprocessor pick it up automatically.

Pipeline: `preprocess.ts` → remark-gfm → remark-math → rehype-raw → rehype-sanitize →
rehype-katex → code highlighting (lowlight, after the sanitizer; fenced blocks get a language
label and Copy button). `preprocess.ts` parses with the same remark stack (`remarkStack.ts`) to
find code, math and HTML by position, so its rewrites never touch them.

## Security notes

The renderer shows untrusted model output, so the window runs with `sandbox: true`,
context isolation and no Node integration. A strict CSP blocks remote resources, links
open in the system browser, and the preload exposes only a narrow `window.api`.

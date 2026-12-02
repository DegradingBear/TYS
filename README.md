# TYSS

AI tutor desktop app. Electron + React + TypeScript (electron-vite).

## Scripts

```bash
npm run dev        # run the app with hot reload
npm test           # unit tests (vitest)
npm run typecheck
npm run lint
npm run build:mac  # package (also build:win / build:linux)
```

## Lesson page and tutor chat

The lesson viewer (`src/renderer/src/lesson/`) shows the rendered lesson with a collapsible
tutor chat on the right (toggle with ⌘J / Ctrl+J). The tutor gets the whole lesson as context.

Two providers, chosen once for the whole app in **Settings** (gear icon or ⌘,), implemented in
the main process (`src/main/tutor/`):

- **Claude API**: Claude Opus 5.5 via `@anthropic-ai/sdk`, streamed. The lesson sits in a
  cached system prompt. Server-side refusal fallback is enabled (`fallbacks: "default"`).
  The API key is set in Settings and stored encrypted with `safeStorage`;
  without one, `ANTHROPIC_API_KEY` is used.
- **Claude Code (local)**: runs the user's installed `claude` through
  `@anthropic-ai/claude-agent-sdk`, using its login. Tools and the user's Claude Code
  settings are disabled; sessions are resumed between turns.

Conversations are saved per lesson (several per lesson), along with each lesson's progress.

## Database

Local SQLite (`better-sqlite3` + Drizzle ORM), stored as `tyss.db` in the app's data folder
(`~/Library/Application Support/tyss` on macOS). Attached files go in `materials/` next to it.

```
goals ─┬─ goal_materials     pasted text / attached files (PDFs etc.), each with a description
       └─ lessons (ordered)  title, objective, content, status, progress, time spent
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

Pipeline: `preprocess.ts` → remark-gfm → remark-math → rehype-raw → rehype-sanitize → rehype-katex.

## Security notes

The renderer shows untrusted model output, so the window runs with `sandbox: true`,
context isolation and no Node integration. A strict CSP blocks remote resources, links
open in the system browser, and the preload exposes only a narrow `window.api`.

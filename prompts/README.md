# Prompts

Every prompt the app sends to a model lives here, so they can be edited and tuned without
touching code. Files are read on every request: edit, save, and the next request uses it
(no rebuild needed in development).

| File                         | Used for                                                                                           |
| ---------------------------- | -------------------------------------------------------------------------------------------------- |
| `tutor/system.md`            | Tutor chat next to a lesson                                                                        |
| `planner/intake.md`          | First message of a lesson-plan chat (shown verbatim, no model call)                                |
| `planner/system.md`          | The lesson planner agent                                                                           |
| `planner/edit.md`            | Stage 5: editing an accepted plan (included by `planner/system.md`)                                |
| `planner/lesson-spec.md`     | The format of each planned lesson (included by `planner/system.md`)                                |
| `planner/state.md`           | The planner's view of the current goal, conversation, concept map and draft plan                   |
| `lesson-writer/system.md`    | The lesson writer: turns one planned lesson's brief into a full lesson (based on the /tutor skill) |
| `lesson-writer/brief.md`     | The writer's per-lesson input: brief, goal, outline, previous lessons, feedback, materials note    |
| `feedback/profile-update.md` | Decides whether lesson feedback belongs in the "About you" profile                                 |
| `shared/formatting.md`       | Markdown / LaTeX / tutor-tag rules for anything shown to the learner                               |

## Template syntax

- `{{name}}` is filled in by the code. Every placeholder must be provided, or the request fails
  loudly, so renaming one means updating the code that renders the file.
- `{{> path/file.md}}` includes another file from this folder.

## Where feedback goes

Feedback a learner leaves when completing a lesson is stored with that lesson and will be
given to the lesson writer for later lessons in the goal. Lasting preferences may also be
copied into the app-wide "About you" profile by `feedback/profile-update.md`.

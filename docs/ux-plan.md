# UX cleanup plan

Goal: make the app read as calm, deliberate and specific to studying, not as generated UI.
Principles (from a review of anti-"AI slop" design guides): one neutral palette plus one
accent; colour has a single meaning; default to no card; group with whitespace, not boxes;
no uppercase eyebrow labels; say each thing once; if deleting copy doesn't hurt, delete it;
one motion moment, the rest quiet; three button styles, used consistently.

## Palette (src/renderer/src/assets/theme.css)

All colours, radii and shadows live in one file as CSS custom properties, light and dark.

- Neutrals: slightly warm greys (paper #fcfcfb → ink #1d1d1b) instead of GitHub's cool
  Primer greys, so the app stops looking like a GitHub clone.
- Accent: deep teal (#0f766e light, #2bb3a3 dark). It means "act here / your progress".
  Not indigo or violet (the most common AI-generated tell).
- Progress uses the accent too: blue for buttons plus green for "done" was two colours for
  one idea.
- Status colours (danger, warning, success, info) are tokens. They're used only for errors
  and lesson callouts.

## Global

1. **Tokens in theme.css; no hard-coded hex in components.** One place to retune the look,
   and dark mode stays consistent.
2. **Three button styles: primary (filled), secondary (hairline border), ghost (text).**
   Secondary actions stop shouting, so the one primary action on a page is obvious.
3. **No uppercase tracked eyebrows** ("UP NEXT · LESSON 8", "GOAL", "MATERIALS", "LESSON 1
   OF 3", "MORE FOUNDATIONAL", spec labels, search groups). They're the most recognisable
   generated-UI tell, and they add a fourth type style to every screen.
4. **Smaller set of radii (6 / 10 / 14) and one soft shadow, used only by floating layers**
   (menus, modals). Cards that don't float get no shadow, so depth means "on top of the
   page".
5. **Top bar is chrome.** Page actions become ghost buttons, and the dev Feedback button
   becomes an icon, so the breadcrumb and content lead.
6. **User chat messages are a quiet grey bubble, not solid accent.** The learner's own text
   was the loudest thing on screen; accent is reserved for actions.
7. **Cut explanatory copy that only helps the first time** (subtitles, hints under
   headings, "Written for you when you open it", "Not written yet", the provider footer
   under the chat). Once learned, it's permanent noise.

## Home

8. **Goals as a list of rows, not three equal cards.** Equal card grids are a generated-UI
   tell, and rows scan faster: title, progress and when last studied, in one line.
9. **Drop descriptions on home.** They usually repeat the title ("Understand the basics of
   options theory" twice).
10. **Show the Completed / Archived filter only when there are such goals.** Two empty tabs
    are clutter for most users.
11. **Remove the "Your goals" subtitle.** It describes the obvious.

## Lesson path (goal page)

12. **Replace the stats card (ring plus seven rows) with one line under the title:** "7 of
    21 lessons · 3 h 9 min studied · about 6 h left". Progress was shown four times (bar
    label, bar %, ring, "Lessons completed 7/21").
13. **Move goal actions (rename, edit, complete, archive, delete, materials, plan chat) into
    a ⋯ menu beside the title.** Rare and destructive actions shouldn't occupy permanent
    sidebar space.
14. **Remove the "Manage goal" top-bar button.** Its one unique job (materials) moves into
    the ⋯ menu, so there's one route to it.
15. **The sidebar holds only the "Change this plan" chat, filling the column height.** It's
    the page's main secondary interaction and was buried below two cards, needing a scroll.
16. **Completed lessons collapse into one "7 completed" row (expandable).** The page is
    about what's next; finished lessons pushed it below the fold.
17. **No strike-through on done lessons**; a muted title with a check is enough.
    Strike-through reads as "cancelled" and makes titles hard to read.
18. **Future lessons show the title only; the objective appears only on the up-next
    card.** Twenty-one grey one-liners formed a wall of text.
19. **Up-next card: no eyebrow, no tint, no shadow.** An accent border and the lesson number
    do the highlighting, so it stands out by contrast, not decoration.
20. **Progress bar: flat accent, not sticky, no gradient.** The sticky bar's shadow cut
    lesson titles in half while scrolling.

## Lesson plan chat

21. **Spectrum: drop the uppercase end labels, the gradient line and the hover hint.** The
    labels under each point already say it.
22. **Plan card: no shaded header band; the accept row is a plain footer.** Fewer nested
    boxes inside an already boxed card.
23. **"Plan accepted": a muted line with a link, not a green box.** It's history, not an
    alert.
24. **Concept map: remove the hint sentence; "see above" becomes a faint ↑.** It's reference
    material, so it should be quiet.
25. **Concept map hidden by default once the plan is accepted.** After acceptance it's
    history, and the chat deserves the width.

25b. **Research steps fold into one "N steps" line once finished; while running, only the
current step shows.** Dozens of "Working out what X needs" lines buried the conversation.

## Materials (was "Manage")

26. **The Manage page becomes a Materials page.** It duplicated the title, description,
    progress and actions already on the path page; one place for each thing.
27. **Materials hint shortened to one line.**

## Lesson

28. **"Lesson 1 of 3" in muted sentence case, not an uppercase eyebrow.**
29. **"Ask the tutor" pill becomes a secondary "Tutor" button with its ⌘J hint.** It
    matches the other buttons, so there's no one-off pill style.
30. **The footer keeps "Mark as complete" and "Next"; "Rewrite lesson" moves to a quiet ghost
    button.** A rare, destructive action shouldn't sit beside the main action.
31. **Callouts: tinted background plus title colour only (no border plus thick left stripe).**
    A stripe, a border and a tint at once is triple-encoding.
32. **Hint and answer reveals: a lighter style with no border box.** They read as part of the
    text, not as separate widgets.
33. **Tutor panel: remove the provider footer and use three suggestions, not four.** The
    provider is a Settings concern, and fewer options is faster to pick from.
34. **The feedback box asks one short question, without the hint paragraph.**

## New goal and settings

35. **New goal: one-line intro and no focus glow ring (border colour only).** The heading
    already asks the question.
36. **Settings: one-line hints, quieter provider options, and a muted Claude Code path.**
    Settings were half explanation by volume.

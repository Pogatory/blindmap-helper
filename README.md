# Blindmap Helper

**A Chrome extension that turns any subject into a timed blindmap study sprint: inquiry questions in red, answered questions in green, compact keyword cards you can chunk by moving, and an AI-written retrieval test with graded feedback.**

Built around Justin Sung's **Traffic Light System (TLS)** and inspired by the timed, high-intensity training format in Ahmni's [High Intensity Mindmap Training](https://www.youtube.com/watch?v=Mgk0I6o5UG0). OpenRouter supplies the AI; **you bring your own API key**, and all session data stays in your browser.

**New in v1.3**

- **Retrieval sessions from completed blindmaps:** every graded session is archived locally. Gaps and missed question points build a flashcard deck scheduled with **Leitner spaced repetition** (5 boxes: 0, 1, 2, 4, and 7 days).
- **Short 5-minute gap quizzes:** run a timed reuse quiz on due cards, write your answer, reveal the expected answer, and rate yourself — known cards move up a box, missed cards return to box 1.
- **AI-assisted flashcards + Anki export:** import gap flashcards with AI (falls back to local question/answer cards if AI is unavailable) and export them as `concept;answer` text. The export template is editable with `{concept}` and `{answer}` placeholders.
- **Statistics overview:** completed-session count, average/latest/best score, improvement since the first session, encoding totals (keywords, questions, green notes, chunks), Leitner card status, recommendations given through sessions, and notable strengths/gaps that improved.
- **Toggleable + localized:** disable the whole retrieval/statistics feature in Settings; all new UI, prompts, validation, and Anki defaults are translated in English and French.
- **Session history:** completed sessions keep a compact local history (up to 50) used for gap cards, recommendations, and trends.

**New in v1.2**

- **Nested, draggable chunks:** every chunk has a drag grip. Drag one chunk into another to nest it (or drag it back out / use the move menu). Cycles and self-nesting are rejected; dissolving a parent lifts its children instead of losing them.
- **Save up to 3 sessions for later:** use **Save for later** during study or a test to park the current session (timer paused) on the landing page. Resume or delete any saved session from its card; saving a fourth session keeps the three most recent.
- **Edit and delete keywords:** each keyword card has inline edit (pencil) and delete (trash) controls; duplicate names are rejected.
- **Demote chunks, promote keywords:** demote a chunk into a keyword whose existing keywords become branches (questions preserved), or promote a keyword into a chunk as before.
- **Branch workflow:** take a branch out as a keyword card, move an existing keyword into another keyword's branches, and give branches their own red/green hypothesis status plus editable red/green questions. Editing a branch or question resets it to red.
- **Keyword branching:** a `branch` button on every keyword card lets you add smaller chunks under it. Drag a branched keyword into a chunk — or onto **New chunk** — and it becomes a real chunk named after the keyword, with its smaller chunks as editable cards and its existing notes preserved on the chunk.
- **On-demand definitions:** hover a keyword for ~0.65 s or right-click it to see a cached 1–2 sentence AI definition in your selected language. Right-click pins it; `Esc`, scrolling, or clicking away dismisses it.
- **Auto-hiding guide:** the red/green/move legend hides after your first interaction with the board so the sprint gets maximum space.
- **Responsive + Opera sidebar:** the board stacks into a single column on narrow widths (down to 280 px), and `manifest.json` includes an Opera `sidebar_action` that opens the same workspace in Opera's sidebar. See [Opera sidebar](#opera-sidebar).

**In v1.1**

- **Popup launcher:** click the extension icon, type a subject, and start directly — no landing page required. The same popup holds all settings, your OpenRouter spend, and a resume button for the active session.
- **English / Français:** choose the language in settings; both the interface and all AI output (keywords, test, feedback, report, notifications) switch language.
- **Compact sprint board:** all 15 default keywords fit on screen together at 1366 × 768 and 1440 × 1000 with no scrolling. Fonts and spacing are tighter; the add-question input opens from a small `+` button on each card.
- **Cheaper defaults:** `~deepseek/deepseek-flash-latest:floor` (DeepSeek Flash Latest, cheapest-provider `:floor` routing) with **low** reasoning effort. Reasoning effort is configurable (low / medium / high).
- **Spend in settings:** a usage panel shows how much the current OpenRouter key has spent, with daily / weekly / monthly breakdowns and key limit / remaining where OpenRouter reports them.

![Blindmap Helper compact study workspace](docs/screenshots/study-start.png)

## Contents

- [Why this exists](#why-this-exists)
- [Features](#features)
- [The method: how TLS and high-intensity training map to the app](#the-method)
- [Install](#install)
- [Opera sidebar](#opera-sidebar)
- [First run: straight from the extension icon](#first-run-straight-from-the-extension-icon)
- [The popup and the full workspace](#the-popup-and-the-full-workspace)
- [Set up OpenRouter](#set-up-openrouter)
- [Using Blindmap Helper](#using-blindmap-helper)
- [Settings reference](#settings-reference)
- [Screenshots](#screenshots)
- [How it works](#how-it-works)
- [Privacy and permissions](#privacy-and-permissions)
- [Testing and development](#testing-and-development)
- [Limitations](#limitations)
- [Possible future features](#possible-future-features)
- [Credits and references](#credits-and-references)
- [License](#license)

## Why this exists

Most study timers help you *feel* productive while you highlight and reread. Blindmap Helper forces the behaviours that actually build understanding:

1. **Start from a blind, unordered map.** You get the most central keywords for a subject in a deliberately random order, so you cannot lean on someone else's hierarchy.
2. **Ask before you consume.** Under every keyword you write the questions you are curious about. They stay **red** until you can answer them in your own words and connect them to another idea.
3. **Build structure yourself.** As links appear, you move keywords into chunks and name the idea that holds them together.
4. **Prove it under the clock.** When the sprint ends, the AI writes a short-answer and long-answer test. You get 10 minutes, then rubric-based marks and concrete feedback for your next loop.

The queue, the red/green status, and the chunks are not decoration: they are included in the prompt that writes your test. Your test is therefore personal to the work you actually did.

## Features

### Launcher popup (extension icon)

- **Start in one step.** Click the toolbar icon, type a subject, and press **Start sprint**. The workspace tab opens directly into keyword generation and then the study board — the HTML landing page is bypassed.
- **Resume from the popup.** When a session already exists, the popup shows its subject, phase (`Study sprint`, `Paused`, `Retrieval test`, `Building test`, `Grading`, `Results ready`) and remaining time for running timers, with a **Resume session** / **Review results** button that focuses the existing workspace tab.
- **Safe replacement.** Starting another subject while a session exists asks for confirmation before clearing the old session. The handoff works whether the workspace tab is already open (live storage event) or not (tab created by the popup).
- **All settings in the popup.** Gear icon opens the same settings fields as the workspace: language, reasoning effort, API key + test, spend panel, model, timer and question defaults. The popup scrolls when the form is taller than Chrome's 600 px popup limit.
- **HTML escape hatch.** The external-link icon (header) and **Open workspace (HTML)** footer link focus or open `app.html` at any time. The landing page also appears when opening the HTML directly, after **Study again**, or after **New subject** on the results screen.

### Study loop

- **Subject → blindmap in one step.** Powered by OpenRouter; the model returns the most central keywords and the app **shuffles them client-side**, so the starting list is always unordered.
- **Configurable keyword count.** Default **15**; set anywhere from 5 to 30.
- **Compact, scroll-free starting board.** Keyword cards collapse to a single tight row until they have questions. The add-question field is hidden behind a dashed `+` button on each card, so the default 15-keyword list fits entirely on screen at 1366 × 768 and 1440 × 1000. Each card expands only when you add questions; forms close automatically when left empty, keeping the board tight.
- **Editable notepad under every keyword.** Click `+`, type an inquiry question and press `Enter`; it appears in **red**. Edit it inline at any time; empty existing questions are removed on blur.
- **Red → green with one click.** Once you can answer and condense a question, click its circle to turn it **green**. Click again to reopen it in red. Per-keyword progress (`1/2`), session answer rate, and stats update live.
- **Chunk anything with anything.** Create named chunks, drag keyword cards onto a chunk (or before another card to reorder), drag onto the dashed **New chunk** zone to create a chunk on the fly, or move cards without dragging (click/press the drag handle for a destination menu — useful on touch and with a keyboard).
- **Keyword branches.** Add smaller chunks under any keyword with its branch button. Branches stay editable and show a count badge. Branches are red hypotheses that can be marked green, can carry their own questions below them, can be taken out to the **Keywords** list as cards, and can receive existing keywords as branches via the picker in the branch panel. When a branched keyword is dragged into another chunk, onto **New chunk**, or moved via its menu, it becomes a chunk named after the keyword: its branches become cards inside, and its existing red/green questions move onto the chunk so no notes are lost.
- **Edit, delete, promote, and demote.** Keywords can be renamed inline or deleted. A chunk can be demoted to a keyword; its member keywords become branches with their questions preserved. Editing any branch/question keeps it red until you mark it green.
- **Nested, draggable chunks.** Every chunk has a header drag grip. Drag a chunk onto another chunk to nest it; drag it to the inbox/board or use the chunk move menu to return it to the top level. Self-nesting and cycles are rejected, nested chunks count toward stats and AI test context, and dissolving a parent lifts its children rather than deleting them.
- **Definitions on demand.** Hover a keyword for ~0.65 s or right-click it to fetch a cached 1–2 sentence AI definition in the selected language. Right-click pins the popover; `Esc`, scrolling, or clicking away closes it.
- **Auto-hiding TLS guide.** The red/green/move legend disappears after your first interaction with the board to free up space.
- **Narrow-width and sidebar layout.** Below ~640 px the board stacks into a single column with full-width cards, nested chunks, and dialogs that clamp to the viewport; no horizontal page overflow down to 280 px. Combined with Opera's `sidebar_action`, the same workspace runs in Opera's sidebar.
- **Chunks are editable.** Rename a chunk inline (red font); dissolve a chunk to send its keywords back to **Keywords** without losing any notes, or demote it to a keyword whose members become branches. Chunk-level notes created by promoting a branched keyword are preserved as a custom keyword if the chunk is dissolved.
- **Add your own keywords.** Missing a concept? Add it at the bottom of the inbox; custom keywords are shown in red.
- **TLS field notes.** On wide screens, a compact coach rail shows the loop and your live answer rate until you have built two chunks, then gets out of the way so more chunks fit on screen.

### Language (English / Français)

- **One setting, two languages.** Choose **English** or **Français** in Settings (workspace or popup). Selecting a language live-updates the settings form; saving switches the entire interface: landing, popup, study board, move and confirmation dialogs, test, results, report, notifications, validation messages, and error panels.
- **AI output follows the language.** Keywords, keyword definitions, test questions, key points, model answers, examiner feedback, strengths, gaps, next steps and TLS advice are requested in the selected language. The prompt keeps JSON keys and verdict values in English so parsing stays reliable.
- **Localized numbers, dates and currency.** French uses French date formatting and comma decimals (`0,42 $`); English uses `$0.42`.
- **Existing AI content is not retroactively translated.** If you switch language in the middle of a session, the interface changes immediately; already generated keywords/questions/feedback stay in their original language, while the next AI call (for example, test generation or grading) uses the new language.

### Timers that survive real study sessions

- **Always-visible study timer.** Sticky top bar, live browser-tab countdown, and a draining progress bar. Default **30 minutes**, configurable from 1 to 120.
- **Pause / resume** with no time lost; timer state is recalculated from an absolute end timestamp, so it stays accurate across tab throttling, sleep, and reloads.
- **Reload-safe.** Notes, chunks, timer, test, answers, and grading are saved locally as you work. Close the tab or reload mid-sprint, mid-test, or mid-grading and pick up where you left off.
- **Finish early.** Ends the sprint and starts test generation after a confirmation that shows your question/chunk counts.
- **Background completion notifications.** Chrome alarms are scheduled for the study and test timers, so you get a localized notification even if the tab is in the background or closed. Opening/reopening the app after expiry auto-advances the session.
- **Auto-submit.** When the test timer reaches `00:00`, answers lock and grading starts automatically.

### Retrieval test and feedback

- **AI-written test based on your session.** Short-answer questions (2 marks each) and long-answer questions (5 marks each). Defaults: **5 short + 2 long = 20 marks**. The prompt requires at least one short question that connects two keywords and at least one long question that integrates across chunks, and it includes your red/green notes and chunk names.
- **10-minute test timer** (configurable 1–60 minutes) with its own sticky bar and tab title.
- **Submit early or let it auto-submit.** Early submission warns you when questions are blank.
- **Rubric-based grading.** The grader receives the key points, model answers, mark allocations, and your answers. Partial credit is rounded to half marks, and **totals are computed in the app** from validated per-question scores rather than trusting a model-reported total.
- **Detailed review.** Overall percentage, computed grade label, whole-answer feedback, strengths, gaps, concrete next steps, a **next TLS loop** suggestion, and a per-question card with your answer, the model answer, examiner feedback, and specific missing points.
- **Markdown report download.** Save the entire graded session as a shareable/archivable `.md` report in the selected language.
- **Study again / new subject.** Restart the same subject (prefilled on the landing page) or start fresh from the results screen.

### Model, reasoning, and spend

- **Default model:** `~deepseek/deepseek-flash-latest:floor`. The `:floor` suffix routes the request to OpenRouter's **cheapest provider** for that model. Any OpenRouter model ID works; append `:floor` to another model ID if you want the same price routing.
- **Low reasoning by default.** Requests send `reasoning: { effort: "low" }` by default. Settings expose **Reasoning effort: Low / Medium / High**; higher effort can help on difficult subjects but uses more tokens.
- **Legacy migration.** v1.0 stored `openai/gpt-4o-mini` as its untouched default and had no language field. On upgrade, that legacy setting is migrated to the new DeepSeek default; an explicitly chosen model in a v1.1+ settings record is preserved.
- **Spend panel in Settings (workspace and popup).** Opening settings with a saved key (or pressing **Test key** / **Refresh**) calls OpenRouter's `/api/v1/key` endpoint and shows:
  - **Spent on this key** (`usage`) as the headline amount;
  - today, this week, and this month (`usage_daily`, `usage_weekly`, `usage_monthly`) when OpenRouter returns them;
  - key limit and remaining (`limit`, `limit_remaining`) when a limit is set, or "No key spending limit set";
  - when the figure was last updated, plus any error message.
  
  This is the spend OpenRouter attributes to the **current API key**, not an account-wide total across other keys.

### Reliability and configuration

- **Bring-your-own-key settings:** OpenRouter API key (show/hide, **Test key**), model ID, reasoning effort, language, keyword count, study time, test time, and question counts.
- **Strict response validation.** Every AI response must parse as JSON and satisfy exact counts/fields. A malformed response is automatically retried once with a repair note; if it still fails, you see a clear localized error with a retry path.
- **Friendly, localized API errors.** Invalid keys, insufficient credits, rate limits, bad model IDs, timeouts, and network failures each produce an actionable message in English or French.
- **No lost work on AI failure.** If test generation or grading fails, your notes, chunks, answers, and timer state are preserved; retry or open settings and try again.
- **No build step.** Plain ES modules, two stylesheets, and a Manifest V3 service worker. Load the repository folder directly as an unpacked extension.

## The method

Blindmap Helper is an independent implementation of a study workflow. It is **not affiliated with, endorsed by, or sponsored by Justin Sung, iCanStudy, or Ahmni**.

### Justin Sung's Traffic Light System (TLS)

TLS is an inquiry-based learning technique: instead of passively collecting information, you alternate between asking questions and answering them, condensing what you learn into connected chunks as you go.

| TLS idea | What Blindmap Helper does |
| --- | --- |
| **Start without a structure imposed by someone else** | AI returns the central keywords for your subject; the app shuffles them. The first view is an inbox list, not a hierarchy. |
| **RED — ask what you are curious about** | Questions are typed under a keyword in **red**. Rough, imperfect questions are expected; the goal is to generate curiosity and gaps. |
| **GREEN — answer and condense** | When you can answer a question in your own words and link it to another idea, click its circle. It turns **green**, and the card's progress chip updates. |
| **Cycle back to RED** | Green questions stay editable and can be reopened. The field notes and results prompt you to ask sharper questions with what you have just learned. |
| **Process answers into chunks** | Dragging keywords into named chunks is the app's "processing" step. Chunk names and contents are fed into test generation. |
| **Switch between collecting and processing** | The board keeps questions, statuses, and chunking in one place so you can keep cycling for the whole sprint. |

### Ahmni's High Intensity Mindmap Training

The session format borrows the training principles from Ahmni's *High Intensity Mindmap Training – Train Learning Like a Sport*:

- **High-intensity, time-boxed work** — a hard 30-minute study interval and a hard 10-minute retrieval interval.
- **A deliberately messy starting condition** — 15 keywords in random order instead of an organised outline.
- **Constant decision-making** — you must decide where each keyword belongs, what to ask, and when something is truly answered.
- **Immediate retrieval under pressure** — no optional "review later": the sprint ends and a test begins.
- **Feedback as the next training rep** — grading ends with concrete gaps, next steps, and a next TLS loop rather than just a score.

The app implements the workflow described in the project brief; it is not a copy of the video's exercises, and it does not reproduce any iCanStudy course material. See [Credits and references](#credits-and-references) for links.

## Install

**Requirements:** Google Chrome (or another Chromium browser) version **116 or newer**, and an [OpenRouter](https://openrouter.ai/) account with API credits.

No build step is needed — the extension runs directly from this repository.

```bash
git clone https://github.com/Pogatory/blindmap-helper.git
cd blindmap-helper
```

1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode** (top-right).
3. Click **Load unpacked** and select the `blindmap-helper` folder (the folder containing `manifest.json`).
4. Pin **Blindmap Helper** to the toolbar.
5. Click the icon. The **popup launcher** opens.

## Opera sidebar

Opera supports sidebar extensions through the [`sidebar_action`](https://help.opera.com/en/extensions/sidebar-action-manual/) manifest key. Blindmap Helper ships this key in `manifest.json` with `app.html` as the panel, so the exact same code runs as an Opera sidebar app:

1. Open `opera://extensions` in Opera, enable **Developer mode**, and choose **Load unpacked** → select this folder.
2. Click the **Blindmap Helper** icon in Opera's sidebar (or enable it from the sidebar's three-dot menu).
3. The workspace opens inside the sidebar. The HTML adapts to narrow panels: columns stack vertically, cards and nested chunks stay full-width, dialogs and the definition popover clamp to the viewport, and no horizontal page scroll is introduced. The timer, storage, alarms, and popup launcher keep working because Opera supports the same extension APIs.

Notes and recommendations:

- Chrome ignores the extra `sidebar_action` key (and may show an "Unrecognized manifest key" notice); it does not break loading. If you publish to the Chrome Web Store, remove `sidebar_action` from the store manifest or keep a separate Opera manifest. For Chrome itself, a small `side_panel` wrapper around this same responsive workspace is a natural follow-up.
- Sidebar apps are long-lived but reopening a closed panel reloads the page; Blindmap Helper already persists the session and timer in `chrome.storage.local`, so reopening the panel resumes seamlessly.
- Opera's sidebar is narrow by design: use the `+` / branch controls and the click-to-move grip menu for touch-friendly chunk and keyword moves; drag-and-drop also works while the panel is wide enough.

## First run: straight from the extension icon

1. Click the **Blindmap Helper** icon.
2. In the popup, click **Set up key** (or the gear). Paste your OpenRouter API key, click **Test key** to verify it and load your spend, then **Save settings**. The popup returns to the launcher with your spend saved.
3. Type a subject and press **Start sprint**.
4. The popup writes a start request, closes itself, and opens (or focuses) the workspace tab. The workspace goes **straight into “Building your blindmap” → study board**; you never pass through the HTML landing page.

If you prefer to configure things in the full workspace, click the external-link icon or **Open workspace (HTML)** in the popup footer. The workspace still has its own gear → Settings dialog, and the original landing page remains available when you open `app.html` directly, choose **Study again**, or choose **New subject** after results.

## The popup and the full workspace

| Surface | Purpose |
| --- | --- |
| **Popup** (`popup.html`) | Quick start with a subject; resume/review the active session; confirm replacement of an active session; full settings form (language, reasoning, API key + Test key, spend panel, model, counts/timers); **Open workspace (HTML)** links. |
| **Workspace** (`app.html`) | The full study board, timers, tests, results, report download, and the TLS field-notes rail. It is a dedicated tab so the countdown and notepad survive focus changes and popup closures. |

- The popup is **392 px wide**; its settings page scrolls inside Chrome's popup height limit. The header stays visible.
- When the popup starts a session and a workspace tab is already open, the workspace receives a `chrome.storage.onChanged` event and switches immediately. If no workspace tab exists, the popup opens one and the workspace consumes the pending start request on load.
- The start request is consumed before generation begins, so reloading the workspace never accidentally starts a second session.

## Set up OpenRouter

1. Create an OpenRouter API key at [openrouter.ai/keys](https://openrouter.ai/keys). A key with a spending limit is recommended — the limit and remaining amount appear in the spend panel.
2. Open Settings from the popup or workspace.
3. Paste the key. Click **Test key** to verify it against `GET https://openrouter.ai/api/v1/key` without generating tokens. This also loads the spend panel.
4. Leave the default model (`~deepseek/deepseek-flash-latest:floor`) and low reasoning, or choose another OpenRouter model ID / reasoning effort.
5. Click **Save settings**.

Your key is stored in `chrome.storage.local` inside your Chrome profile and is sent **only** to `https://openrouter.ai`. It is never synced, logged, or sent to a server owned by this project (there is no such server). Usage is billed by OpenRouter to your account.

## Using Blindmap Helper

1. **Start from the popup.** Click the icon, type a subject (for example, *Photosynthesis* or *La photosynthèse*), and press **Start sprint** / **Lancer le sprint**.
2. **Let the timer start.** Once the keywords arrive, they appear in random order and the countdown begins immediately. All 15 default keywords fit on screen together.
3. **Ask in red.** Click the dashed `+` on a keyword card. Type a question you are genuinely curious about and press `Enter`. Add as many as you like; the input stays open for fast entry. `Shift+Enter` adds a newline inside a question. Everything you type in the notepad is red.
4. **Turn it green when it is earned.** When you can explain the answer in your own words and connect it to another idea, click the circle beside the question. The question turns green. Click again to reopen it. Leaving an empty add-question form closes it, keeping the board compact. The red/green/move guide hides automatically once you start interacting.
5. **Branch and chunk by moving.**
   - **Branch a keyword:** click the branch button on a keyword card, then add smaller chunks (press `Enter` to keep adding). Edit them inline or remove them with `×`. A small count badge shows how many branches a keyword has.
   - **Promote a branched keyword:** drag it onto a chunk (or onto **New chunk**, or use its move menu). It becomes a chunk named after the keyword; its branches become keyword cards inside, and its existing red/green questions move onto the chunk header area. Dragging a plain keyword (no branches) still drops it as a card.
   - **Drag** the dotted grip to a chunk column, onto the dashed **New chunk** zone, or onto another card to drop it just before that card. Click/press the grip for a destination menu.
   - **Nest chunks:** drag a chunk by its header grip onto another chunk to insert it inside. Drag it onto the inbox/board or use the chunk move menu (click its grip) to return it to the top level. Invalid cycles are ignored, and moving a chunk never hides its contents.
   - **Define on demand:** hover a keyword for a moment or right-click it to see a short AI definition. Right-click pins the popover; `Esc` or clicking away closes it.
   - Rename chunks inline; dissolve a chunk with its `×` button to return its keywords to **Keywords**. Nested chunks are lifted to the parent, and chunk-level notes are preserved as a custom keyword.
   - Use **+ Add your own keyword** at the bottom of the inbox if the AI missed something.
6. **Finish when the timer ends — or early.**
   - When the countdown hits `00:00`, the study board locks and the AI writes your test. You can also click **Finish early** and confirm.
   - While studying, **Pause** freezes the countdown and the tab title starts with `Paused` / `En pause`.
   - Reloading or closing the tab does not lose your work; reopen the workspace and the timer resumes from the correct remaining time. Reopening the popup shows the live remaining time too.
7. **Take the retrieval test.** You get 10 minutes by default. Answers autosave. Click **Submit test** when done (you will be warned about blank answers), or let the timer reach `00:00` to auto-submit.
8. **Review the feedback.** Read the overall grade, strengths, gaps, next steps, and TLS advice. Incorrect/partial questions open by default so you can compare your answer with the model answer and see what was missing. Click **Download report** to keep a Markdown copy.
9. **Close the loop.** Choose **Study this subject again** to return to the landing page with the subject prefilled, or **New subject** to start fresh.

### Keyboard and touch quick reference

| Action | How |
| --- | --- |
| Open the add-question field for a keyword | Click or press `Enter` on its dashed `+` button |
| Submit a new question or custom keyword | `Enter` in its input |
| New line in a question or answer | `Shift+Enter` |
| Cancel an empty add-question field | `Esc`, or click anywhere else |
| Finish renaming a chunk / leave a field | `Enter` or click away |
| Move a keyword or chunk without dragging | Click or press `Enter` on its grip button, then choose a destination |
| Add smaller chunks (branch) to a keyword | Click the branch icon on the card; `Enter` adds; `Esc` leaves |
| See a keyword definition | Hover it for ~0.65 s, or right-click; `Esc` or click away to close |
| Nest a chunk | Drag its header grip onto another chunk (or use the chunk grip menu) |
| Delete a question | `×` at the right of the question row, or clear its text and leave the field |
| Pause / resume the study timer | **Pause** / **Resume** in the top bar |
| Dismiss any dialog | `Esc` or click the backdrop |
| Open the full workspace from the popup | External-link icon in the header, or **Open workspace (HTML)** |
| Open the popup | Click the pinned extension icon |

## Settings reference

| Setting | Default | Allowed values | Notes |
| --- | --- | --- | --- |
| Language | `English` | English / Français | Interface, AI output, report, notifications, validation errors. Live-previewed while the settings form is open; applies on **Save**. |
| Reasoning effort | `Low` | Low / Medium / High | Sent as `reasoning: { effort }`. Low keeps the default DeepSeek Flash model fast and inexpensive. |
| OpenRouter API key | *(empty)* | — | Stored locally; **Test key** checks it against `/api/v1/key` and refreshes the spend panel. |
| OpenRouter model ID | `~deepseek/deepseek-flash-latest:floor` | Any valid OpenRouter model ID | `:floor` picks the cheapest provider for that model. Append `:floor` to another model if desired. |
| Keywords | `15` | 5–30 | Locked in when a session starts. Compact layout is tuned for 15. |
| Study sprint | `30` minutes | 1–120 | Locked in when a session starts. |
| Test time | `10` minutes | 1–60 | Applies the next time a test is built. |
| Short-answer questions | `5` | 3–8 | 2 marks each. Applies the next time a test is built. |
| Long-answer questions | `2` | 1–4 | 5 marks each. Applies the next time a test is built. |
| Spend panel | live | read-only | Current key spend, daily/weekly/monthly spend, key limit / remaining, last update time; **Refresh** re-queries OpenRouter. |
| Retrieval sessions | `On` | On / Off | Adds the Retrieval (gap flashcards, Leitner quiz, Anki export) and Statistics entry points. When off, these sections are hidden. |
| Flashcard export format | `{concept};{answer}` | Any template containing `{concept}` and `{answer}` | Used for Anki `.txt` export and editable on the Retrieval page or in Settings. |

Settings are saved in `chrome.storage.local` under `blindmap.settings.v1`. Changing settings during an active session never alters the running countdown; question counts and test time are read fresh when the test is generated. Saving settings from the popup while a workspace tab is open updates that workspace's language and AI settings live (the timer keeps running).

## Screenshots

**All 15 keywords fit without scrolling — compact study start**

![Compact study start](docs/screenshots/study-start.png)

**Active study board with red/green inquiry notes and chunks**

![Study board with notes and chunks](docs/screenshots/study.png)

| Popup launcher | Popup settings with spend |
| --- | --- |
| ![Popup launcher](docs/screenshots/popup.png) | ![Popup settings showing OpenRouter spend](docs/screenshots/popup-settings.png) |

| French study board | Retrieval test |
| --- | --- |
| ![French study board](docs/screenshots/study-fr.png) | ![Retrieval test](docs/screenshots/test.png) |

**Results and feedback**

![Results and feedback](docs/screenshots/results.png)

| Landing page | Mobile study board |
| --- | --- |
| ![Landing page](docs/screenshots/setup.png) | ![Mobile study board](docs/screenshots/mobile-study.png) |

The screenshots use realistic mock data from `scripts/capture-screenshots.mjs`; no API key is shown. See also the full-length [results page capture](docs/screenshots/results-full.png).

## How it works

### Project structure

```text
.
├── manifest.json              # Manifest V3: popup action, permissions, service worker
├── background.js              # Localized alarm notifications; opens/focuses the workspace
├── popup.html / popup.css     # 392 px toolbar popup shell and styles
├── app.html                   # Workspace shell + dialog shells
├── styles.css                 # Design system, compact sprint layout, responsive rules
├── src/
│   ├── popup.js               # Popup home/settings views, start-request handoff, usage
│   ├── app.js                 # Workspace rendering, event delegation, timers, session flow
│   ├── i18n.js                # English + French dictionaries, interpolation, currency/locale helpers
│   ├── settings-ui.js         # Shared settings fields, full settings form, spend-panel markup
│   ├── ai.js                  # Prompts (+ output-language directives), JSON validation, retries, grading math
│   ├── openrouter.js          # Chat/key requests, reasoning effort, timeouts, error mapping
│   ├── state.js               # Session, notes, chunks, test lifecycle, restore logic
│   ├── timer.js               # Pure timer math (create/pause/resume/expiry/format)
│   ├── settings.js            # Settings sanitising, legacy migration, localized form validation
│   ├── storage.js             # chrome.storage.local wrapper
│   ├── report.js              # Localized Markdown report builder
│   ├── retrieval.js           # Session history archive, gap cards, Leitner scheduling, Anki export, statistics
│   ├── constants.js           # Defaults, limits, stages, storage keys
│   ├── utils.js               # Shuffle, escaping, rich text, formatting, debounce
│   └── icons.js               # Inline SVG icons and logo mark
├── icons/                     # Extension icons
├── tests/
│   ├── *.test.js              # Node unit tests (no runtime dependencies)
│   └── e2e/                   # Playwright tests loading the real unpacked extension
├── scripts/capture-screenshots.mjs
└── docs/screenshots/
```

### Session flow

```text
Toolbar icon
    │
    ▼
POPUP  ── Start sprint ──► write blindmap.start-request.v1 + focus/open workspace tab
    │                                   │
    │ Resume / Open workspace          ▼
    └──────────────────────► WORKSPACE (app.html)
                                        │
              no pending request? ─► restore saved session, or show HTML landing
              pending request?    ─► consume request ─► generating keywords
                                                            │
                                                            ▼
STUDY (sticky countdown, compact keywords, red/green notes, chunks)
    │ timer ends / Finish early
    ▼
generating test ──► TEST (sticky countdown, answers autosave)
    │                         │ submit / timer ends
    │ error? retry           ▼
    └──────────────► grading ──► RESULTS ──► report / study again / new subject
                         │
                    error? retry
```

### AI requests

All calls go to `https://openrouter.ai/api/v1/chat/completions` from the extension page with `Authorization: Bearer <key>`, `HTTP-Referer`, and `X-Title` headers. Every request includes `reasoning: { effort }` (default `low`) and the model ID (default `~deepseek/deepseek-flash-latest:floor`).

| Call | Temperature | Output contract | Failure handling |
| --- | --- | --- | --- |
| **Keywords** | 0.8 | `{"keywords": [exactly N unique strings]}` | Output language directive (`Write every keyword in French/English`); validate count/uniqueness; retry once with a repair note; then shuffle client-side. |
| **Test** | 0.5 | `{"shortAnswer": [S questions], "longAnswer": [L questions]}` with `prompt`, `keyPoints`, `modelAnswer` | Output language directive; validate exact counts and required fields; retry once; assign stable IDs `s1…`, `l1…` and fixed marks (2 / 5). |
| **Grading** | 0.15 | `{"questions": [per-question marks/feedback/missing], "overallFeedback", "strengths", "gaps", "nextSteps", "tlsAdvice"}` | Output language directive; verify every question ID is graded with a numeric score; retry once; clamp to 0…max, round to half marks, derive verdicts, compute totals and percentage locally; localize optional-field fallbacks. |
| **Gap flashcards** | 0.2 | `{"cards": [{"concept", "answer"}]}` | Sent from completed-session gaps; output language directive; deduplicates concepts; retry once; falls back to locally derived question/answer cards when unavailable. |

The test prompt includes the full keyword list, chunk names with their members, and each keyword's questions tagged `[red]` or `[green]`. The grading prompt receives the mark scheme, key points, model answers, and the student's answers (blank answers are marked explicitly). Long inputs are truncated safely for the prompt while the stored session keeps the full text. JSON keys and verdict labels stay in English in prompts; all human-readable content is requested in the selected language.

### Spend reporting

- `GET https://openrouter.ai/api/v1/key` returns key metadata used by the spend panel: `label`, `usage`, `usage_daily`, `usage_weekly`, `usage_monthly`, `limit`, `limit_remaining`, `is_free_tier`. Missing/null numeric fields are omitted gracefully.
- The spend panel refreshes automatically when Settings opens with a saved key, and whenever you press **Test key** or the panel's **Refresh** button. Results are cached only in memory for the open form; no spend data is persisted to the project.
- Amounts are formatted as USD (`$0.42`, or `0,42 $` in French), with four decimals for tiny non-zero amounts.

### Popup → workspace handoff

1. The popup validates the subject and saves the draft.
2. It writes `blindmap.start-request.v1 = { id, subject, createdAt }` to `chrome.storage.local`.
3. It finds an existing `app.html` tab via `chrome.runtime.getContexts` and focuses it; otherwise it creates one with `chrome.tabs.create`.
4. The workspace consumes and removes the request, invalidates any in-flight work, clears old alarms/session, and calls the normal start flow directly — no landing screen.
5. If the workspace was already open, `chrome.storage.onChanged` triggers the same handler live. Duplicate request IDs are ignored.

### Timers and persistence

- **Timers are timestamps, not decrementing counters.** A running timer stores `endsAt`; the visible clock is computed from `Date.now()` on every tick. Pausing stores `remainingMs`. This keeps time accurate if Chrome throttles the tab or the machine sleeps.
- **Alarms back up the on-page ticker.** `chrome.alarms` wakes the service worker at `endsAt` to show a localized notification even if the workspace tab is backgrounded or closed. On reload, the page notices an expired timer and automatically generates the test or submits for grading.
- **Everything is local.** `chrome.storage.local` holds `blindmap.settings.v1`, `blindmap.session.v1`, `blindmap.saved-sessions.v1` (maximum 3 saved sessions), `blindmap.draft-subject.v1`, and the transient `blindmap.start-request.v1`. Typing is saved with a short debounce; structural changes, phase transitions, timers, and test submissions save immediately. Writes are flushed on `pagehide`/hidden-tab transitions.
- **Restore is defensive.** Loaded sessions are rebuilt: invalid keywords are dropped, each keyword appears in exactly one column, the inbox is restored first, orphaned keywords return to the inbox, and corrupt or incompatible sessions are discarded.
- **Error states are recoverable.** A failed test generation or grading pass stores the error against the session and renders a localized retry screen. Retrying reuses the saved notes/answers.

### Localization

- `src/i18n.js` holds complete English and French dictionaries, a dotted-path lookup helper, placeholder interpolation, locale helpers, and USD formatting. French typography adds non-breaking spaces before `: ; ! ?` and inside guillemets.
- The workspace, popup, background notifications, settings fields, validation messages, error mapping, and Markdown report all read from the same dictionaries.
- Selecting a language in Settings re-renders the settings form in that language before saving; cancelling reverts to the saved language. Saving re-renders the active workspace stage (study, test, results, or error) in the new language without touching the running timer.
- AI output language is controlled by explicit prompt directives using the saved language setting.

### Extension entry points

- `action.default_popup` → `popup.html` (toolbar click).
- Popup **Start sprint** → storage start request + focus/open `app.html`.
- Popup **Resume** / external-link → focus existing `app.html` or open it.
- `chrome.alarms.onAlarm` → localized study/test completion notification.
- `chrome.notifications.onClicked` → focus/open the workspace.

## Privacy and permissions

| Permission | Why it is requested |
| --- | --- |
| `storage` | Save settings, the active session, notes, test, answers, draft subject, and the transient popup start request locally. |
| `alarms` | Schedule a one-shot background alarm at the timer's end so you get a notification even when the tab is not focused. |
| `notifications` | Show the study/test completion notification. |
| `https://openrouter.ai/*` (host permission) | Send chat-completion requests and key/usage checks from the extension to OpenRouter. |

- **No analytics, telemetry, ads, remote code, or project-owned backend.**
- **API key:** stored only in `chrome.storage.local` in your browser profile. Any extension page or local process with access to your Chrome profile could read local storage, so use a limited/spending-capped key and avoid shared Chrome profiles if that matters to you.
- **Study content:** your subject, keywords, questions, answers, and feedback live in local storage. They leave the browser only in requests to OpenRouter (and whatever OpenRouter's own policies do with them).
- **Spend checks:** the **Test key** / spend refresh sends your key to `GET https://openrouter.ai/api/v1/key`; this does not generate tokens or incur model usage.
- **Downloads:** the **Download report** button creates a Markdown file using a local Blob; no network request is involved.
- **Clearing data:** “Start over” removes the saved session; removing the extension removes its storage (subject to Chrome's behaviour).

## Testing and development

The extension has no runtime dependencies and no bundler. Development dependencies are only for the Playwright tests.

```bash
npm install
npx playwright install chromium

npm test           # 75 Node unit tests
npm run test:e2e   # 9 Playwright scenarios against the real unpacked extension (OpenRouter mocked)
node scripts/capture-screenshots.mjs   # regenerate docs/screenshots
```

### What is covered

**Unit tests (`tests/*.test.js`)** — 75 tests, run with Node's built-in test runner:

- timer creation, pause/resume, expiry, clock formatting, urgency thresholds, restore repair;
- session creation, dedupe, notes, red↔green toggling, custom keywords, chunk move/reorder/dissolve, stats, test lifecycle, restored-session repair;
- settings repair, legacy-model migration, language/reasoning sanitising, localized validation messages (English + French);
- JSON extraction, keyword/test/grading validation, automatic retry after invalid model output, no retry on API errors, half-mark rounding and clamping, totals computed locally, localized error descriptions and French fallbacks;
- output-language directives in all three prompts, and forwarding language + reasoning effort through generation helpers;
- OpenRouter request shape (including `reasoning: { effort }`), auth headers, HTTP error mapping, network/timeout/empty responses, key validation with daily/weekly/monthly/limit metadata;
- English and French Markdown reports.

**End-to-end tests (`tests/e2e/blindmap.spec.js`)** — 9 Playwright scenarios launch Chromium with the unpacked extension and intercept `https://openrouter.ai/**` at the network boundary. No real API key or credits are needed:

1. **Complete loop (English)** — settings defaults (`~deepseek/deepseek-flash-latest:floor`, low reasoning), key test + localized spend panel, validation error, direct compact note entry, red/green toggling, blank cleanup, chunks, drag-and-drop and button moves, custom keywords, pause persistence across reload, finish early, test prompt context, reload mid-test, blank-answer warning, grading, report download, study again, alarms, and default model/reasoning headers on every AI call.
2. **Test-generation failure** → localized error → notes preserved → retry.
3. **Expired study timer on reload → auto-build; expired test timer → auto-submit → grading failure → retry.**
4. **Live countdown expiry** (without reload) for both study and test timers.
5. **Cancelling / saving settings during keyword generation** never hijacks the screen.
6. **French end-to-end** — French settings preview, French key/usage messages, French landing/study/test/results/report, French AI language directives, and locale-formatted spend.
7. **Popup launcher** — configure settings and see spend in the popup, start a session directly into a new workspace tab (no landing), resume/focus the existing tab, replace-confirm flow, and replace the active session in the same tab via the storage-event handoff.
8. **Compact layout** — at 1366 × 768 and 1440 × 1000 all 15 keywords are visible with zero internal or page scrolling; keyword font ≤ 15 px; inline add-form behavior.
9. **Mobile (390 × 844)** — first-run key prompt → auto-start, no page overflow, sticky timer while scrolling, touch-friendly move dialog, test layout.

> **Note:** Automated tests mock OpenRouter, so they verify request/response handling, localization directives, and UI logic rather than the live quality of any particular model. For real use, try the default on a low-stakes subject first. Model availability and pricing are controlled by OpenRouter.

### Adding or changing things

- **Translations:** add the key to both `en` and `fr` in `src/i18n.js`; placeholders use `{name}` and are interpolated with `fmt`.
- **Prompt changes:** edit `buildKeywordMessages`, `buildTestMessages`, or `buildGradingMessages` in `src/ai.js`. Keep the strict JSON shapes and update the parsers/validators and tests together. Keep JSON keys and verdict values English; put user-facing language in the output-language directive.
- **A new setting:** add the default and limit in `src/constants.js`, sanitising/validation in `src/settings.js`, a field in `src/settings-ui.js`, translations, and state wiring in `src/app.js` / `src/popup.js`; extend the unit and E2E tests.
- **UI/style:** `styles.css` holds tokens, shared components, the compact sprint overrides, and responsive rules; `popup.css` holds the popup shell and compact settings layout.
- **Icons:** `icons/` holds PNGs generated for 16/32/48/128 px; `src/icons.js` holds inline SVG UI icons.

## Limitations

- **Spend is key-scoped.** The spend panel reports what OpenRouter's `/key` endpoint attributes to the current API key. If you use multiple keys, the account-wide total may be higher; an account-credits endpoint is not queried.
- **Two languages only.** English and French are fully supported; adding more requires dictionary entries and review of generated prompt directives.
- **Existing generated content is not re-translated.** Switching language mid-session changes the UI immediately, but text the AI already produced stays in its original language. The next AI call uses the new language.
- **One active session + 3 saved slots.** The latest session is restored on reload (including in the popup); starting a new session replaces it (the popup asks first). **Save for later** parks up to three sessions on the landing page; saving a fourth replaces the oldest. Download the report if you want a permanent copy beyond that.
- **Compact layout is tuned for 15 keywords.** At 1366 × 768 and 1440 × 1000 the default 15 all fit; with 25–30 keywords, many questions per card, or very short viewports, the keywords column scrolls internally by design.
- **Popup settings scroll.** Chrome caps popup height; the language / reasoning / key / spend section is visible at the top and the model + session defaults sit below the fold.
- **Bring your own key and pay OpenRouter directly.** The project has no server and cannot provide keys or subsidise usage.
- **AI output is fallible.** Questions, model answers, and marks can be wrong or harsh; the review screen shows model answers and key-point-based feedback so you can judge them. Malformed JSON is retried once and then surfaced as a localized error.
- **Fixed assessment format.** Short answers are always 2 marks and long answers 5 marks; there are no multiple-choice, cloze, or diagram questions yet.
- **Retrieval history is local only.** Completed-session history, gap cards, and Leitner boxes live in `chrome.storage.local` (not synced across browsers), and the embedded quiz timer is 5 minutes with self-rating rather than AI grading. Anki export is a `.txt` file with your template, not an `.apkg` package.
- **Chromium-based, with an Opera sidebar build.** Built for Manifest V3 with Chrome 116+ APIs (`chrome.runtime.getContexts`, `dialog`, `field-sizing` as progressive enhancement). The same manifest includes Opera's `sidebar_action`; Chrome ignores that extra key with a harmless notice. Firefox and Safari are not packaged yet.
- **No canvas connector lines.** Chunks are represented as columns/nested sections of compact keyword cards; visual mindmap links are a future feature.
- **Definitions are AI-generated on demand.** They are cached per keyword and language in the current session; clearing the session or switching language re-fetches them. An offline/no-key fallback is not included.
- **Sidebar panels are narrow.** Below ~640 px the board stacks vertically, which is easier to read but requires page scrolling instead of horizontal board panning.

## Possible future features

These fit naturally on top of the v1.1 architecture:

### Launcher and platform
- **More languages** (Spanish, German, etc.) with locale-aware test rubrics and plural rules.
- **Account-wide spend** from OpenRouter's credits endpoint alongside per-key spend, plus per-session cost estimates from `usage.cost`.
- **Chrome/Safari side-panel wrappers** around the existing responsive workspace (Opera sidebar is already supported), plus a compact mini-timer mode.
- **Sync sessions/reports without the key** via `chrome.storage.sync` or an optional account.
- **Local/OpenAI-compatible model endpoints** (Ollama, LM Studio) with the same `:floor`/reasoning settings surfaced where supported.
- **Popup quick-resume improvements:** recent subjects, last-session history, one-click retake.
- **Firefox/Edge builds** and a PWA/mobile companion.

### Retrieval and memory
- **Blind-map-from-memory mode.** After the sprint, hide the keyword list and notes, show an empty board, and have the learner rebuild their chunks from memory before comparing with their saved map.
- **Spaced revision notifications.** The Leitner queue and 5-minute quiz are in v1.3; next steps are browser alarm notifications for due cards, configurable box intervals, and per-deck scheduling.
- **Adaptive re-test.** Generate a follow-up test focused on question IDs/keywords missed, or on chunks that stayed mostly red.
- **Interleaving sessions.** Mix keywords or tests from two related subjects to train discrimination.
- **Session history and trends.** Keep past sessions with scores, answered rate, chunks, and spend; show progress over time and weak keywords.

- **Anki APKG export and import.** Export a ready-to-import `.apkg` with deck metadata, and import existing Anki cards into the Leitner deck.
- **Editable card management.** Edit/delete individual gap cards, mark cards suspended/leech, and merge duplicate concepts.
- **Retrieval analytics.** Per-subject mastery, forgetting curves, quiz accuracy over time, and weakest-keyword drilldowns.

### AI coach and prompts
- **Socratic hint mode.** A "nudge me" button that asks a guiding question instead of giving an answer while you work a red question.
- **Chunk suggestions.** Optionally ask the model for 2–3 possible chunking schemes *after* you have made your own.
- **Question-quality feedback.** Flag vague or recall-only questions and suggest sharper "why / how / compare / apply" phrasing.
- **Teach-back / Feynman prompt.** Ask the learner to explain a chunk in plain language; the model grades the explanation for gaps.
- **Exam-board or syllabus alignment.** Paste a syllabus or learning objectives and generate keywords/questions mapped to them.

### Board and authoring
- **Canvas view with connector lines.** Auto-arrange chunks as a mindmap, allow cross-links between keywords, and switch between compact board and canvas layouts.
- **Collapse/search tools.** Collapse all cards in a chunk, filter by red/green status, and search questions across the board.
- **Rich notes and imports.** Attach answers, diagrams, or textbook snippets to questions; snap a photo/PDF page and extract candidate keywords.
- **Export options.** Chunk outline as Markdown/OPML, flashcards as Anki CSV/APKG, or a full session archive (JSON).
- **Undo/redo for board moves.** A small history stack for accidental chunk dissolves or drops.

### Assessment
- **More question types.** Multiple choice, cloze, labelling a diagram, or numerical questions with tolerance.
- **Rubric presets and configurable marks.** Choose mark schemes by exam style or let the learner set marks per question type.
- **Oral/teach-back answers.** Speech-to-text recordings for long answers with the same grading pipeline.

## Credits and references

- **Justin Sung / iCanStudy — Traffic Light System and inquiry-based learning.** The red/green prompt-and-answer cycle, "collecting and processing" notes, and chunking behaviours are based on the inquiry-based learning / TLS lessons published by iCanStudy. See [iCanStudy](https://www.icanstudy.com/) and Justin Sung's [YouTube channel](https://www.youtube.com/@JustinSung).
- **Ahmni — High Intensity Mindmap Training – Train Learning Like a Sport.** Reference for the timed, high-intensity session format and immediate retrieval test: [watch on YouTube](https://www.youtube.com/watch?v=Mgk0I6o5UG0). More mindmap practice material: [Ahmni's Mindmap Practice List](https://ahmni.app/blog/mindmap-practice-list) and [GRINDE Maps vs Buzan Mindmaps](https://ahmni.app/blog/icanstudy-grinde-maps-vs-buzan-mindmaps/).
- **OpenRouter** for a single API surface across models, price routing (`:floor`), reasoning effort, and usage reporting: [openrouter.ai](https://openrouter.ai/).
- **DeepSeek Flash Latest** on OpenRouter (`~deepseek/deepseek-flash-latest`), used with `:floor` and low reasoning as the default.
- Built with vanilla ES modules, Chrome Manifest V3, and Playwright for end-to-end testing. No runtime third-party libraries are bundled.

This project is an independent study tool. It does **not** include, reproduce, or redistribute any iCanStudy course material, and it is **not affiliated with Justin Sung, iCanStudy, or Ahmni**.

## License

[MIT](LICENSE) © 2026 Pogatory

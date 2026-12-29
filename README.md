# Blindmap Helper

**A Chrome extension that turns any subject into a timed blindmap study sprint: inquiry questions in red, answered questions in green, keywords you can chunk by moving, and an AI-written retrieval test with graded feedback.**

Built around Justin Sung's **Traffic Light System (TLS)** and inspired by the timed, high-intensity training format in Ahmni's [High Intensity Mindmap Training](https://www.youtube.com/watch?v=Mgk0I6o5UG0). OpenRouter supplies the AI; **you bring your own API key**, and all session data stays in your browser.

![Blindmap Helper study workspace](docs/screenshots/study.png)

## Contents

- [Why this exists](#why-this-exists)
- [Features](#features)
- [The method: how TLS and high-intensity training map to the app](#the-method)
- [Install](#install)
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

### Study loop

- **Subject → blindmap in one step.** Powered by OpenRouter; the model returns the most central keywords and the app **shuffles them client-side**, so the starting list is always unordered.
- **Configurable keyword count.** Default **15**; set anywhere from 5 to 30.
- **Editable notepad under every keyword.** Type an inquiry question and press `Enter`; it appears in **red**. Edit it inline at any time; empty questions are cleaned up on blur.
- **Red → green with one click.** Once you can answer and condense a question, click its circle to turn it **green**. Click again to reopen it in red. Per-keyword progress (`1/2`) and session answer rate update live.
- **Chunk anything with anything.** Create named chunks, drag keyword cards onto a chunk (or before another card to reorder), drag onto the dashed **New chunk** zone to create a chunk on the fly, or move cards without dragging (click/press the drag handle for a destination menu — useful on touch and with a keyboard).
- **Chunks are editable.** Rename a chunk inline (red font); dissolve a chunk to send its keywords back to **Keywords** without losing any notes.
- **Add your own keywords.** Missing a concept? Add it at the bottom of the inbox; custom keywords are shown in red.
- **TLS field notes.** On wide screens, a compact coach rail shows the loop and your live answer-rate until you have built two chunks, then gets out of the way so more chunks fit on screen.

### Timers that survive real study sessions

- **Always-visible study timer.** Sticky top bar, a live browser-tab countdown, and a draining progress bar. Default **30 minutes**, configurable from 1 to 120.
- **Pause / resume** with no time lost; timer state is recalculated from an absolute end timestamp, so it stays accurate across tab throttling, sleep, and reloads.
- **Reload-safe.** Notes, chunks, timer, test, answers, and grading are saved locally as you work. Close the tab or reload mid-sprint, mid-test, or mid-grading and pick up where you left off.
- **Finish early.** Ends the sprint and starts test generation after a confirmation that shows your question/chunk counts.
- **Background completion notifications.** Chrome alarms are scheduled for the study and test timers, so you get a notification even if the tab is in the background or closed. Opening the app after expiry auto-advances the session.
- **Auto-submit.** When the test timer reaches `00:00`, answers lock and grading starts automatically.

### Retrieval test and feedback

- **AI-written test based on your session.** Short-answer questions (2 marks each) and long-answer questions (5 marks each). Defaults: **5 short + 2 long = 20 marks**. The prompt requires at least one short question that connects two keywords and at least one long question that integrates across chunks, and it includes your red/green notes and chunk names.
- **10-minute test timer** (configurable 1–60 minutes) with its own sticky bar and tab title.
- **Submit early or let it auto-submit.** Early submission warns you when questions are blank.
- **Rubric-based grading.** The grader receives the key points, model answers, mark allocations, and your answers. Partial credit is rounded to half marks, and **totals are computed in the app** from validated per-question scores rather than trusting a model-reported total.
- **Detailed review.** Overall percentage, computed grade label, whole-answer feedback, strengths, gaps, concrete next steps, a **next TLS loop** suggestion, and a per-question card with your answer, the model answer, examiner feedback, and specific missing points.
- **Markdown report download.** Save the entire graded session as a shareable/archivable `.md` report.
- **Study again / new subject.** Restart the same subject (prefilled on the landing page) or start fresh.

### Reliability and configuration

- **Bring-your-own-key settings:** OpenRouter API key (with show/hide and a **Test key** button), model ID (default `openai/gpt-4o-mini`), keyword count, study time, test time, and question counts.
- **Strict response validation.** Every AI response must parse as JSON and satisfy exact counts/fields. A malformed response is automatically retried once with a repair note; if it still fails, you see a clear error with a retry path.
- **Friendly API errors.** Invalid keys, insufficient credits, rate limits, bad model IDs, timeouts, and network failures each produce an actionable message.
- **No lost work on AI failure.** If test generation or grading fails, your notes, chunks, answers, and timer state are preserved; retry or open settings and try again.
- **No build step.** Plain ES modules, one stylesheet, and a Manifest V3 service worker. Load the repository folder directly as an unpacked extension.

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
5. Click the icon. The app opens in a full tab and stays there for the whole session.

> **Why a full tab instead of a popup?** A popup closes as soon as you click elsewhere, which would kill a 30-minute notepad. The toolbar icon opens a dedicated tab, reuses it if it is already open, and opens it automatically on first install.

## Set up OpenRouter

1. Create an OpenRouter API key at [openrouter.ai/keys](https://openrouter.ai/keys). A key with a spending limit is recommended.
2. Open Blindmap Helper and click **Connect OpenRouter** (or the gear icon → **Settings**).
3. Paste the key. Click **Test key** to verify it against OpenRouter without spending tokens on a completion.
4. Choose a model. The default is `openai/gpt-4o-mini`; any OpenRouter model ID that follows instructions and returns JSON works. Smaller, faster, inexpensive models are usually plenty for this workflow.
5. Optionally adjust the session defaults, then click **Save settings**.

Your key is stored in `chrome.storage.local` inside your Chrome profile and is sent **only** to `https://openrouter.ai`. It is never synced, logged, or sent to a server owned by this project (there is no such server). Usage is billed by OpenRouter to your account.

## Using Blindmap Helper

1. **Name your subject.** Type it on the landing page (for example, *Photosynthesis* or *The French Revolution*) and press **Start blindmap**. If you have no key yet, the app asks for one and remembers your subject.
2. **Let the timer start.** Once the keywords arrive, they appear in random order and the countdown begins immediately.
3. **Ask in red.** Under a keyword, type a question you are genuinely curious about and press `Enter`. Add as many as you like. `Shift+Enter` adds a newline inside a question. Everything you type in the notepad is red.
4. **Turn it green when it is earned.** When you can explain the answer in your own words and connect it to another idea, click the circle beside the question. The question turns green. Click again to reopen it.
5. **Chunk by moving.**
   - **Drag** the dotted grip to a chunk column, onto the dashed **New chunk** zone, or onto another card to drop it just before that card.
   - Or **click/press the grip** to open a destination menu (best for touch and keyboard).
   - Rename chunks inline; dissolve a chunk with its `×` button to return its keywords to **Keywords**.
   - Use **+ Add your own keyword** at the bottom of the inbox if the AI missed something.
6. **Finish when the timer ends — or early.**
   - When the countdown hits `00:00`, the study board locks and the AI writes your test. You can also click **Finish early** and confirm.
   - While studying, **Pause** freezes the countdown and the tab title starts with `Paused`.
   - Reloading or closing the tab does not lose your work; reopen the app and the timer resumes from the correct remaining time.
7. **Take the retrieval test.** You get 10 minutes by default. Answers autosave. Click **Submit test** when done (you will be warned about blank answers), or let the timer reach `00:00` to auto-submit.
8. **Review the feedback.** Read the overall grade, strengths, gaps, next steps, and TLS advice. Open each question card (incorrect/partial ones open by default) to compare your answer with the model answer and see what was missing. Click **Download report** to keep a Markdown copy.
9. **Close the loop.** Choose **Study this subject again** to return to the landing page with the subject prefilled, or **New subject** to start fresh.

### Keyboard and touch quick reference

| Action | How |
| --- | --- |
| Submit a new question or custom keyword | `Enter` in its input |
| New line in a question or answer | `Shift+Enter` |
| Finish renaming a chunk / leave a field | `Enter` or click away |
| Move a keyword without dragging | Click or press `Enter` on the grip button, then choose a destination |
| Delete a question | `×` at the right of the question row, or clear its text and leave the field |
| Pause / resume the study timer | **Pause** / **Resume** in the top bar |
| Dismiss any dialog | `Esc` or click the backdrop |

## Settings reference

| Setting | Default | Allowed range | Notes |
| --- | --- | --- | --- |
| OpenRouter API key | *(empty)* | — | Stored locally; **Test key** checks it against `/api/v1/key`. |
| OpenRouter model ID | `openai/gpt-4o-mini` | Any valid OpenRouter model ID | Used for keywords, test generation, and grading. |
| Keywords | `15` | 5–30 | Locked in when a session starts. |
| Study sprint | `30` minutes | 1–120 | Locked in when a session starts. |
| Test time | `10` minutes | 1–60 | Applies the next time a test is built. |
| Short-answer questions | `5` | 3–8 | 2 marks each. Applies the next time a test is built. |
| Long-answer questions | `2` | 1–4 | 5 marks each. Applies the next time a test is built. |

Settings are saved in `chrome.storage.local` under `blindmap.settings.v1`. Changing settings during an active session never alters the running countdown; question counts and test time are read fresh when the test is generated.

## Screenshots

| Landing | Retrieval test |
| --- | --- |
| ![Landing page](docs/screenshots/setup.png) | ![Retrieval test](docs/screenshots/test.png) |

![Results and feedback](docs/screenshots/results.png)

<p align="center"><img src="docs/screenshots/mobile-study.png" alt="Mobile study workspace" width="320"></p>

The screenshots use realistic mock data from `scripts/capture-screenshots.mjs`; no API key is shown. See also the full-length [results page capture](docs/screenshots/results-full.png).

## How it works

### Project structure

```text
.
├── manifest.json              # Manifest V3: permissions, icons, service worker
├── background.js              # Opens/focuses the app tab; fires timer notifications
├── app.html                   # App shell + settings / confirm / move dialogs
├── styles.css                 # Design system and responsive layout (no framework)
├── src/
│   ├── app.js                 # UI rendering, event delegation, session flow, timers
│   ├── ai.js                  # Prompts, JSON extraction, validation, retries, grading math
│   ├── openrouter.js          # Chat + key-validation requests, timeouts, error mapping
│   ├── state.js               # Session creation, notes, chunks, test lifecycle, restore logic
│   ├── timer.js               # Pure timer math (create/pause/resume/expiry/format)
│   ├── settings.js            # Settings sanitising and form validation
│   ├── storage.js             # chrome.storage.local wrapper
│   ├── report.js              # Markdown report builder
│   ├── constants.js           # Defaults, limits, stages, storage keys
│   ├── utils.js               # Shuffle, escaping, rich text, formatting, debounce
│   └── icons.js               # Inline SVG icons and logo mark
├── icons/                     # Extension icons
├── tests/
│   ├── *.test.js              # Node unit tests (no dependencies)
│   └── e2e/                   # Playwright tests loading the real unpacked extension
├── scripts/capture-screenshots.mjs
└── docs/screenshots/
```

### Session flow

```text
Landing ──► generating keywords ──► STUDY (sticky countdown, red/green notes, chunks)
                                      │
                    timer ends / Finish early
                                      ▼
                              generating test ──► TEST (sticky countdown, answers autosave)
                                      │                       │
                                 error? retry        submit / timer ends
                                      │                       ▼
                                      └──────────────► grading ──► RESULTS ──► report / study again
                                                         │
                                                    error? retry
```

### AI requests

All calls go to `https://openrouter.ai/api/v1/chat/completions` from the extension page with `Authorization: Bearer <key>`, `HTTP-Referer`, and `X-Title` headers.

| Call | Temperature | Output contract | Failure handling |
| --- | --- | --- | --- |
| **Keywords** | 0.8 | `{"keywords": [exactly N unique strings]}` | Validate count/uniqueness; retry once with a repair note; then shuffle client-side. |
| **Test** | 0.5 | `{"shortAnswer": [S questions], "longAnswer": [L questions]}` with `prompt`, `keyPoints`, `modelAnswer` | Validate exact counts and required fields; retry once; assign stable IDs `s1…`, `l1…` and fixed marks (2 / 5). |
| **Grading** | 0.15 | `{"questions": [per-question marks/feedback/missing], "overallFeedback", "strengths", "gaps", "nextSteps", "tlsAdvice"}` | Verify every question ID is graded with a numeric score; retry once; clamp to 0…max, round to half marks, derive verdicts, compute totals and percentage locally. |

The test prompt includes the full keyword list, chunk names with their members, and each keyword's questions tagged `[red]` or `[green]`. The grading prompt receives the mark scheme, key points, model answers, and the student's answers (blank answers are marked explicitly). Long inputs are truncated safely for the prompt while the stored session keeps the full text.

### Timers and persistence

- **Timers are timestamps, not decrementing counters.** A running timer stores `endsAt`; the visible clock is computed from `Date.now()` on every tick. Pausing stores `remainingMs`. This keeps time accurate if Chrome throttles the tab or the machine sleeps.
- **Alarms back up the on-page ticker.** `chrome.alarms` wakes the service worker at `endsAt` to show a notification even if the app tab is backgrounded or closed. On reload, the page notices an expired timer and automatically generates the test or submits for grading.
- **Everything is local.** `chrome.storage.local` holds three keys: `blindmap.settings.v1`, `blindmap.session.v1`, and `blindmap.draft-subject.v1`. Typing is saved with a short debounce; structural changes, phase transitions, timers, and test submissions save immediately. Writes are flushed on `pagehide`/hidden-tab transitions.
- **Restore is defensive.** Loaded sessions are rebuilt: invalid keywords are dropped, each keyword appears in exactly one column, the inbox is restored first, orphaned keywords return to the inbox, and corrupt or incompatible sessions are discarded.
- **Error states are recoverable.** A failed test generation or grading pass stores the error against the session and renders a retry screen. Retrying reuses the saved notes/answers; it never charges ahead with a broken state.

### Extension entry points

- `chrome.action.onClicked` → open the app tab, or focus the existing one via `chrome.runtime.getContexts`.
- `chrome.runtime.onInstalled` (install only) → open the app automatically.
- `chrome.alarms.onAlarm` → show a completion notification for the study or test timer.
- `chrome.notifications.onClicked` → focus/open the app.

## Privacy and permissions

| Permission | Why it is requested |
| --- | --- |
| `storage` | Save settings, the active session, notes, test, and answers locally. |
| `alarms` | Schedule a one-shot background alarm at the timer's end so you get a notification even when the tab is not focused. |
| `notifications` | Show the study/test completion notification. |
| `https://openrouter.ai/*` (host permission) | Send chat-completion and key-check requests from the extension to OpenRouter. |

- **No analytics, telemetry, ads, remote code, or project-owned backend.**
- **API key:** stored only in `chrome.storage.local` in your browser profile. Any extension page or local process with access to your Chrome profile could read local storage, so use a limited/spending-capped key and don't use a shared Chrome profile if that matters to you.
- **Study content:** your subject, keywords, questions, answers, and feedback live in local storage. They leave the browser only in requests to OpenRouter (and whatever OpenRouter's own policies do with them).
- **Downloads:** the **Download report** button creates a Markdown file using a local Blob; no network request is involved.
- **Clearing data:** “Start over” removes the saved session; removing the extension removes its storage (subject to Chrome's behaviour).

## Testing and development

The extension has no runtime dependencies and no bundler. Development dependencies are only for the Playwright tests.

```bash
npm install
npx playwright install chromium

npm test           # 50 Node unit tests: timers, state, settings, AI parsing/retry, grading math, API errors, report
npm run test:e2e   # 6 Playwright scenarios against the real unpacked extension with OpenRouter mocked
node scripts/capture-screenshots.mjs   # regenerate docs/screenshots
```

### What is covered

**Unit tests (`tests/*.test.js`)** — pure logic, run with Node's built-in test runner:

- timer creation, pause/resume, expiry, clock formatting, urgency thresholds, restore repair;
- session creation, dedupe, notes, red↔green toggling, custom keywords, chunk move/reorder/dissolve, stats, test lifecycle, restored-session repair;
- settings repair and strict form validation;
- JSON extraction, keyword/test/grading validation, automatic retry after invalid model output, no retry on API errors, half-mark rounding and clamping, totals computed locally;
- OpenRouter request shape, auth headers, HTTP error mapping (401/402/403/404/429/5xx/400), network/timeout/empty responses, key validation;
- Markdown report contents.

**End-to-end tests (`tests/e2e/blindmap.spec.js`)** — Playwright launches Chromium with the unpacked extension and intercepts `https://openrouter.ai/**` at the network boundary. No real API key or credits are needed. Scenarios cover:

1. the complete loop — settings validation and key test, start, red/green notes, blank cleanup, chunk creation, drag-and-drop and button-based moves, custom keywords, pause persistence across reload, finish early, test generation, reload mid-test, blank-answer warning, grading, report download, study again, and alarm scheduling/cleanup;
2. test-generation failure → saved notes → retry;
3. expired study timer on reload → auto-build test; expired test timer → auto-submit → grading failure → retry;
4. live countdown expiry (without reload) for both study and test timers;
5. cancelling keyword generation and changing settings mid-generation never hijack the screen;
6. mobile viewport (390 × 844): no page-level horizontal overflow, sticky timer while scrolling, touch-friendly move dialog, and test layout.

> **Note:** Automated tests mock OpenRouter, so they verify request/response handling rather than the live quality of any particular model. For real use, try your chosen model on a low-stakes subject first. Model availability and pricing are controlled by OpenRouter.

### Adding or changing things

- **Prompt changes:** edit `buildKeywordMessages`, `buildTestMessages`, or `buildGradingMessages` in `src/ai.js`. Keep the strict JSON shapes and update the parsers/validators and tests together.
- **A new setting:** add the default and limit in `src/constants.js`, validation in `src/settings.js`, a field in `app.html`, and wiring in `src/app.js`; extend `tests/settings.test.js`.
- **UI/style:** `styles.css` is organised by section with tokens at the top. No CSS framework is used.
- **Icons:** `icons/` holds PNGs generated for 16/32/48/128 px; `src/icons.js` holds inline SVG UI icons.

## Limitations

- **One active session at a time.** The latest session is restored on reload; starting a new session replaces it (download the report first if you want a permanent copy). There is no history dashboard yet.
- **Bring your own key and pay OpenRouter directly.** The project has no server and cannot provide keys or subsidise usage.
- **AI output is fallible.** Questions, model answers, and marks can be wrong or harsh; the review screen shows model answers and key-point-based feedback so you can judge them. Malformed JSON is retried once and then surfaced as an error.
- **Fixed assessment format.** Short answers are always 2 marks and long answers 5 marks; there are no multiple-choice, cloze, or diagram questions yet. The UI and prompts are English-only.
- **Desktop-first authoring.** The layout adapts to 390 px and offers touch/keyboard moving, but the full chunk board is most comfortable on a tablet or desktop. A full-tab UI is used instead of a popup so the timer and notepad survive focus changes.
- **Chrome/Chromium only.** Built for Manifest V3 with Chrome 116+ APIs (`chrome.runtime.getContexts`, `dialog`, `field-sizing` as progressive enhancement).
- **No canvas connector lines.** Chunks are represented as columns of keyword cards; visual mindmap links are a future feature.

## Possible future features

These are ideas that fit naturally on top of the current architecture, roughly in order of learning impact:

### Retrieval and memory
- **Blind-map-from-memory mode.** After the sprint, hide the keyword list and notes, show an empty board, and have the learner rebuild their chunks from memory before comparing with their saved map.
- **Spaced revision queue.** Schedule short re-tests at 1, 3, and 7 days (and let iCal/notifications remind you) — the natural next step after the initial high-intensity session.
- **Adaptive re-test.** Generate a follow-up test focused on the question IDs and keywords you missed, or on chunks that stayed mostly red.
- **Interleaving sessions.** Mix keywords or tests from two related subjects (e.g., photosynthesis + cellular respiration) to train discrimination.
- **Retrieval streak and session history.** Keep past sessions with scores, answered rate, chunks, and test snapshots; show progress over time and weak keywords. Exportable archive first, optional encrypted sync later.

### AI coach and prompts
- **Socratic hint mode.** A "nudge me" button that asks a guiding question instead of giving an answer while you work a red question.
- **Chunk suggestions.** Optionally ask the model for 2–3 possible chunking schemes *after* you have made your own, so it never replaces your first attempt.
- **Question-quality feedback.** Flag vague or recall-only questions and suggest sharper "why / how / compare / apply" phrasing.
- **Teach-back / Feynman prompt.** Ask the learner to explain a chunk in plain language; the model grades the explanation for gaps.
- **Exam-board or syllabus alignment.** Let the learner paste a syllabus or learning objectives and generate keywords/questions mapped to them.
- **Multi-language UI and sessions.** Generate keywords/tests in the learner's chosen language while keeping the interface localised.

### Board and authoring
- **Canvas view with connector lines.** Auto-arrange chunks as a mindmap, allow cross-links between keywords, and switch between board and canvas layouts.
- **Card collapse and search.** Collapse all cards in a chunk, filter by red/green status, and search questions across the board.
- **Rich notes and images.** Attach short answers, diagrams, or textbook snippets to questions; snap a photo/PDF page and extract candidate keywords.
- **Export options.** Chunk outline as Markdown/OPML, flashcards as Anki CSV/APKG, or a full session archive (JSON) for backup.
- **Undo/redo for board moves.** A small history stack for accidental chunk dissolves or drops.

### Assessment
- **More question types.** Multiple choice, cloze, labelling a diagram, or numerical questions with tolerance.
- **Rubric presets.** Choose mark schemes by exam style, or supply your own rubric per session.
- **Oral/teach-back answers.** Speech-to-text recordings for long answers with the same grading pipeline.
- **Configurable marks.** Let the learner set marks per question type instead of fixed 2/5.
- **Custom test title/instructions** and an optional "closed notes" reminder screen before the timer starts.

### Platform and workflow
- **Side-panel / popup quick controls.** A compact side panel that shows only the countdown and quick-add question while browsing source material, with the full board in the tab.
- **Cross-device sync without the key.** Sync sessions/reports via `chrome.storage.sync` or an optional account; the API key should remain device-local or be stored in a session-only vault.
- **Local and OpenAI-compatible models.** Allow an OpenRouter-compatible base URL for Ollama/LM Studio so privacy-sensitive learners can run a local model.
- **Study templates and classroom mode.** Shareable subject presets, and a teacher view that compares anonymised score/gap patterns.
- **Accessibility polish.** Font-size controls, high-contrast and sepia/dark themes, a command palette, and optional spoken timer announcements.

## Credits and references

- **Justin Sung / iCanStudy — Traffic Light System and inquiry-based learning.** The red/green prompt-and-answer cycle, "collecting and processing" notes, and chunking behaviours are based on the inquiry-based learning / TLS lessons published by iCanStudy. See [iCanStudy](https://www.icanstudy.com/) and Justin Sung's [YouTube channel](https://www.youtube.com/@JustinSung).
- **Ahmni — High Intensity Mindmap Training – Train Learning Like a Sport.** Reference for the timed, high-intensity session format and immediate retrieval test: [watch on YouTube](https://www.youtube.com/watch?v=Mgk0I6o5UG0). More mindmap practice material: [Ahmni's Mindmap Practice List](https://ahmni.app/blog/mindmap-practice-list) and [GRINDE Maps vs Buzan Mindmaps](https://ahmni.app/blog/icanstudy-grinde-maps-vs-buzan-mindmaps/).
- **OpenRouter** for a single API surface across models: [openrouter.ai](https://openrouter.ai/).
- Built with vanilla ES modules, Chrome Manifest V3, and Playwright for end-to-end testing. No runtime third-party libraries are bundled.

This project is an independent study tool. It does **not** include, reproduce, or redistribute any iCanStudy course material, and it is **not affiliated with Justin Sung, iCanStudy, or Ahmni**.

## License

[MIT](LICENSE) © 2026 Pogatory

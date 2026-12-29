# Session handoff

## Workspace and state

- Repository: `arthpatel171/SATQuestionBankExtension`
- Workspace: `C:\Users\arthp\OneDrive\Desktop\Code\QuestionBankExtension`
- The worktree has uncommitted changes. No commit was created.
- The extension is a Manifest V3 Chrome extension for the SAT Suite Educator
  Question Bank. The side panel requires Chrome 116 or newer.

## Implemented behavior in the current worktree

- Answer choices are selectable cards with keyboard navigation and eliminate /
  undo controls. **Check answer** reads the page's `Correct Answer: X` rationale
  and styles the correct and selected choices.
- The answer check automatically saves a correct/incorrect outcome for the
  current question. Correct question IDs are green; incorrect IDs are red.
  **Review** remains a separate yellow override and removing it restores the
  saved answer outcome.
- Clicking a question ID, **Back**, or **Next** opens the side panel. Timing
  starts when a question ID appears or changes and stops on **Check answer**.
- After an incorrect result is determined, the side panel shows **Notes for
  Error Log**. **Save** appends the note to `chrome.storage.local` under
  `satMistakeLog`.
- The clipboard icon in the panel header toggles the SAT mistakes log table.
  It shows Question ID, Domain, and Notes; question IDs attempt to open the
  matching question in the active Question Bank tab.
- Error-log records also retain the selected answer, section, and save time.
  Saving is rejected with a visible status message if the note is blank or the
  page's section/domain metadata cannot be read.

## Storage and message flow

- `questionStatuses` in `chrome.storage.local`: per-question outcome and review
  state. The code accepts legacy string statuses as well as the current record
  shape.
- `questionStopwatch` in `chrome.storage.session`: current tab, question ID,
  start/stop times, answer outcome, answer text, section, and domain.
- `satMistakeLog` in `chrome.storage.local`: saved error-log entries.
- `content.js` sends stopwatch/outcome messages to `service-worker.js`. The
  service worker serializes stopwatch writes and updates session storage; the
  side panel observes storage changes.
- Question section/domain are read from the question banner table headings.

## Main files

- `content.js`, `content.css`: injected question controls, answer checking,
  question outcome/review state, and stopwatch/error-log messaging.
- `service-worker.js`: opens the side panel and updates stopwatch session data.
- `stopwatch.html`, `stopwatch.js`, `stopwatch.css`: stopwatch, conditional
  error-note form, and mistakes-log table.
- `popup.js`, `popup.css`, `popup.html`: toolbar popup listing saved statuses.
- `manifest.json`: MV3 permissions, service worker, content script, and side
  panel configuration.
- `README.md`: installation and user-facing behavior.
- `requirements.md`: broader intended project requirements.

## Known gaps and verification

- `requirements.md` also describes future requirements not implemented in the
  current source: per-domain accuracy, answered counts for search results,
  automatic **Exclude Active Questions**, Desmos controls, and math free-response
  equivalence checking.
- The toolbar popup does not currently have an **Open sidebar** button. The
  side panel opens from the specified Question Bank controls.
- Static checks previously passed: `node --check` for `content.js`,
  `service-worker.js`, and `stopwatch.js`; manifest JSON validation; workspace
  diagnostics; and `git diff --check`. Live Chrome behavior has not been
  verified.
- For manual verification, reload the unpacked extension from
  `chrome://extensions`, refresh the Question Bank tab, open a question by each
  of the three navigation actions, check correct and incorrect answers, save a
  note on an incorrect answer, and verify the clipboard log and question links.

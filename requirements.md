# SAT Suite Question Bank Extension Requirements

## 1. Purpose

The extension enhances SAT Suite Question Bank practice by tracking question
outcomes, supporting interactive answer entry, timing practice, and recording
mistakes for later review.

## 2. Question outcomes and review status

- Present answer choices as interactive choices and allow the user to select
  an answer and check it.
- When a checked answer is correct, mark the question ID green. When it is
  incorrect, mark the question ID red.
- Do not provide separate manual Correct or Incorrect buttons; the answer
  checking result is the source of those outcomes.
- Provide a **Mark for Review** control beside the question ID. Marking a
  question for review makes its ID yellow, taking visual precedence over its
  correct or incorrect color.
- Review status is independent of the answer outcome. When review is removed,
  restore the existing green or red outcome color, if one exists.
- Retain question outcomes and review status when the user navigates away and
  returns to a question.

## 3. Stopwatch

- Show the stopwatch in the sidebar when the user opens a question by clicking
  its question ID or uses **Back** or **Next**.
- Start or reset the stopwatch when the newly opened question appears.
- Stop the stopwatch when the user clicks **Check answer**, whether the answer
  is correct or incorrect.
- Display the elapsed time and current question ID in the sidebar.
- Store the current stopwatch state in Chrome session storage.
- Require Chrome 116 or newer for programmatic side-panel opening.
- Associate the displayed timing with the currently open question.

## 4. Error log

- When an answer is incorrect, show a notes box at the bottom of the side panel,
  in the same position in every view, with the label **Notes for Error Log**.
  Hide it once the note is saved. Keep it hidden until the answer checker
  determines that the submitted answer is incorrect.
- Provide a **Save** action that saves the note to a central, consolidated
  error log.
- Store saved notes in Chrome local storage so the log remains available across
  browser sessions.
- Provide a clipboard icon at the top-right of the side panel that opens the
  SAT mistakes log table.
- The table must display the question ID, domain, and saved mistake notes.
- Each error-log entry must include:
  - The user's submitted answer.
  - The question ID.
  - The section: **Reading and Writing** or **Math**.
  - The question domain.
- Support these domains:
  - Craft and Structure
  - Information and Ideas
  - Standard English Conventions
  - Expression of Ideas
  - Algebra
  - Advanced Math
  - Problem-Solving and Data Analysis
  - Geometry and Trigonometry
- Make each question ID in the error log clickable; clicking it opens that
  question in the active Question Bank tab.
- Show the user's error-log notes together in one place for review.
- Allow a saved note to enter edit mode from its edit control or by
  double-clicking the note text, with Save and Cancel actions.

## 5. Accuracy and search progress

- Display an accuracy percentage for each supported domain.
- Calculate domain accuracy from checked questions in that domain:
  correct checked answers divided by all checked answers, multiplied by 100.
- In the search results, track how many questions in the current result set the
  user has answered.
- Treat a question as answered for this count when the user checks an answer.

## 6. Search behavior

- When a question search is present, automatically check **Exclude Active
  Questions** if that checkbox is available.

## 7. Desmos

- Make Desmos available for Math questions.
- Provide a Desmos icon beside the **Mark for Review** control that opens
  Desmos.
- Provide an **Open Desmos** control in the sidebar. Activating it displays
  Desmos across the sidebar's full available area.

## 8. Math free-response answers

- For Math questions that require a free-response answer, show an answer input
  box instead of choice-selection controls.
- Accept answers using SAT answer-entry conventions.
- Evaluate mathematical equivalence rather than relying only on identical text;
  mathematically equivalent valid answers must be marked correct.

## 9. Data and behavior

- Keep question outcomes, review status, stopwatch timing, error-log entries,
  and search progress associated with the relevant question or result set.
- The error log must remain available for later review after its entry is
  submitted.
- Use the section and domain associated with the current question when creating
  error-log entries and calculating domain accuracy.

## 10. Acceptance criteria

- Correct and incorrect checked answers produce green and red question IDs,
  respectively; review marking produces yellow, and removing review restores
  the prior outcome color.
- Opening or navigating to a question starts its stopwatch; checking an answer
  stops it.
- An incorrect answer allows the user to enter and submit an error note, and
  the saved log entry contains the answer, question ID, section, and domain.
- Saving a note adds a row to the SAT mistakes log table, which is opened from
  the clipboard icon in the side panel.
- A question ID in the error log opens its corresponding Question Bank
  question.
- A saved error-log note can be edited using its edit control or by
  double-clicking the note text, and the edit view offers Save and Cancel.
- Domain accuracy and the answered count for the current search results update
  as answers are checked.
- Desmos can be opened from both specified controls for Math questions, and
  fills the sidebar when launched there.
- Math free-response evaluation accepts valid SAT-formatted answers, including
  mathematically equivalent forms.
# SATQuestionBankExtension
Transforms the SAT Question bank into a more effective study tool by tracking questions, integrating Desmos, checking answers, and more.

This Chrome extension adds a **Review** button beside the existing **Next**
button on the SAT Suite Educator Question Bank:

- Review (yellow)

Checking an answer automatically marks its question ID green when correct or
red when incorrect. Marking a question for review makes its ID yellow; clearing
the review mark restores its saved answer outcome color. To see saved question
statuses, right-click the extension icon and choose **Options**.

The top of the question popup shows how many different questions you have
answered in the current search. Each combination of assessment, section, and
domains keeps its own saved count.

Answer choices appear as lettered cards. Click a card to select it, or click the
crossed-letter control beside it to eliminate it; eliminated choices can be
restored with Undo. Select a choice and use Check answer to reveal the site's
explanation; the extension reads its `Correct Answer: X` label and marks the
selected and correct choices. Choice interactions reset when the question
changes.

Opening a question by clicking its question ID, **Back**, or **Next** opens the
Chrome side panel. Its stopwatch starts when the new question appears and stops
when **Check answer** is clicked. An incorrect result reveals a **Notes for
Error Log** textbox at the bottom of the panel, whichever view is open. Save a
note to hide the textbox and add it to the SAT
mistakes log, opened with the clipboard icon in the panel's top-right corner.
The log lists the question ID, domain, and notes; clicking an ID opens that
question in the active Question Bank tab.

The side panel closes when the question popup closes and is hidden on other tabs.
Click the extension icon to open the panel on any tab without a question.

## Install locally

Chrome 116 or newer is required for the stopwatch side panel.

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select this project folder.
5. Open or reload the SAT Suite Educator Question Bank page.

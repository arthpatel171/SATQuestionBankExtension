# SATQuestionBankExtension
Transforms the SAT Question bank into a more effective study tool by tracking questions, integrating Desmos, checking answers, and more.

This Chrome extension adds three visible buttons to the left of the existing
`Next` button on the SAT Suite Educator Question Bank:

- Correct (green)
- Incorrect (red)
- Review (yellow)

Clicking a button colors the current question ID and stores its status. Open the
extension popup to see all stored question IDs in their corresponding colors.

Answer choices appear as lettered cards. Click a card to select it, or click the
crossed-letter control beside it to eliminate it; eliminated choices can be
restored with Undo. Select a choice and use Check answer to reveal the site's
explanation; the extension reads its `Correct Answer: X` label and marks the
selected and correct choices. Choice interactions reset when the question
changes.

## Install locally

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select this project folder.
5. Open or reload the SAT Suite Educator Question Bank page.

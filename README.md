# SATQuestionBankExtension
Transforms the SAT Question bank into a more effective study tool by tracking questions, integrating Desmos, checking answers, and more.

This Chrome extension adds a **Review** button beside the existing **Next**
button on the SAT Suite Educator Question Bank:

- Review (yellow)

Checking an answer automatically marks its question ID green when correct or
red when incorrect. Marking a question for review highlights its ID in yellow;
clearing the review mark restores its saved answer outcome color. To see saved
question statuses, right-click the extension icon and choose **Options**. Click
Correct, Incorrect, or Review there to show only those questions.

The results list has a full-width pager that shows every page number, so any page
is one click away. A bar under each number shows how much of that page is
answered, and finished pages turn green with a check mark.

Answer choices appear as lettered cards. Click a card to select it, or click the
crossed-letter control beside it to eliminate it; eliminated choices can be
restored with Undo. Select a choice and use Check answer to reveal the site's
explanation; the extension reads its `Correct Answer: X` label and marks the
selected and correct choices. A message under the choices shows the result, your
time against SAT pace, and a **See why** button that opens the explanation.
Choice interactions reset when the question changes.

Opening a question by clicking its question ID, **Back**, or **Next** opens the
Chrome side panel. Its stopwatch starts when the new question appears and stops
when **Check answer** is clicked. The ring fills at real SAT pace: 1:11 for a
Reading and Writing question and 1:35 for a Math question. Below it, each answer
you check today fills in a bubble toward your daily goal. Each
question counts once a day.

The **Progress** view shows your day streak, accuracy and average time for each
domain, and the daily goal setting. Each question counts once, with the first
answer you checked; **I was right** and **I was wrong** correct it before you leave
the question. Progress starts from the first answer checked after this feature was
added.

An incorrect result reveals a **Notes for Error Log** textbox at the bottom of
the panel, whichever view is open. Tap a common reason to add it to the note, or
write your own. Save a note to hide the textbox and add it to the SAT mistakes
log, opened with the **Mistakes** tab. The log lists the question ID, domain,
notes, and the answer you gave; clicking an ID opens that
question in the active Question Bank tab, changing the results page or running a
new search for its domain when needed. **Export** saves the whole log as a JSON
file, and **Import** adds the entries from one. If a question is already in the
log, the newer entry is kept.

The side panel closes when the question popup closes and is hidden on other tabs.
On the Question Bank, click the extension icon to open the panel. On any other
tab, the icon opens the Question Bank in a new tab with the panel.

The interface uses the [Lexend](https://fonts.google.com/specimen/Lexend) font,
bundled under the SIL Open Font License in `fonts/OFL.txt`.

## Install locally

Chrome 116 or newer is required for the stopwatch side panel.

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select this project folder.
5. Open or reload the SAT Suite Educator Question Bank page.

"use strict";

const stopwatchStorageKey = "questionStopwatch";
const mistakesLogStorageKey = "satMistakeLog";
const panelTitleElement = document.querySelector("#panel-title");
const stopwatchViewElement = document.querySelector("#stopwatch-view");
const mistakesLogViewElement = document.querySelector("#mistakes-log-view");
const mistakesLogToggleElement = document.querySelector("#mistakes-log-toggle");
const questionIdElement = document.querySelector("#question-id");
const elapsedTimeElement = document.querySelector("#elapsed-time");
const timerStatusElement = document.querySelector("#timer-status");
const errorNotesSectionElement = document.querySelector("#error-notes-section");
const errorNotesElement = document.querySelector("#error-notes");
const saveErrorNoteButton = document.querySelector("#save-error-note");
const errorNoteStatusElement = document.querySelector("#error-note-status");
const mistakesLogBodyElement = document.querySelector("#mistakes-log-body");
const mistakesLogEmptyElement = document.querySelector("#mistakes-log-empty");
const mistakesLogStatusElement = document.querySelector("#mistakes-log-status");
let currentTimer = null;
let timerRevision = 0;
let displayedTimerStartedAt = null;
let mistakesLogRevision = 0;
let mistakesLogWriteQueue = Promise.resolve();

function formatElapsedTime(milliseconds) {
  const totalSeconds = Math.floor(Math.max(0, milliseconds) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return [hours, minutes, seconds]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
}

function renderStopwatch() {
  if (!currentTimer) {
    displayedTimerStartedAt = null;
    errorNotesElement.value = "";
    errorNotesSectionElement.hidden = true;
    questionIdElement.textContent = "Waiting for a question";
    elapsedTimeElement.textContent = "00:00:00";
    timerStatusElement.textContent = "Choose a question to start";
    return;
  }

  if (currentTimer.startedAt !== displayedTimerStartedAt) {
    displayedTimerStartedAt = currentTimer.startedAt;
    errorNotesElement.value = "";
    errorNoteStatusElement.textContent = "";
  }

  errorNotesSectionElement.hidden =
    currentTimer.answerOutcome !== "incorrect";
  const isRunning = currentTimer.stoppedAt === null;
  const endTime = isRunning ? Date.now() : currentTimer.stoppedAt;
  questionIdElement.textContent = `Question ID: ${currentTimer.questionId}`;
  elapsedTimeElement.textContent = formatElapsedTime(
    endTime - currentTimer.startedAt
  );
  timerStatusElement.textContent = isRunning ? "Running" : "Stopped";
}

function renderMistakesLog(entries) {
  mistakesLogBodyElement.replaceChildren();
  const savedEntries = entries.slice().reverse();
  mistakesLogEmptyElement.hidden = savedEntries.length > 0;

  savedEntries.forEach((entry) => {
    const row = document.createElement("tr");
    const questionCell = document.createElement("td");
    const questionButton = document.createElement("button");
    questionButton.type = "button";
    questionButton.className = "log-question-link";
    questionButton.textContent = entry.questionId;
    questionButton.addEventListener("click", () => {
      openQuestionFromMistakesLog(entry.questionId);
    });
    questionCell.appendChild(questionButton);
    row.appendChild(questionCell);

    [entry.domain, entry.notes].forEach((value) => {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.appendChild(cell);
    });
    mistakesLogBodyElement.appendChild(row);
  });
}

function openQuestionFromMistakesLog(questionId) {
  chrome.runtime.sendMessage(
    { type: "openQuestionFromMistakeLog", questionId },
    (response) => {
      const error = chrome.runtime.lastError;
      if (error || !response?.success) {
        console.error(
          "Unable to open the question from the SAT mistakes log.",
          error || questionId
        );
        mistakesLogStatusElement.textContent =
          "Unable to open that question in the active Question Bank tab.";
        return;
      }

      mistakesLogStatusElement.textContent = "";
      showMistakesLog(false);
    }
  );
}

function loadMistakesLog() {
  const loadRevision = mistakesLogRevision;
  chrome.storage.local.get({ [mistakesLogStorageKey]: [] }, (result) => {
    if (loadRevision !== mistakesLogRevision) {
      return;
    }

    if (chrome.runtime.lastError) {
      console.error(
        "Unable to load the SAT mistakes log.",
        chrome.runtime.lastError
      );
      mistakesLogStatusElement.textContent =
        "Unable to load the SAT mistakes log.";
      return;
    }

    const entries = result[mistakesLogStorageKey];
    if (!Array.isArray(entries)) {
      console.error("The saved SAT mistakes log has an invalid format.");
      mistakesLogStatusElement.textContent =
        "Unable to load the SAT mistakes log.";
      return;
    }

    mistakesLogStatusElement.textContent = "";
    renderMistakesLog(entries);
  });
}

function showMistakesLog(showLog) {
  stopwatchViewElement.hidden = showLog;
  mistakesLogViewElement.hidden = !showLog;
  panelTitleElement.textContent = showLog
    ? "SAT mistakes log"
    : "Question stopwatch";
  mistakesLogToggleElement.setAttribute("aria-expanded", String(showLog));
  mistakesLogToggleElement.setAttribute(
    "aria-label",
    showLog ? "Return to stopwatch" : "Open SAT mistakes log"
  );
  if (showLog) {
    loadMistakesLog();
  }
}

function saveErrorNote() {
  if (!currentTimer || currentTimer.answerOutcome !== "incorrect") {
    return;
  }

  const notes = errorNotesElement.value;
  if (!notes.trim()) {
    errorNoteStatusElement.textContent = "Enter notes before saving.";
    return;
  }

  if (!currentTimer.domain || !currentTimer.section) {
    console.error(
      `Unable to save the mistake for question ${currentTimer.questionId}: its section or domain was not found.`
    );
    errorNoteStatusElement.textContent =
      "Unable to save: the question section or domain could not be read.";
    return;
  }

  const timerAtSave = currentTimer;
  const entry = {
    questionId: currentTimer.questionId,
    domain: currentTimer.domain,
    notes,
    answer: currentTimer.answer,
    section: currentTimer.section,
    createdAt: Date.now()
  };
  saveErrorNoteButton.disabled = true;
  errorNoteStatusElement.textContent = "Saving...";

  mistakesLogWriteQueue = mistakesLogWriteQueue.then(
    () =>
      new Promise((resolve) => {
        chrome.storage.local.get(
          { [mistakesLogStorageKey]: [] },
          (result) => {
            if (chrome.runtime.lastError) {
              console.error(
                "Unable to read the SAT mistakes log.",
                chrome.runtime.lastError
              );
              if (currentTimer === timerAtSave) {
                errorNoteStatusElement.textContent =
                  "Unable to save the note.";
              }
              saveErrorNoteButton.disabled = false;
              resolve();
              return;
            }

            const existingEntries = result[mistakesLogStorageKey];
            if (!Array.isArray(existingEntries)) {
              console.error("The saved SAT mistakes log has an invalid format.");
              if (currentTimer === timerAtSave) {
                errorNoteStatusElement.textContent =
                  "Unable to save the note.";
              }
              saveErrorNoteButton.disabled = false;
              resolve();
              return;
            }

            const entries = [...existingEntries, entry];
            chrome.storage.local.set(
              { [mistakesLogStorageKey]: entries },
              () => {
                if (chrome.runtime.lastError) {
                  console.error(
                    "Unable to save the SAT mistake note.",
                    chrome.runtime.lastError
                  );
                  if (currentTimer === timerAtSave) {
                    errorNoteStatusElement.textContent =
                      "Unable to save the note.";
                  }
                  saveErrorNoteButton.disabled = false;
                  resolve();
                  return;
                }

                mistakesLogRevision += 1;
                mistakesLogStatusElement.textContent = "";
                renderMistakesLog(entries);
                if (currentTimer === timerAtSave) {
                  if (errorNotesElement.value === notes) {
                    errorNotesElement.value = "";
                  }
                  errorNoteStatusElement.textContent =
                    "Saved to the SAT mistakes log.";
                }
                saveErrorNoteButton.disabled = false;
                resolve();
              }
            );
          }
        );
      })
  );
}

function loadStopwatch() {
  const loadRevision = timerRevision;
  chrome.storage.session.get(stopwatchStorageKey, (result) => {
    if (timerRevision !== loadRevision) {
      return;
    }

    if (chrome.runtime.lastError) {
      console.error(
        "Unable to load the question stopwatch.",
        chrome.runtime.lastError
      );
      timerStatusElement.textContent = "Unable to load stopwatch";
      return;
    }

    currentTimer = result[stopwatchStorageKey] || null;
    renderStopwatch();
  });
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "session" && changes[stopwatchStorageKey]) {
    timerRevision += 1;
    currentTimer = changes[stopwatchStorageKey].newValue || null;
    renderStopwatch();
  }

  if (areaName === "local" && changes[mistakesLogStorageKey]) {
    mistakesLogRevision += 1;
    const entries = changes[mistakesLogStorageKey].newValue || [];
    if (Array.isArray(entries)) {
      mistakesLogStatusElement.textContent = "";
      renderMistakesLog(entries);
    } else {
      console.error("The saved SAT mistakes log has an invalid format.");
      mistakesLogStatusElement.textContent =
        "Unable to load the SAT mistakes log.";
    }
  }
});

mistakesLogToggleElement.addEventListener("click", () => {
  showMistakesLog(mistakesLogViewElement.hidden);
});
saveErrorNoteButton.addEventListener("click", saveErrorNote);

loadStopwatch();
window.setInterval(renderStopwatch, 250);

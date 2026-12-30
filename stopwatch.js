"use strict";

const stopwatchStorageKey = "questionStopwatch";
const mistakesLogStorageKey = "satMistakeLog";
const savedNoteStorageKey = "savedErrorNoteKey";
const panelTitleElement = document.querySelector("#panel-title");
const stopwatchViewElement = document.querySelector("#stopwatch-view");
const mistakesLogViewElement = document.querySelector("#mistakes-log-view");
const desmosViewElement = document.querySelector("#desmos-view");
const desmosElapsedTimeElement = document.querySelector("#desmos-elapsed-time");
const viewSwitchElement = document.querySelector(".view-switch");
const viewSwitchOptions = Array.from(
  document.querySelectorAll(".view-switch-option")
);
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
const mistakesLogCountElement = document.querySelector("#mistakes-log-count");
const mistakesLogSearchElement = document.querySelector("#mistakes-log-search");
const desmosDomains = new Set([
  "Algebra",
  "Advanced Math",
  "Problem-Solving and Data Analysis",
  "Geometry and Trigonometry"
]);
let currentTimer = null;
let savedErrorNoteKey = null;
let timerRevision = 0;
let displayedTimerStartedAt = null;
let mistakesLogRevision = 0;
let mistakesLogWriteQueue = Promise.resolve();
let editingMistakeQuestionId = null;
let currentMistakeEntries = [];
let currentPanelView = "stopwatch";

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
    updateErrorNotesVisibility();
    questionIdElement.textContent = "Waiting for a question";
    elapsedTimeElement.textContent = "00:00:00";
    desmosElapsedTimeElement.textContent = "00:00:00";
    timerStatusElement.textContent = "Choose a question to start";
    updateDesmosAvailability(null);
    return;
  }

  if (currentTimer.startedAt !== displayedTimerStartedAt) {
    displayedTimerStartedAt = currentTimer.startedAt;
    errorNotesElement.value = "";
    errorNoteStatusElement.textContent = "";
  }

  if (currentTimer.answerOutcome !== "incorrect") {
    savedErrorNoteKey = null;
  }
  updateErrorNotesVisibility();
  const isRunning = currentTimer.stoppedAt === null;
  const endTime = isRunning ? Date.now() : currentTimer.stoppedAt;
  questionIdElement.textContent = `Question ID: ${currentTimer.questionId}`;
  const elapsedTime = formatElapsedTime(endTime - currentTimer.startedAt);
  elapsedTimeElement.textContent = elapsedTime;
  desmosElapsedTimeElement.textContent = elapsedTime;
  timerStatusElement.textContent = isRunning ? "Running" : "Stopped";
  updateDesmosAvailability(currentTimer);
}

function updateDesmosAvailability(timer) {
  const isAvailable =
    timer?.section === "Math" && desmosDomains.has(timer.domain);
  const desmosOption = viewSwitchOptions.find(
    (option) => option.dataset.view === "desmos"
  );
  desmosOption.hidden = !isAvailable;
  viewSwitchElement.classList.toggle("has-desmos", isAvailable);

  if (!isAvailable && currentPanelView === "desmos") {
    showView("stopwatch");
  }
}

function renderMistakesLog(entries) {
  mistakesLogBodyElement.replaceChildren();
  currentMistakeEntries = entries.slice();
  const query = mistakesLogSearchElement.value.trim().toLowerCase();
  const allEntries = entries.slice().reverse();
  const savedEntries = allEntries.filter((entry) =>
    [entry.questionId, entry.domain, entry.notes]
      .some((value) => String(value || "").toLowerCase().includes(query))
  );
  mistakesLogCountElement.textContent = query
    ? `${savedEntries.length} of ${allEntries.length} ${allEntries.length === 1 ? "entry" : "entries"}`
    : `${allEntries.length} ${allEntries.length === 1 ? "entry" : "entries"}`;
  mistakesLogEmptyElement.textContent = allEntries.length
    ? "No matching mistakes found."
    : "No SAT mistakes saved yet.";
  mistakesLogEmptyElement.hidden = savedEntries.length > 0;

  savedEntries.forEach((entry) => {
    const card = document.createElement("article");
    card.className = "mistake-card";

    const heading = document.createElement("div");
    heading.className = "mistake-card-heading";
    const details = document.createElement("div");
    details.className = "mistake-card-details";

    const questionButton = document.createElement("button");
    questionButton.type = "button";
    questionButton.className = "log-question-link";
    questionButton.textContent = entry.questionId;
    questionButton.addEventListener("click", () => {
      openQuestionFromMistakesLog(entry.questionId);
    });
    details.appendChild(questionButton);

    const domainBadge = document.createElement("span");
    domainBadge.className = "domain-badge";
    domainBadge.textContent = entry.domain;
    details.appendChild(domainBadge);
    heading.appendChild(details);

    let editor = null;
    const actions = document.createElement("div");
    actions.className = "log-row-actions";
    const startEditing = () => {
      editingMistakeQuestionId = entry.questionId;
      renderMistakesLog(currentMistakeEntries);
      mistakesLogBodyElement.querySelector(".log-note-editor")?.focus();
    };
    if (editingMistakeQuestionId === entry.questionId) {
      editor = document.createElement("textarea");
      editor.className = "log-note-editor";
      editor.setAttribute("aria-label", `Notes for question ${entry.questionId}`);
      editor.value = entry.notes;
      actions.classList.add("editing");
      const saveButton = document.createElement("button");
      saveButton.type = "button";
      saveButton.textContent = "Save";
      saveButton.addEventListener("click", () => {
        saveEditedMistakeNote(entry.questionId, editor.value);
      });
      actions.appendChild(saveButton);

      const cancelButton = document.createElement("button");
      cancelButton.type = "button";
      cancelButton.textContent = "Cancel";
      cancelButton.addEventListener("click", () => {
        editingMistakeQuestionId = null;
        renderMistakesLog(currentMistakeEntries);
      });
      actions.appendChild(cancelButton);
    } else {
      const editButton = document.createElement("button");
      editButton.type = "button";
      editButton.title = "Edit note";
      editButton.setAttribute("aria-label", `Edit note for question ${entry.questionId}`);
      editButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 5 5 5M4 20l4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10L4 20Z"></path></svg>';
      editButton.addEventListener("click", startEditing);
      actions.appendChild(editButton);

      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.className = "delete-log-entry";
      deleteButton.title = "Delete note";
      deleteButton.setAttribute("aria-label", `Delete note for question ${entry.questionId}`);
      deleteButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 14h12l1-14M9 7V4h6v3"></path></svg>';
      deleteButton.addEventListener("click", () => {
        const confirmed = window.confirm(
          `Delete the error log entry for question ${entry.questionId}?`
        );
        if (!confirmed) {
          return;
        }

        updateMistakesLog((savedEntries) =>
          savedEntries.filter((savedEntry) => savedEntry?.questionId !== entry.questionId)
        );
      });
      actions.appendChild(deleteButton);
    }

    heading.appendChild(actions);
    card.appendChild(heading);

    if (editor) {
      card.appendChild(editor);
      card.appendChild(actions);
    } else {
      const notes = document.createElement("p");
      notes.className = "mistake-card-notes";
      notes.textContent = entry.notes;
      notes.addEventListener("dblclick", startEditing);
      card.appendChild(notes);
    }

    mistakesLogBodyElement.appendChild(card);
  });
}

function updateMistakesLog(updateEntries, onSaved) {
  mistakesLogWriteQueue = mistakesLogWriteQueue.then(
    () =>
      new Promise((resolve) => {
        chrome.storage.local.get({ [mistakesLogStorageKey]: [] }, (result) => {
          if (chrome.runtime.lastError || !Array.isArray(result[mistakesLogStorageKey])) {
            console.error("Unable to read the SAT mistakes log.", chrome.runtime.lastError);
            mistakesLogStatusElement.textContent = "Unable to update the SAT mistakes log.";
            resolve();
            return;
          }

          const entries = updateEntries(result[mistakesLogStorageKey]);
          chrome.storage.local.set({ [mistakesLogStorageKey]: entries }, () => {
            if (chrome.runtime.lastError) {
              console.error("Unable to update the SAT mistakes log.", chrome.runtime.lastError);
              mistakesLogStatusElement.textContent = "Unable to update the SAT mistakes log.";
            } else {
              mistakesLogRevision += 1;
              mistakesLogStatusElement.textContent = "";
              onSaved?.(entries);
              renderMistakesLog(entries);
            }
            resolve();
          });
        });
      })
  );
}

function saveEditedMistakeNote(questionId, notes) {
  if (!notes.trim()) {
    mistakesLogStatusElement.textContent = "Enter notes before saving.";
    return;
  }

  updateMistakesLog(
    (entries) => entries.map((entry) =>
      entry?.questionId === questionId ? { ...entry, notes } : entry
    ),
    () => {
      editingMistakeQuestionId = null;
    }
  );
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
      showView("stopwatch");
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

function showView(viewName) {
  if (viewName === "desmos") {
    const desmosOption = viewSwitchOptions.find(
      (option) => option.dataset.view === "desmos"
    );
    if (desmosOption.hidden) {
      viewName = "stopwatch";
    }
  }

  currentPanelView = viewName;
  stopwatchViewElement.hidden = viewName !== "stopwatch";
  mistakesLogViewElement.hidden = viewName !== "mistakes";
  desmosViewElement.hidden = viewName !== "desmos";
  panelTitleElement.textContent =
    viewName === "mistakes"
      ? "SAT mistakes log"
      : viewName === "desmos"
        ? "Desmos"
        : "Question stopwatch";
  viewSwitchElement.classList.toggle("show-mistakes", viewName === "mistakes");
  viewSwitchElement.classList.toggle("show-desmos", viewName === "desmos");
  document.body.classList.toggle("desmos-mode", viewName === "desmos");
  viewSwitchOptions.forEach((option) => {
    const isActive = option.dataset.view === viewName;
    option.classList.toggle("active", isActive);
    option.setAttribute("aria-pressed", String(isActive));
  });
  if (viewName === "mistakes") {
    loadMistakesLog();
  }
}

// Identifies one wrong answer, so another wrong attempt shows the notes again.
function getErrorNoteKey(timer) {
  return JSON.stringify([timer.questionId, timer.startedAt, timer.answer]);
}

function updateErrorNotesVisibility() {
  if (errorNotesSectionElement.classList.contains("is-saving")) {
    return;
  }

  errorNotesSectionElement.hidden =
    currentTimer?.answerOutcome !== "incorrect" ||
    getErrorNoteKey(currentTimer) === savedErrorNoteKey;
}

function dismissErrorNote(noteKey, event) {
  savedErrorNoteKey = noteKey;
  errorNoteStatusElement.textContent = "";

  // Keyboard clicks have no pointer position, so use the button's center.
  const bounds = saveErrorNoteButton.getBoundingClientRect();
  const fromKeyboard = event.detail === 0;
  launchConfetti(
    fromKeyboard ? bounds.left + bounds.width / 2 : event.clientX,
    fromKeyboard ? bounds.top + bounds.height / 2 : event.clientY
  );

  errorNotesSectionElement.classList.add("is-saving");
  window.setTimeout(() => {
    errorNotesSectionElement.classList.remove("is-saving");
    updateErrorNotesVisibility();
  }, 220);
}

function restoreErrorNote(noteKey) {
  if (savedErrorNoteKey === noteKey) {
    savedErrorNoteKey = null;
  }
  if (currentTimer && getErrorNoteKey(currentTimer) === noteKey) {
    errorNoteStatusElement.textContent = "Unable to save the note.";
    updateErrorNotesVisibility();
  }
}

function saveErrorNote(event) {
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

  const noteKey = getErrorNoteKey(currentTimer);
  const entry = {
    questionId: currentTimer.questionId,
    domain: currentTimer.domain,
    notes,
    answer: currentTimer.answer,
    section: currentTimer.section,
    createdAt: Date.now()
  };
  saveErrorNoteButton.disabled = true;
  dismissErrorNote(noteKey, event);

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
              restoreErrorNote(noteKey);
              saveErrorNoteButton.disabled = false;
              resolve();
              return;
            }

            const existingEntries = result[mistakesLogStorageKey];
            if (!Array.isArray(existingEntries)) {
              console.error("The saved SAT mistakes log has an invalid format.");
              restoreErrorNote(noteKey);
              saveErrorNoteButton.disabled = false;
              resolve();
              return;
            }

            const seenQuestionIds = new Set();
            const entries = existingEntries
              .slice()
              .reverse()
              .filter((existingEntry) => {
                if (typeof existingEntry?.questionId !== "string") {
                  return true;
                }

                if (seenQuestionIds.has(existingEntry.questionId)) {
                  return false;
                }

                seenQuestionIds.add(existingEntry.questionId);
                return true;
              })
              .reverse()
              .filter((existingEntry) => existingEntry?.questionId !== entry.questionId);
            entries.push(entry);
            chrome.storage.local.set(
              { [mistakesLogStorageKey]: entries },
              () => {
                if (chrome.runtime.lastError) {
                  console.error(
                    "Unable to save the SAT mistake note.",
                    chrome.runtime.lastError
                  );
                  restoreErrorNote(noteKey);
                  saveErrorNoteButton.disabled = false;
                  resolve();
                  return;
                }

                mistakesLogRevision += 1;
                mistakesLogStatusElement.textContent = "";
                renderMistakesLog(entries);
                if (errorNotesElement.value === notes) {
                  errorNotesElement.value = "";
                }
                chrome.storage.session.set(
                  { [savedNoteStorageKey]: noteKey },
                  () => {
                    if (chrome.runtime.lastError) {
                      console.error(
                        "Unable to remember the saved note.",
                        chrome.runtime.lastError
                      );
                    }
                  }
                );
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
  const storageKeys = [stopwatchStorageKey, savedNoteStorageKey];
  chrome.storage.session.get(storageKeys, (result) => {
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
    savedErrorNoteKey = result[savedNoteStorageKey] || null;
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

viewSwitchOptions.forEach((option) => {
  option.addEventListener("click", () => {
    showView(option.dataset.view);
  });
});
mistakesLogSearchElement.addEventListener("input", () => {
  renderMistakesLog(currentMistakeEntries);
});
saveErrorNoteButton.addEventListener("click", saveErrorNote);

loadStopwatch();
window.setInterval(renderStopwatch, 250);

"use strict";

const stopwatchStorageKey = "questionStopwatch";
const mistakesLogStorageKey = "satMistakeLog";
const savedNoteStorageKey = "savedErrorNoteKey";
const panelTitleElement = document.querySelector("#panel-title");
const stopwatchViewElement = document.querySelector("#stopwatch-view");
const mistakesLogViewElement = document.querySelector("#mistakes-log-view");
const desmosViewElement = document.querySelector("#desmos-view");
const tabTimeElement = document.querySelector("#tab-time");
const progressViewElement = document.querySelector("#progress-view");
const viewSwitchElement = document.querySelector(".view-switch");
const viewSwitchOptions = Array.from(
  document.querySelectorAll(".view-switch-option")
);
const questionIdElement = document.querySelector("#question-id");
const elapsedTimeElement = document.querySelector("#elapsed-time");
const timerCardElement = document.querySelector("#timer-card");
const dialProgressElement = document.querySelector("#dial-progress");
const paceTargetElement = document.querySelector("#pace-target");
const timerStatusElement = document.querySelector("#timer-status");
const errorNotesSectionElement = document.querySelector("#error-notes-section");
const errorNotesElement = document.querySelector("#error-notes");
const errorReasonsElement = document.querySelector("#error-reasons");
const saveErrorNoteButton = document.querySelector("#save-error-note");
const errorNoteStatusElement = document.querySelector("#error-note-status");
const mistakesLogBodyElement = document.querySelector("#mistakes-log-body");
const mistakesLogEmptyElement = document.querySelector("#mistakes-log-empty");
const mistakesLogStatusElement = document.querySelector("#mistakes-log-status");
const mistakesLogCountElement = document.querySelector("#mistakes-log-count");
const mistakesLogSearchElement = document.querySelector("#mistakes-log-search");
const logTransferStatusElement = document.querySelector("#log-transfer-status");
const importLogButton = document.querySelector("#import-log");
const importLogFileElement = document.querySelector("#import-log-file");
const exportLogButton = document.querySelector("#export-log");
const todaySheetElement = document.querySelector("#today-sheet");
const todayCountElement = document.querySelector("#today-count");
const todayMessageElement = document.querySelector("#today-message");
const goalValueElement = document.querySelector("#goal-value");
const goalDecreaseButton = document.querySelector("#goal-decrease");
const goalIncreaseButton = document.querySelector("#goal-increase");
const progressTipElement = document.querySelector("#progress-tip");
const domainListElement = document.querySelector("#domain-list");
const goalStep = 5;
const maxGoal = 50;
const domainsBySection = {
  "Reading and Writing": [
    "Information and Ideas",
    "Craft and Structure",
    "Expression of Ideas",
    "Standard English Conventions"
  ],
  Math: [
    "Algebra",
    "Advanced Math",
    "Problem-Solving and Data Analysis",
    "Geometry and Trigonometry"
  ]
};
const bubbleIcons = {
  correct: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 13 5 5 9-11"></path></svg>',
  incorrect: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>'
};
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
let isOpeningQuestion = false;
let practiceEntries = null;
let dailyGoal = PracticeLog.defaultGoal;
let renderedDay = null;

// Unchanged text is left alone so screen readers do not repeat it every tick.
function setText(element, text) {
  if (element.textContent !== text) {
    element.textContent = text;
  }
}

function renderDial(state, progress, time) {
  timerCardElement.dataset.state = state;
  dialProgressElement.style.strokeDasharray = `${progress * 100} 100`;
  elapsedTimeElement.classList.toggle("has-hours", time.length > 5);
  setText(elapsedTimeElement, time);
}

function renderStopwatch() {
  if (!currentTimer) {
    displayedTimerStartedAt = null;
    errorNotesElement.value = "";
    updateErrorNotesVisibility();
    renderDial("idle", 0, "0:00");
    setText(tabTimeElement, "Timer");
    setText(paceTargetElement, "");
    setText(timerStatusElement, "Ready when you are");
    setText(questionIdElement, "Open a question to start the clock.");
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
  const elapsed = Math.max(0, endTime - currentTimer.startedAt);
  const time = PracticeLog.formatDuration(elapsed);
  const pace = PracticeLog.paceBySection[currentTimer.section];
  const isOverPace = Boolean(pace) && elapsed > pace;
  const outcome = isRunning ? null : currentTimer.answerOutcome;
  const state = outcome || (isOverPace ? "over" : "running");

  renderDial(state, pace ? Math.min(1, elapsed / pace) : 0, time);
  setText(tabTimeElement, currentPanelView === "stopwatch" ? "Timer" : time);
  setText(
    paceTargetElement,
    pace ? `SAT pace ${PracticeLog.formatDuration(pace)}` : ""
  );
  setText(questionIdElement, `Question ID: ${currentTimer.questionId}`);

  let status = isOverPace ? "Past SAT pace, keep going" : "Clock's running";
  if (!isRunning) {
    const paceSummary = PracticeLog.describePace(elapsed, currentTimer.section);
    const result = { correct: "Correct", incorrect: "Missed it" }[outcome];
    status = [result || "Stopped", paceSummary].filter(Boolean).join(" · ");
  }
  setText(timerStatusElement, status);
  updateDesmosAvailability(currentTimer);
}

function pluralize(count, noun) {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function getTodayMessage(answered, combo, streak) {
  const messages = [];
  if (answered === 0) {
    messages.push(
      streak > 0
        ? `Answer one question to keep your ${streak}-day streak.`
        : "Each answer you check fills in a bubble."
    );
  } else if (answered < dailyGoal) {
    messages.push(`${pluralize(dailyGoal - answered, "question")} to go.`);
  } else {
    messages.push("Goal reached. Anything more is a bonus.");
  }
  if (answered > 0 && combo > 1) {
    messages.push(`${combo} right in a row.`);
  }
  if (answered > 0 && streak > 1) {
    messages.push(`${streak}-day streak.`);
  }
  return messages.join(" ");
}

function renderToday(entries, newAttemptId) {
  const today = PracticeLog.getTodayEntries(entries);
  const shown = today.slice(-maxGoal);
  const firstNumber = today.length - shown.length + 1;
  const bubbleCount = Math.max(dailyGoal, shown.length);

  todaySheetElement.replaceChildren(
    ...Array.from({ length: bubbleCount }, (unused, index) => {
      const entry = shown[index];
      const number = firstNumber + index;
      const bubble = document.createElement("li");
      if (entry) {
        bubble.className = entry.outcome;
        bubble.classList.toggle("just-filled", entry.attemptId === newAttemptId);
        bubble.innerHTML = bubbleIcons[entry.outcome];
        bubble.title = `${entry.questionId}: ${entry.outcome}`;
        bubble.setAttribute("aria-label", `${number}, ${entry.outcome}`);
      } else {
        bubble.textContent = number;
        bubble.setAttribute("aria-hidden", "true");
      }
      return bubble;
    })
  );
  todayCountElement.textContent = `${today.length} of ${dailyGoal}`;
  todayMessageElement.textContent = getTodayMessage(
    today.length,
    PracticeLog.getCombo(today),
    PracticeLog.getDayStreak(entries)
  );
}

function createDomainRow(name, stats) {
  const row = document.createElement("div");
  row.className = "domain-row";
  const heading = document.createElement("div");
  heading.className = "domain-row-heading";
  const label = document.createElement("span");
  label.textContent = name;
  const value = document.createElement("strong");
  value.textContent = stats.answered ? `${stats.accuracy}%` : "–";
  heading.append(label, value);

  const meter = document.createElement("div");
  meter.className = "domain-meter";
  meter.setAttribute("aria-hidden", "true");
  const fill = document.createElement("span");
  fill.style.width = `${stats.accuracy || 0}%`;
  meter.appendChild(fill);

  const detail = document.createElement("div");
  detail.className = "domain-row-detail";
  detail.textContent = stats.answered
    ? `${stats.correct} of ${stats.answered} correct, ${PracticeLog.formatDuration(stats.averageMs)} average`
    : "Not practiced yet";
  row.append(heading, meter, detail);
  return row;
}

function getProgressTip(answered, domains) {
  if (!answered) {
    return "Check an answer and your accuracy for each domain shows up here.";
  }
  // Fewer answers than this say little about a domain.
  const weakest = domains
    .filter(({ stats }) => stats.answered >= 3 && stats.accuracy < 100)
    .sort((first, second) => first.stats.accuracy - second.stats.accuracy)[0];
  return weakest
    ? `${weakest.name} is your best place to gain points right now.`
    : "Answer a few more in each domain to see where to focus.";
}

function renderProgress(entries) {
  const firstAnswers = PracticeLog.getFirstAnswers(entries);
  const totals = PracticeLog.getStats(firstAnswers);
  document.querySelector("#stat-streak").textContent =
    PracticeLog.getDayStreak(entries);
  document.querySelector("#stat-answered").textContent = totals.answered;
  document.querySelector("#stat-accuracy").textContent =
    totals.accuracy === null ? "–" : `${totals.accuracy}%`;
  goalValueElement.textContent = dailyGoal;
  goalDecreaseButton.disabled = dailyGoal <= goalStep;
  goalIncreaseButton.disabled = dailyGoal >= maxGoal;

  const allDomains = [];
  const sections = Object.entries(domainsBySection).map(([section, names]) => {
    const card = document.createElement("section");
    card.className = "domain-section";
    const heading = document.createElement("h2");
    heading.textContent = section;
    card.appendChild(heading);
    names.forEach((name) => {
      const stats = PracticeLog.getStats(
        firstAnswers.filter((entry) => entry.domain === name)
      );
      allDomains.push({ name, stats });
      card.appendChild(createDomainRow(name, stats));
    });
    return card;
  });
  domainListElement.replaceChildren(...sections);
  progressTipElement.textContent = getProgressTip(totals.answered, allDomains);
}

function renderPractice(newAttemptId = null) {
  if (!practiceEntries) {
    return;
  }
  renderedDay = PracticeLog.getDayKey(Date.now());
  renderToday(practiceEntries, newAttemptId);
  renderProgress(practiceEntries);
}

function loadPractice() {
  chrome.storage.local.get(
    {
      [PracticeLog.storageKey]: [],
      [PracticeLog.goalStorageKey]: PracticeLog.defaultGoal
    },
    (result) => {
      if (chrome.runtime.lastError) {
        console.error("Unable to load practice.", chrome.runtime.lastError);
        todayMessageElement.textContent = "Unable to load today's practice.";
        return;
      }
      // A change event during the load is newer than this result.
      practiceEntries ??= result[PracticeLog.storageKey];
      dailyGoal = result[PracticeLog.goalStorageKey];
      renderPractice();
    }
  );
}

function updatePracticeEntries(entries) {
  const previous = practiceEntries || [];
  practiceEntries = entries;
  const isNewAnswer = entries.length > previous.length;
  renderPractice(isNewAnswer ? entries.at(-1).attemptId : null);

  const reachedGoal =
    isNewAnswer &&
    PracticeLog.getTodayEntries(previous).length < dailyGoal &&
    PracticeLog.getTodayEntries(entries).length >= dailyGoal;
  if (reachedGoal) {
    launchConfetti(window.innerWidth / 2, window.innerHeight / 2);
  }
}

function changeDailyGoal(change) {
  const goal = Math.min(maxGoal, Math.max(goalStep, dailyGoal + change));
  chrome.storage.local.set({ [PracticeLog.goalStorageKey]: goal }, () => {
    if (chrome.runtime.lastError) {
      console.error("Unable to save the daily goal.", chrome.runtime.lastError);
    }
  });
}

function updateDesmosAvailability(timer) {
  const isAvailable =
    timer?.section === "Math" && desmosDomains.has(timer.domain);
  const desmosOption = viewSwitchOptions.find(
    (option) => option.dataset.view === "desmos"
  );
  desmosOption.hidden = !isAvailable;
  viewSwitchElement.style.setProperty("--view-count", isAvailable ? 4 : 3);

  if (!isAvailable && currentPanelView === "desmos") {
    showView("stopwatch");
  }
}

// Multiple-choice answers are saved as "A. choice text"; show only the letter.
function getShortAnswer(answer) {
  return answer.match(/^([A-Z])\.(?:\s|$)/)?.[1] || answer;
}

function renderMistakesLog(entries) {
  mistakesLogBodyElement.replaceChildren();
  currentMistakeEntries = entries.slice();
  exportLogButton.disabled = entries.length === 0;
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
    : "No mistakes saved yet. When you miss a question, write down why and it lands here to review before test day.";
  mistakesLogEmptyElement.hidden = savedEntries.length > 0;

  savedEntries.forEach((entry) => {
    const card = document.createElement("article");
    card.className = "mistake-card";

    const heading = document.createElement("div");
    heading.className = "mistake-card-heading";

    const questionButton = document.createElement("button");
    questionButton.type = "button";
    questionButton.className = "log-question-link";
    questionButton.textContent = entry.questionId;
    questionButton.title = "Try this question again";
    questionButton.addEventListener("click", () => {
      openQuestionFromMistakesLog(entry);
    });
    heading.appendChild(questionButton);

    const domainBadge = document.createElement("span");
    domainBadge.className = "domain-badge";
    domainBadge.dataset.section = entry.section || "";
    domainBadge.textContent = entry.domain;
    domainBadge.title = entry.domain;
    heading.appendChild(domainBadge);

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

    // The answer comes before the note so the note can wrap around it.
    if (entry.answer) {
      const answer = document.createElement("p");
      answer.className = "mistake-card-answer";
      answer.textContent = `You answered ${getShortAnswer(entry.answer)}`;
      answer.title = `You answered ${entry.answer}`;
      card.appendChild(answer);
    }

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

function showLogTransferStatus(message, isError = false) {
  logTransferStatusElement.textContent = message;
  logTransferStatusElement.classList.toggle("error", isError);
}

function exportMistakesLog() {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(currentMistakeEntries, null, 2)], {
      type: "application/json"
    })
  );
  const now = new Date();
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
  const link = document.createElement("a");
  link.href = url;
  link.download = `sat-mistakes-log-${day}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  showLogTransferStatus("");
}

// Returns only the fields the log uses, or null if the entry cannot be shown.
function readImportedMistake(entry) {
  const questionId =
    typeof entry?.questionId === "string" ? entry.questionId.trim() : "";
  if (
    !questionId ||
    typeof entry.domain !== "string" ||
    typeof entry.notes !== "string"
  ) {
    return null;
  }

  return {
    questionId,
    domain: entry.domain,
    notes: entry.notes,
    answer: typeof entry.answer === "string" ? entry.answer : null,
    section: typeof entry.section === "string" ? entry.section : null,
    createdAt: Number.isFinite(entry.createdAt) ? entry.createdAt : 0
  };
}

// Each question has one entry. The newer one wins, and a tie keeps the saved
// entry because its note may have been edited since it was exported.
function mergeMistakes(savedEntries, importedEntries) {
  const merged = savedEntries.slice();
  const changedIds = new Set();
  importedEntries.forEach((entry) => {
    const index = merged.findIndex(
      (savedEntry) => savedEntry?.questionId === entry.questionId
    );
    if (index === -1) {
      merged.push(entry);
    } else if (entry.createdAt > (merged[index].createdAt || 0)) {
      merged[index] = entry;
    } else {
      return;
    }
    changedIds.add(entry.questionId);
  });
  merged.sort((a, b) => (a?.createdAt || 0) - (b?.createdAt || 0));
  return { merged, changedCount: changedIds.size };
}

async function importMistakesLog(file) {
  showLogTransferStatus("");
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch (error) {
    console.error("Unable to read the imported mistakes log.", error);
    showLogTransferStatus("Couldn't import: that file isn't valid JSON.", true);
    return;
  }

  const imported = Array.isArray(data)
    ? data.map(readImportedMistake).filter(Boolean)
    : [];
  if (!imported.length) {
    showLogTransferStatus(
      "Couldn't import: no mistakes log entries in that file.",
      true
    );
    return;
  }

  const importedIds = new Set(imported.map((entry) => entry.questionId));
  const invalidCount = data.length - imported.length;
  let changedCount = 0;
  updateMistakesLog(
    (entries) => {
      const result = mergeMistakes(entries, imported);
      changedCount = result.changedCount;
      return result.merged;
    },
    () => {
      const keptCount = importedIds.size - changedCount;
      showLogTransferStatus(
        [
          `Imported ${changedCount} ${changedCount === 1 ? "entry" : "entries"}.`,
          keptCount && `${keptCount} already in your log.`,
          invalidCount && `${invalidCount} unreadable, skipped.`
        ]
          .filter(Boolean)
          .join(" ")
      );
    }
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

function openQuestionFromMistakesLog({ questionId, section, domain }) {
  if (isOpeningQuestion) {
    return;
  }

  isOpeningQuestion = true;
  mistakesLogStatusElement.textContent = `Finding question ${questionId}…`;
  chrome.runtime.sendMessage(
    { type: "openQuestionFromMistakeLog", questionId, section, domain },
    (response) => {
      isOpeningQuestion = false;
      const error = chrome.runtime.lastError;
      if (error || !response?.success) {
        console.error(
          "Unable to open the question from the SAT mistakes log.",
          error || questionId
        );
        mistakesLogStatusElement.textContent =
          "Couldn't find that question. Make sure this tab is on the Question Bank's search or results page, then try again.";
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
  progressViewElement.hidden = viewName !== "progress";
  desmosViewElement.hidden = viewName !== "desmos";
  panelTitleElement.textContent =
    {
      mistakes: "SAT mistakes log",
      progress: "Progress",
      desmos: "Desmos"
    }[viewName] || "Question timer";
  viewSwitchElement.style.setProperty(
    "--view-index",
    viewSwitchOptions.findIndex((option) => option.dataset.view === viewName)
  );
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

  if (areaName === "local" && changes[PracticeLog.goalStorageKey]) {
    dailyGoal =
      changes[PracticeLog.goalStorageKey].newValue || PracticeLog.defaultGoal;
    renderPractice();
  }
  if (areaName === "local" && changes[PracticeLog.storageKey]) {
    updatePracticeEntries(changes[PracticeLog.storageKey].newValue || []);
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
    renderStopwatch();
  });
});
mistakesLogSearchElement.addEventListener("input", () => {
  renderMistakesLog(currentMistakeEntries);
});
exportLogButton.addEventListener("click", exportMistakesLog);
importLogButton.addEventListener("click", () => importLogFileElement.click());
importLogFileElement.addEventListener("change", () => {
  const [file] = importLogFileElement.files;
  if (file) {
    importMistakesLog(file).finally(() => {
      // Lets the same file be chosen again.
      importLogFileElement.value = "";
    });
  }
});
saveErrorNoteButton.addEventListener("click", saveErrorNote);
errorReasonsElement?.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) {
    return;
  }
  const notes = errorNotesElement.value.trimEnd();
  errorNotesElement.value = `${notes}${notes ? " " : ""}${button.textContent}. `;
  errorNoteStatusElement.textContent = "";
  errorNotesElement.focus();
});
goalDecreaseButton.addEventListener("click", () => changeDailyGoal(-goalStep));
goalIncreaseButton.addEventListener("click", () => changeDailyGoal(goalStep));

loadStopwatch();
loadPractice();
window.setInterval(() => {
  renderStopwatch();
  // Start a fresh answer sheet if the panel stays open past midnight.
  if (renderedDay && renderedDay !== PracticeLog.getDayKey(Date.now())) {
    renderPractice();
  }
}, 250);

"use strict";

// Shared by the side panel and the Question Bank content script. The log holds
// one entry per question opening, so accuracy reflects the first checked answer.
const PracticeLog = (() => {
  // Digital SAT timing: 64 minutes for 54 questions, 70 minutes for 44.
  const paceBySection = {
    "Reading and Writing": Math.round((64 * 60000) / 54),
    Math: Math.round((70 * 60000) / 44)
  };

  function getDayKey(time) {
    const date = new Date(time);
    return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
  }

  // A later check in the same opening keeps the first outcome. Only the
  // "I was right" and "I was wrong" buttons replace it.
  function addAttempt(entries, attempt, replaceOutcome) {
    const index = entries.findIndex(
      (entry) => entry.attemptId === attempt.attemptId
    );
    if (index < 0) {
      return [...entries, attempt];
    }
    if (!replaceOutcome) {
      return entries;
    }
    return entries.map((entry, entryIndex) =>
      entryIndex === index ? { ...entry, outcome: attempt.outcome } : entry
    );
  }

  // How many of the most recent answers in a row were correct.
  function getCombo(entries) {
    let combo = 0;
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      if (entries[index].outcome !== "correct") {
        break;
      }
      combo += 1;
    }
    return combo;
  }

  // Keeps the first answer to each question, so repeating a question does not
  // raise any total.
  function getFirstAnswers(entries) {
    const seenQuestionIds = new Set();
    return entries.filter((entry) => {
      if (seenQuestionIds.has(entry.questionId)) {
        return false;
      }
      seenQuestionIds.add(entry.questionId);
      return true;
    });
  }

  // A question can count again on another day, so reviewing still earns a bubble.
  function getTodayEntries(entries, now = Date.now()) {
    const today = getDayKey(now);
    return getFirstAnswers(
      entries.filter((entry) => getDayKey(entry.answeredAt) === today)
    );
  }

  // A streak survives until the end of a day without practice.
  function getDayStreak(entries, now = Date.now()) {
    const days = new Set(entries.map((entry) => getDayKey(entry.answeredAt)));
    const day = new Date(now);
    day.setHours(12, 0, 0, 0);
    if (!days.has(getDayKey(day))) {
      day.setDate(day.getDate() - 1);
    }

    let streak = 0;
    while (days.has(getDayKey(day))) {
      streak += 1;
      day.setDate(day.getDate() - 1);
    }
    return streak;
  }

  function getStats(entries) {
    const correct = entries.filter((entry) => entry.outcome === "correct").length;
    const totalTime = entries.reduce((sum, entry) => sum + entry.elapsedMs, 0);
    return {
      answered: entries.length,
      correct,
      accuracy: entries.length
        ? Math.round((correct / entries.length) * 100)
        : null,
      averageMs: entries.length ? totalTime / entries.length : null
    };
  }

  function formatDuration(milliseconds) {
    const totalSeconds = Math.floor(Math.max(0, milliseconds) / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = String(totalSeconds % 60).padStart(2, "0");
    return hours
      ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
      : `${minutes}:${seconds}`;
  }

  function describePace(elapsedMs, section) {
    const pace = paceBySection[section];
    if (!pace) {
      return "";
    }
    const difference = Math.round((pace - elapsedMs) / 1000);
    if (difference === 0) {
      return "Right on SAT pace";
    }
    return `${formatDuration(Math.abs(difference) * 1000)} ${
      difference > 0 ? "under" : "over"
    } SAT pace`;
  }

  return {
    storageKey: "practiceLog",
    goalStorageKey: "dailyQuestionGoal",
    defaultGoal: 10,
    paceBySection,
    addAttempt,
    getCombo,
    getDayKey,
    getFirstAnswers,
    getTodayEntries,
    getDayStreak,
    getStats,
    formatDuration,
    describePace
  };
})();

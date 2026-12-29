(function () {
  "use strict";

  const statusesStorageKey = "questionStatuses";
  const statusLabels = {
    correct: "Correct",
    incorrect: "Incorrect",
    review: "Review"
  };
  const questionList = document.querySelector("#question-list");
  const emptyMessage = document.querySelector("#empty-message");

  function getVisibleStatus(value) {
    if (value === "review") {
      return "review";
    }
    if (value === "correct" || value === "incorrect") {
      return value;
    }
    if (value && typeof value === "object") {
      if (value.review === true) {
        return "review";
      }
      if (value.outcome === "correct" || value.outcome === "incorrect") {
        return value.outcome;
      }
    }
    return null;
  }

  function render(statuses) {
    statuses = statuses || {};
    questionList.replaceChildren();
    const questionIds = Object.keys(statuses)
      .filter((questionId) => getVisibleStatus(statuses[questionId]))
      .sort();
    emptyMessage.hidden = questionIds.length > 0;

    questionIds.forEach((questionId) => {
      const status = getVisibleStatus(statuses[questionId]);
      const item = document.createElement("li");
      item.className = `status-${status}`;
      item.textContent = `${questionId} - ${statusLabels[status]}`;
      questionList.appendChild(item);
    });
  }

  function loadStatuses() {
    chrome.storage.local.get({ [statusesStorageKey]: {} }, (result) => {
      if (chrome.runtime.lastError) {
        emptyMessage.textContent = "Unable to load question statuses.";
        emptyMessage.hidden = false;
        return;
      }

      render(result[statusesStorageKey]);
    });
  }

  loadStatuses();
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local" && changes[statusesStorageKey]) {
      render(changes[statusesStorageKey].newValue || {});
    }
  });
})();

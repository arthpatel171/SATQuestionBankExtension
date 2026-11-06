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

  function render(statuses) {
    questionList.replaceChildren();
    const questionIds = Object.keys(statuses).sort();
    emptyMessage.hidden = questionIds.length > 0;

    questionIds.forEach((questionId) => {
      const status = statuses[questionId];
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

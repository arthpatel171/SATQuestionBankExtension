(function () {
  "use strict";

  const statusesStorageKey = "questionStatuses";
  const statusLabels = {
    correct: "Correct",
    incorrect: "Incorrect",
    review: "Review"
  };
  const questionList = document.querySelector("#question-list");
  const filterButtons = Array.from(
    document.querySelectorAll("#status-filters button")
  );
  const emptyMessage = document.querySelector("#empty-message");

  let activeFilter = null;
  let currentStatuses = {};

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
    currentStatuses = statuses || {};
    const questions = Object.keys(currentStatuses)
      .map((id) => ({ id, status: getVisibleStatus(currentStatuses[id]) }))
      .filter((question) => question.status)
      .sort((first, second) => first.id.localeCompare(second.id));
    const visible = questions.filter(
      (question) => !activeFilter || question.status === activeFilter
    );

    filterButtons.forEach((button) => {
      const { status } = button.dataset;
      button.setAttribute("aria-pressed", String(status === activeFilter));
      button.querySelector("strong").textContent = questions.filter(
        (question) => question.status === status
      ).length;
    });
    emptyMessage.textContent = questions.length
      ? "No questions with this status."
      : "No questions marked yet.";
    emptyMessage.hidden = visible.length > 0;

    questionList.replaceChildren(
      ...visible.map(({ id, status }) => {
        const item = document.createElement("li");
        item.dataset.status = status;
        const label = document.createElement("span");
        label.textContent = statusLabels[status];
        item.append(id, label);
        return item;
      })
    );
  }

  filterButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const { status } = button.dataset;
      activeFilter = activeFilter === status ? null : status;
      render(currentStatuses);
    });
  });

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

(function () {
  "use strict";

  const controls = [
    { label: "Correct", className: "question-bank-control-correct" },
    { label: "Incorrect", className: "question-bank-control-incorrect" },
    { label: "Review", className: "question-bank-control-review" }
  ];
  const markerAttribute = "data-question-bank-controls";
  const questionIdColorClasses = [
    "question-id-correct",
    "question-id-incorrect",
    "question-id-review"
  ];
  const questionNavigationColorClasses = [
    "question-navigation-id-correct",
    "question-navigation-id-incorrect",
    "question-navigation-id-review"
  ];
  const statusesStorageKey = "questionStatuses";

  function getQuestionIdElement() {
    return document.querySelector("h4#modalTitle");
  }

  function getQuestionId() {
    const questionId = getQuestionIdElement();
    const match = questionId?.textContent.match(/Question ID:\s*(\S+)/i);
    return match ? match[1] : null;
  }

  function updateQuestionIdColor(colorClass, questionId = getQuestionIdElement()) {
    if (!questionId) {
      return;
    }

    questionId.classList.remove(...questionIdColorClasses);
    if (colorClass) {
      questionId.classList.add(colorClass);
    }
  }

  function updateQuestionNavigationColors(statuses) {
    document
      .querySelectorAll("button.view-question-button[id]")
      .forEach((button) => {
        button.classList.remove(...questionNavigationColorClasses);
        const status = statuses[button.id];
        if (status) {
          button.classList.add(`question-navigation-id-${status}`);
        }
      });
  }

  function loadQuestionNavigationColors() {
    chrome.storage.local.get({ [statusesStorageKey]: {} }, (result) => {
      if (chrome.runtime.lastError) {
        console.error(
          "Unable to load question navigation statuses.",
          chrome.runtime.lastError
        );
        return;
      }

      const statuses = result[statusesStorageKey];
      updateQuestionNavigationColors(statuses);
      updateCurrentQuestionIdColor(statuses);
    });
  }

  function updateCurrentQuestionIdColor(statuses) {
    const questionId = getQuestionId();
    const status = questionId ? statuses[questionId] : null;
    updateQuestionIdColor(status ? `question-id-${status}` : "");
  }

  function saveQuestionStatus(questionId, status) {
    chrome.storage.local.get({ [statusesStorageKey]: {} }, (result) => {
      if (chrome.runtime.lastError) {
        console.error("Unable to read question statuses.", chrome.runtime.lastError);
        return;
      }

      const statuses = result[statusesStorageKey];
      if (status) {
        statuses[questionId] = status;
      } else {
        delete statuses[questionId];
      }

      chrome.storage.local.set({ [statusesStorageKey]: statuses }, () => {
        if (chrome.runtime.lastError) {
          console.error("Unable to save question status.", chrome.runtime.lastError);
        }
      });
    });
  }

  function addControls() {
    const nextButtons = document.querySelectorAll(
      "div.cb-align-right > button.cb-btn.cb-btn-black"
    );

    nextButtons.forEach((nextButton) => {
      if (nextButton.textContent.trim() !== "Next") {
        return;
      }

      const container = nextButton.parentElement;
      if (!container || container.hasAttribute(markerAttribute)) {
        return;
      }

      const fragment = document.createDocumentFragment();
      controls.forEach(({ label, className }) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = `cb-btn cb-btn-black question-bank-control ${className}`;
        button.textContent = label;
        button.addEventListener("click", () => {
          const questionId = getQuestionId();
          if (!questionId) {
            return;
          }

          const wasSelected = button.classList.contains(
            "question-bank-control-selected"
          );
          container
            .querySelectorAll(".question-bank-control-selected")
            .forEach((selectedButton) => {
              selectedButton.classList.remove("question-bank-control-selected");
            });
          if (!wasSelected) {
            button.classList.add("question-bank-control-selected");
            const status = className.replace("question-bank-control-", "");
            updateQuestionIdColor(`question-id-${status}`);
            saveQuestionStatus(questionId, status);
          } else {
            updateQuestionIdColor("");
            saveQuestionStatus(questionId, "");
          }
        });
        fragment.appendChild(button);
      });

      container.insertBefore(fragment, nextButton);
      container.setAttribute(markerAttribute, "true");
    });
  }

  addControls();
  loadQuestionNavigationColors();

  const observer = new MutationObserver(() => {
    addControls();
    loadQuestionNavigationColors();
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local" && changes[statusesStorageKey]) {
      const statuses = changes[statusesStorageKey].newValue || {};
      updateQuestionNavigationColors(statuses);
      updateCurrentQuestionIdColor(statuses);
    }
  });
})();

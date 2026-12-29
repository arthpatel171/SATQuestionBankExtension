(function () {
  "use strict";

  const controls = [
    { label: "Review", className: "question-bank-control-review" }
  ];
  const markerAttribute = "data-question-bank-controls";
  const answerChoicesSelector = ".answer-content .answer-choices ul";
  const answerChoicesMarker = "data-question-choice-controls";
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
  const stopwatchStorageKey = "questionStopwatch";
  let questionStatusWriteQueue = Promise.resolve();
  let activeStopwatchQuestionId = null;
  let extensionContextInvalidated = false;
  let pageObserver = null;
  let excludeActiveQuestionsCheckTimer = null;

  function handleExtensionApiError(error, operation) {
    const message = String(error?.message || error || "");
    if (/extension context invalidated/i.test(message)) {
      extensionContextInvalidated = true;
      pageObserver?.disconnect();
      document.removeEventListener("click", openStopwatchOnQuestionNavigation, true);
      return true;
    }

    console.error(operation, error);
    return false;
  }

  function sendStopwatchMessage(message) {
    if (extensionContextInvalidated) {
      return;
    }

    try {
      chrome.runtime.sendMessage(message, (response) => {
        const error = chrome.runtime.lastError;
        if (error) {
          handleExtensionApiError(
            error,
            "Unable to communicate with the question stopwatch."
          );
        } else if (response?.success === false) {
          console.error(
            "The question stopwatch could not process the request.",
            message.type
          );
        }
      });
    } catch (error) {
      handleExtensionApiError(
        error,
        "Unable to communicate with the question stopwatch."
      );
    }
  }

  function getQuestionStatusRecord(value) {
    if (value === "review") {
      return { outcome: null, review: true };
    }
    if (value === "correct" || value === "incorrect") {
      return { outcome: value, review: false };
    }
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return {
        outcome:
          value.outcome === "correct" || value.outcome === "incorrect"
            ? value.outcome
            : null,
        review: value.review === true
      };
    }
    return { outcome: null, review: false };
  }

  function getVisibleQuestionStatus(value) {
    const status = getQuestionStatusRecord(value);
    return status.review ? "review" : status.outcome;
  }

  function getQuestionIdElement() {
    return document.querySelector("h4#modalTitle");
  }

  function getQuestionId() {
    const questionId = getQuestionIdElement();
    const match = questionId?.textContent.match(/Question ID:\s*(\S+)/i);
    return match ? match[1] : null;
  }

  function getQuestionMetadata() {
    const questionContainer =
      getQuestionIdElement()?.closest(".cb-dialog-content") || document;
    const banner =
      questionContainer.querySelector(".question-banner") ||
      document.querySelector(".question-banner");
    const table = banner?.querySelector("table");
    const headings = Array.from(table?.querySelectorAll("thead th") || []);
    const row = table?.querySelector("tbody tr");
    if (!row) {
      return { section: null, domain: null };
    }

    function getColumnValue(label) {
      const index = headings.findIndex(
        (heading) => heading.textContent.trim().toLowerCase() === label
      );
      return index >= 0 ? row.children[index]?.textContent.trim() || null : null;
    }

    return {
      section: getColumnValue("section"),
      domain: getColumnValue("domain")
    };
  }

  function startStopwatchForCurrentQuestion() {
    const questionId = getQuestionId();
    if (!questionId) {
      activeStopwatchQuestionId = null;
      return;
    }

    if (questionId === activeStopwatchQuestionId) {
      return;
    }

    activeStopwatchQuestionId = questionId;
    sendStopwatchMessage({
      type: "startQuestionStopwatch",
      questionId,
      startedAt: Date.now()
    });
  }

  function stopStopwatchForCurrentQuestion() {
    const questionId = getQuestionId();
    if (!questionId) {
      return;
    }

    sendStopwatchMessage({
      type: "stopQuestionStopwatch",
      questionId,
      stoppedAt: Date.now()
    });
  }

  function recordStopwatchAnswerOutcome(
    questionId,
    isCorrect,
    answer,
    metadata
  ) {
    sendStopwatchMessage({
      type: "recordQuestionAnswerOutcome",
      questionId,
      isCorrect,
      answer,
      section: metadata.section,
      domain: metadata.domain
    });
  }

  function openStopwatchOnQuestionNavigation(event) {
    if (!(event.target instanceof Element)) {
      return;
    }

    const button = event.target.closest("button");
    if (!button) {
      return;
    }

    const isQuestionId = button.matches("button.view-question-button[id]");
    const isQuestionNavigation =
      button.closest(".footer") &&
      (button.textContent.trim() === "Back" ||
        button.textContent.trim() === "Next");
    if (isQuestionId || isQuestionNavigation) {
      sendStopwatchMessage({ type: "openQuestionStopwatch" });
    }
  }

  try {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      try {
        if (!message || message.type !== "openQuestionFromMistakeLog") {
          return;
        }

        if (
          sender.id !== chrome.runtime.id ||
          typeof message.questionId !== "string"
        ) {
          sendResponse({ success: false });
          return;
        }

        const questionButton = Array.from(
          document.querySelectorAll("button.view-question-button[id]")
        ).find((button) => button.id === message.questionId);
        if (!questionButton) {
          sendResponse({ success: false });
          return;
        }

        questionButton.click();
        sendResponse({ success: true });
      } catch (error) {
        handleExtensionApiError(error, "Unable to handle the question log request.");
        try {
          sendResponse({ success: false });
        } catch {
          // The extension context can invalidate before a response is sent.
        }
      }
    });
  } catch (error) {
    handleExtensionApiError(error, "Unable to register the question log listener.");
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
        const status = getVisibleQuestionStatus(statuses[button.id]);
        if (status) {
          button.classList.add(`question-navigation-id-${status}`);
        }
      });
  }

  function loadQuestionNavigationColors() {
    if (extensionContextInvalidated) {
      return;
    }

    try {
      chrome.storage.local.get({ [statusesStorageKey]: {} }, (result) => {
        if (extensionContextInvalidated) {
          return;
        }
        if (chrome.runtime.lastError) {
          handleExtensionApiError(
            chrome.runtime.lastError,
            "Unable to load question navigation statuses."
          );
          return;
        }

        const statuses = result[statusesStorageKey];
        updateQuestionNavigationColors(statuses);
        updateCurrentQuestionIdColor(statuses);
      });
    } catch (error) {
      handleExtensionApiError(
        error,
        "Unable to load question navigation statuses."
      );
    }
  }

  function updateCurrentQuestionIdColor(statuses) {
    const questionId = getQuestionId();
    const statusRecord = getQuestionStatusRecord(
      questionId ? statuses[questionId] : null
    );
    const status = statusRecord.review ? "review" : statusRecord.outcome;
    updateQuestionIdColor(status ? `question-id-${status}` : "");
    document
      .querySelectorAll(".question-bank-control-review")
      .forEach((button) => {
        button.classList.toggle(
          "question-bank-control-selected",
          statusRecord.review
        );
      });
  }

  function updateQuestionStatus(questionId, updateRecord) {
    if (extensionContextInvalidated) {
      return;
    }

    questionStatusWriteQueue = questionStatusWriteQueue.then(
      () =>
        new Promise((resolve) => {
          if (extensionContextInvalidated) {
            resolve();
            return;
          }

          try {
            chrome.storage.local.get({ [statusesStorageKey]: {} }, (result) => {
              if (extensionContextInvalidated) {
                resolve();
                return;
              }
              if (chrome.runtime.lastError) {
                handleExtensionApiError(
                  chrome.runtime.lastError,
                  "Unable to read question statuses."
                );
                resolve();
                return;
              }

              const storedStatuses = result[statusesStorageKey];
              const statuses =
                storedStatuses &&
                typeof storedStatuses === "object" &&
                !Array.isArray(storedStatuses)
                  ? storedStatuses
                  : {};
              const record = getQuestionStatusRecord(statuses[questionId]);
              updateRecord(record);

              if (record.review || record.outcome) {
                statuses[questionId] = record;
              } else {
                delete statuses[questionId];
              }

              try {
                chrome.storage.local.set(
                  { [statusesStorageKey]: statuses },
                  () => {
                    if (extensionContextInvalidated) {
                      resolve();
                      return;
                    }
                    if (chrome.runtime.lastError) {
                      handleExtensionApiError(
                        chrome.runtime.lastError,
                        "Unable to save question status."
                      );
                      resolve();
                      return;
                    }

                    updateQuestionNavigationColors(statuses);
                    updateCurrentQuestionIdColor(statuses);
                    resolve();
                  }
                );
              } catch (error) {
                handleExtensionApiError(error, "Unable to save question status.");
                resolve();
              }
            });
          } catch (error) {
            handleExtensionApiError(error, "Unable to read question statuses.");
            resolve();
          }
        })
    ).catch((error) => {
      handleExtensionApiError(error, "Unable to update question status.");
    });
  }

  function saveQuestionOutcome(questionId, outcome) {
    updateQuestionStatus(questionId, (record) => {
      record.outcome = outcome;
    });
  }

  function toggleQuestionReview(questionId) {
    updateQuestionStatus(questionId, (record) => {
      record.review = !record.review;
    });
  }

  function getAnswerOptions(list) {
    return Array.from(list.querySelectorAll(":scope > li > .question-choice-option"));
  }

  function getAnswerChoiceText(option) {
    return Array.from(option.childNodes)
      .filter(
        (node) =>
          node.nodeType !== Node.ELEMENT_NODE ||
          !node.classList.contains("question-choice-letter")
      )
      .map((node) => node.textContent)
      .join("")
      .trim();
  }

  function updateAnswerOptionTabStops(list) {
    const options = getAnswerOptions(list);
    const selectedOption = options.find(
      (option) => option.getAttribute("aria-checked") === "true"
    );
    const tabbableOption =
      selectedOption ||
      options.find((option) => option.getAttribute("aria-disabled") !== "true");

    options.forEach((option) => {
      option.tabIndex = option === tabbableOption ? 0 : -1;
    });
  }

  function getAnswerCheckButton(list) {
    const button = list.nextElementSibling;
    return button?.classList.contains("question-choice-check-answer")
      ? button
      : null;
  }

  function getCorrectAnswerLetter(container) {
    const answerPattern = /\bCorrect\s+Answer\s*:\s*([A-Z])\b/i;
    const containerText = container.innerText || container.textContent;
    const containerMatch = containerText.match(answerPattern);
    if (containerMatch) {
      return containerMatch[1].toUpperCase();
    }

    if (container !== document.body) {
      const pageText = document.body.innerText || document.body.textContent;
      const pageMatch = pageText.match(answerPattern);
      if (pageMatch) {
        return pageMatch[1].toUpperCase();
      }
    }
    return null;
  }

  function getRationaleCheckbox(container) {
    const checkboxes = Array.from(
      container.querySelectorAll(
        ".hide-rationale-checkbox input[type='checkbox']"
      )
    ).filter((checkbox) => !checkbox.disabled);

    return (
      checkboxes.find((checkbox) => checkbox.getClientRects().length > 0) ||
      checkboxes[0] ||
      null
    );
  }

  function waitForCorrectAnswer(container) {
    return new Promise((resolve) => {
      const currentAnswer = getCorrectAnswerLetter(container);
      if (currentAnswer) {
        resolve(currentAnswer);
        return;
      }

      let timeoutId;
      const observer = new MutationObserver(() => {
        const answer = getCorrectAnswerLetter(container);
        if (answer) {
          observer.disconnect();
          clearTimeout(timeoutId);
          resolve(answer);
        }
      });

      observer.observe(document.body, {
        childList: true,
        characterData: true,
        subtree: true
      });

      timeoutId = setTimeout(() => {
        observer.disconnect();
        resolve(null);
      }, 5000);
    });
  }

  function clearAnswerCheckResult(list) {
    getAnswerOptions(list).forEach((option) => {
      option.parentElement.classList.remove(
        "question-choice-answer-correct",
        "question-choice-answer-incorrect"
      );
    });

    const button = getAnswerCheckButton(list);
    if (button && button.dataset.checking !== "true") {
      button.textContent = "Check answer";
    }
  }

  async function checkSelectedAnswer(list, button) {
    const selectedOption = getAnswerOptions(list).find(
      (option) => option.getAttribute("aria-checked") === "true"
    );
    if (!selectedOption) {
      return;
    }

    const dialog =
      list.closest(".cb-modal-container") ||
      list.closest(".cb-dialog-container") ||
      document.body;
    const rationaleCheckbox = getRationaleCheckbox(dialog);
    if (!rationaleCheckbox) {
      console.error(
        'Could not find the "Show correct answer and explanation" control.'
      );
      return;
    }

    clearAnswerCheckResult(list);
    const questionId = getQuestionId();
    const listSignature = list.getAttribute(answerChoicesMarker);
    const rationaleAnswerPromise = waitForCorrectAnswer(dialog);
    button.dataset.checking = "true";
    button.disabled = true;
    button.textContent = "Checking...";
    if (!rationaleCheckbox.checked) {
      rationaleCheckbox.click();
    }

    const correctLetter = await rationaleAnswerPromise;
    if (correctLetter && rationaleCheckbox.checked) {
      rationaleCheckbox.click();
    }
    delete button.dataset.checking;

    const currentSelection = getAnswerOptions(list).find(
      (option) => option.getAttribute("aria-checked") === "true"
    );
    if (
      !list.isConnected ||
      !selectedOption.isConnected ||
      list.getAttribute(answerChoicesMarker) !== listSignature ||
      getQuestionId() !== questionId ||
      currentSelection !== selectedOption
    ) {
      button.textContent = "Check answer";
      if (list.isConnected) {
        updateAnswerCheckButton(list);
      }
      return;
    }

    if (!correctLetter) {
      console.error(
        'Could not read a "Correct Answer: [letter]" label from the explanation.'
      );
      updateAnswerCheckButton(list);
      return;
    }

    const correctOption = getAnswerOptions(list).find(
      (option) =>
        option.querySelector(".question-choice-letter")?.textContent ===
        correctLetter
    );
    if (!correctOption) {
      console.error(
        `The explanation gives ${correctLetter}, but that choice was not found.`
      );
      updateAnswerCheckButton(list);
      return;
    }

    const isCorrect = selectedOption === correctOption;
    const selectedLetter = selectedOption
      .querySelector(".question-choice-letter")
      ?.textContent.trim();
    const selectedAnswer = selectedLetter
      ? `${selectedLetter}. ${getAnswerChoiceText(selectedOption)}`
      : getAnswerChoiceText(selectedOption);
    const questionMetadata = getQuestionMetadata();
    correctOption.parentElement.classList.add("question-choice-answer-correct");
    if (!isCorrect) {
      selectedOption.parentElement.classList.add(
        "question-choice-answer-incorrect"
      );
    }
    if (questionId) {
      saveQuestionOutcome(questionId, isCorrect ? "correct" : "incorrect");
      recordStopwatchAnswerOutcome(
        questionId,
        isCorrect,
        selectedAnswer,
        questionMetadata
      );
    } else {
      console.error("Could not save the checked answer without a question ID.");
    }
    updateAnswerCheckButton(list);
  }

  function ensureAnswerCheckButton(list) {
    let button = getAnswerCheckButton(list);
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.className = "question-choice-check-answer";
      button.textContent = "Check answer";
      list.insertAdjacentElement("afterend", button);
    }

    if (!button.hasAttribute("data-question-check-handler")) {
      button.addEventListener("click", () => {
        stopStopwatchForCurrentQuestion();
        checkSelectedAnswer(list, button);
      });
      button.setAttribute("data-question-check-handler", "true");
    }

    const feedback = button.nextElementSibling;
    if (feedback?.classList.contains("question-choice-feedback")) {
      feedback.remove();
    }

    return button;
  }

  function updateAnswerCheckButton(list) {
    const button = ensureAnswerCheckButton(list);
    const hasSelection = getAnswerOptions(list).some(
      (option) => option.getAttribute("aria-checked") === "true"
    );
    button.hidden = !hasSelection;
    button.disabled = !hasSelection || button.dataset.checking === "true";
    if (
      button.dataset.checking !== "true" &&
      button.textContent !== "Check answer"
    ) {
      button.textContent = "Check answer";
    }
  }

  function selectAnswerOption(option, list) {
    if (option.getAttribute("aria-disabled") === "true") {
      return;
    }

    clearAnswerCheckResult(list);
    getAnswerOptions(list).forEach((answerOption) => {
      const selected = answerOption === option;
      answerOption.setAttribute("aria-checked", String(selected));
      answerOption.parentElement.classList.toggle(
        "question-choice-selected",
        selected
      );
    });
    updateAnswerOptionTabStops(list);
    updateAnswerCheckButton(list);
  }

  function addAnswerChoiceControls() {
    document.querySelectorAll(answerChoicesSelector).forEach((list) => {
      const signature = [
        getQuestionId() || "",
        ...Array.from(list.children)
          .filter((row) => row.tagName === "LI")
          .map((row) => {
            const option = Array.from(row.children).find(
              (child) => child.tagName === "DIV"
            );
            return option ? getAnswerChoiceText(option) : "";
          })
      ].join("\n");

      if (list.getAttribute(answerChoicesMarker) === signature) {
        updateAnswerCheckButton(list);
        return;
      }

      const isExistingList = list.hasAttribute(answerChoicesMarker);
      if (isExistingList) {
        list.querySelectorAll(":scope > li").forEach((row) => {
          row.classList.remove(
            "question-choice-selected",
            "question-choice-eliminated"
          );
          const option = row.querySelector(":scope > .question-choice-option");
          if (option) {
            option.setAttribute("aria-checked", "false");
            option.removeAttribute("aria-disabled");
          }
          const eliminateButton = row.querySelector(
            ":scope > .question-choice-eliminate"
          );
          const letter = row.querySelector(
            ":scope > .question-choice-option > .question-choice-letter"
          );
          if (eliminateButton && letter) {
            eliminateButton.querySelector(
              ".question-choice-eliminate-label"
            ).textContent = letter.textContent;
            eliminateButton.setAttribute("aria-pressed", "false");
            eliminateButton.setAttribute(
              "aria-label",
              `Eliminate choice ${letter.textContent}`
            );
          }
        });
        const checkButton = getAnswerCheckButton(list);
        if (checkButton) {
          checkButton.hidden = true;
        }
        clearAnswerCheckResult(list);
      }

      list.classList.add("question-choice-list");
      list.setAttribute("role", "group");
      list.setAttribute("aria-label", "Answer choices");

      Array.from(list.children)
        .filter((row) => row.tagName === "LI")
        .forEach((row, index) => {
          const option = Array.from(row.children).find(
            (child) => child.tagName === "DIV"
          );
          if (!option) {
            return;
          }

          option.classList.add("question-choice-option");
          option.setAttribute("role", "radio");
          option.setAttribute("aria-checked", "false");
          option.setAttribute("aria-label", getAnswerChoiceText(option));
          option.tabIndex = -1;

          let letter = option.querySelector(":scope > .question-choice-letter");
          if (!letter) {
            letter = document.createElement("span");
            letter.className = "question-choice-letter";
            letter.setAttribute("aria-hidden", "true");
            option.insertBefore(letter, option.firstChild);
          }
          letter.textContent = String.fromCharCode("A".charCodeAt(0) + index);

          if (!option.hasAttribute("data-question-choice-option")) {
            option.addEventListener("click", () => {
              selectAnswerOption(option, list);
            });
            option.addEventListener("keydown", (event) => {
              if (event.key === " " || event.key === "Enter") {
                event.preventDefault();
                selectAnswerOption(option, list);
                return;
              }

              if (
                event.key !== "ArrowDown" &&
                event.key !== "ArrowRight" &&
                event.key !== "ArrowUp" &&
                event.key !== "ArrowLeft"
              ) {
                return;
              }

              event.preventDefault();
              const availableOptions = getAnswerOptions(list).filter(
                (answerOption) =>
                  answerOption.getAttribute("aria-disabled") !== "true"
              );
              if (availableOptions.length === 0) {
                return;
              }

              const currentIndex = availableOptions.indexOf(option);
              const direction =
                event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1;
              const nextIndex =
                (currentIndex + direction + availableOptions.length) %
                availableOptions.length;
              const nextOption = availableOptions[nextIndex];
              if (nextOption) {
                nextOption.focus();
                selectAnswerOption(nextOption, list);
              }
            });
            option.setAttribute("data-question-choice-option", "true");
          }

          let eliminateButton = row.querySelector(
            ":scope > .question-choice-eliminate"
          );
          if (!eliminateButton) {
            eliminateButton = document.createElement("button");
            eliminateButton.type = "button";
            eliminateButton.className = "question-choice-eliminate";
            const eliminateLabel = document.createElement("span");
            eliminateLabel.className = "question-choice-eliminate-label";
            eliminateLabel.setAttribute("aria-hidden", "true");
            eliminateButton.appendChild(eliminateLabel);
            eliminateButton.addEventListener("click", () => {
              clearAnswerCheckResult(list);
              const eliminated =
                eliminateButton.getAttribute("aria-pressed") !== "true";
              eliminateButton.setAttribute("aria-pressed", String(eliminated));
              eliminateButton.querySelector(
                ".question-choice-eliminate-label"
              ).textContent = eliminated ? "Undo" : letter.textContent;
              eliminateButton.setAttribute(
                "aria-label",
                eliminated
                  ? `Restore choice ${letter.textContent}`
                  : `Eliminate choice ${letter.textContent}`
              );
              row.classList.toggle("question-choice-eliminated", eliminated);
              option.setAttribute("aria-disabled", String(eliminated));

              if (
                eliminated &&
                option.getAttribute("aria-checked") === "true"
              ) {
                option.setAttribute("aria-checked", "false");
                row.classList.remove("question-choice-selected");
              }
              updateAnswerOptionTabStops(list);
              updateAnswerCheckButton(list);
            });
            row.appendChild(eliminateButton);
          }
          eliminateButton.querySelector(
            ".question-choice-eliminate-label"
          ).textContent = letter.textContent;
          eliminateButton.setAttribute("aria-pressed", "false");
          eliminateButton.setAttribute(
            "aria-label",
            `Eliminate choice ${letter.textContent}`
          );
          row.classList.add("question-choice-row");
        });

      const checkButton = ensureAnswerCheckButton(list);
      checkButton.hidden = true;
      checkButton.disabled = true;

      list.setAttribute(answerChoicesMarker, signature);
      updateAnswerOptionTabStops(list);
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
          button.classList.toggle("question-bank-control-selected", !wasSelected);
          toggleQuestionReview(questionId);
        });
        fragment.appendChild(button);
      });

      container.insertBefore(fragment, nextButton);
      container.setAttribute(markerAttribute, "true");
    });
  }

  function enableExcludeActiveQuestions() {
    const checkbox = document.querySelector(
      '.bluebook-questions-filter input[aria-label="Exclude Active Questions Toggle"]'
    );
    if (
      !(checkbox instanceof HTMLInputElement) ||
      checkbox.checked ||
      checkbox.disabled
    ) {
      return;
    }

    checkbox.click();
  }

  function scheduleExcludeActiveQuestionsCheck() {
    if (excludeActiveQuestionsCheckTimer !== null) {
      return;
    }

    excludeActiveQuestionsCheckTimer = window.setTimeout(() => {
      excludeActiveQuestionsCheckTimer = null;
      enableExcludeActiveQuestions();
    }, 500);
  }

  addControls();
  addAnswerChoiceControls();
  scheduleExcludeActiveQuestionsCheck();
  loadQuestionNavigationColors();
  startStopwatchForCurrentQuestion();

  if (!extensionContextInvalidated) {
    document.addEventListener("click", openStopwatchOnQuestionNavigation, true);

    pageObserver = new MutationObserver(() => {
      if (extensionContextInvalidated) {
        return;
      }
      addControls();
      addAnswerChoiceControls();
      scheduleExcludeActiveQuestionsCheck();
      loadQuestionNavigationColors();
      startStopwatchForCurrentQuestion();
    });
    pageObserver.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  if (!extensionContextInvalidated) {
    try {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === "local" && changes[statusesStorageKey]) {
          const statuses = changes[statusesStorageKey].newValue || {};
          updateQuestionNavigationColors(statuses);
          updateCurrentQuestionIdColor(statuses);
        }
      });
    } catch (error) {
      handleExtensionApiError(error, "Unable to register the question status listener.");
    }
  }
})();

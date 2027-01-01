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
  const mistakesLogStorageKey = "satMistakeLog";
  const answeredBySearchStorageKey = "answeredQuestionsBySearch";
  const stopwatchStorageKey = "questionStopwatch";
  // Characters available for a positive SAT answer; a minus sign is extra.
  const maxAnswerEntryLength = 5;
  let questionStatusWriteQueue = Promise.resolve();
  let cachedQuestionStatuses = null;
  let cachedAnsweredBySearch = null;
  let questionStatusesLoading = false;
  let activeStopwatchQuestionId = null;
  let activeStopwatchMetadata = { section: null, domain: null };
  let activeStopwatchStartedAt = null;
  let activeStopwatchStoppedAt = null;
  let extensionContextInvalidated = false;
  let pageObserver = null;
  let preparedResultsTable = null;
  let settledResultsTable = null;
  let isOpeningLoggedQuestion = false;
  let questionPopupOpen = false;
  let sidePanelCloseTimer = null;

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

  function addQuestionResetButton() {
    const questionIdElement = getQuestionIdElement();
    const header = questionIdElement?.closest(".cb-dialog-header");
    if (!questionIdElement || !header || header.querySelector(".question-bank-reset")) {
      return;
    }

    const button = document.createElement("button");
    button.type = "button";
    button.className = "question-bank-reset";
    button.setAttribute("aria-label", "Reset all saved data for this question");
    button.title = "Clear saved status, mistake note, and timer for this question";
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 8.5A9 9 0 1 1 3 12"></path><path d="M3.5 3.5v5h5"></path></svg>';
    button.addEventListener("click", () => {
      const questionId = getQuestionId();
      if (!questionId) {
        return;
      }

      if (
        !window.confirm(
          `Clear all saved data for question ${questionId}? This removes its outcome, review flag, and mistake log entry, and its place in the answered count and your progress.`
        )
      ) {
        return;
      }

      button.disabled = true;
      button.title = "Resetting question data…";
      resetStoredQuestionData(questionId).then((wasReset) => {
        button.disabled = false;
        if (!wasReset) {
          button.title = "Could not reset this question's saved data.";
          return;
        }

        clearCurrentQuestionAnswerUi();
        activeStopwatchQuestionId = questionId;
        activeStopwatchMetadata = getQuestionMetadata();
        activeStopwatchStartedAt = Date.now();
        activeStopwatchStoppedAt = null;
        sendStopwatchMessage({
          type: "startQuestionStopwatch",
          questionId,
          startedAt: activeStopwatchStartedAt,
          section: activeStopwatchMetadata.section,
          domain: activeStopwatchMetadata.domain
        });
        button.title = "Question data reset.";
      });
    });

    questionIdElement.appendChild(button);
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
      activeStopwatchMetadata = { section: null, domain: null };
      return;
    }

    const metadata = getQuestionMetadata();
    if (questionId === activeStopwatchQuestionId) {
      if (
        (metadata.section || metadata.domain) &&
        (metadata.section !== activeStopwatchMetadata.section ||
          metadata.domain !== activeStopwatchMetadata.domain)
      ) {
        activeStopwatchMetadata = metadata;
        sendStopwatchMessage({
          type: "updateQuestionMetadata",
          questionId,
          section: metadata.section,
          domain: metadata.domain
        });
      }
      return;
    }

    activeStopwatchQuestionId = questionId;
    activeStopwatchMetadata = metadata;
    activeStopwatchStartedAt = Date.now();
    activeStopwatchStoppedAt = null;
    sendStopwatchMessage({
      type: "startQuestionStopwatch",
      questionId,
      startedAt: activeStopwatchStartedAt,
      section: metadata.section,
      domain: metadata.domain
    });
  }

  function stopStopwatchForCurrentQuestion() {
    const questionId = getQuestionId();
    if (!questionId) {
      return;
    }

    activeStopwatchStoppedAt ??= Date.now();
    sendStopwatchMessage({
      type: "stopQuestionStopwatch",
      questionId,
      stoppedAt: activeStopwatchStoppedAt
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

  // Adds the answer to the practice log and resolves with the entry for this
  // question opening and the current run of correct answers.
  function recordPractice(questionId, outcome, metadata, replaceOutcome) {
    if (extensionContextInvalidated) {
      return Promise.resolve(null);
    }

    const answeredAt = Date.now();
    const startedAt = activeStopwatchStartedAt ?? answeredAt;
    const attempt = {
      attemptId: `${questionId}:${startedAt}`,
      questionId,
      outcome,
      section: metadata.section,
      domain: metadata.domain,
      answeredAt,
      elapsedMs: Math.max(0, (activeStopwatchStoppedAt ?? answeredAt) - startedAt)
    };
    const recorded = questionStatusWriteQueue.then(async () => {
      const result = await chrome.storage.local.get({
        [PracticeLog.storageKey]: []
      });
      const entries = PracticeLog.addAttempt(
        result[PracticeLog.storageKey],
        attempt,
        replaceOutcome
      );
      await chrome.storage.local.set({ [PracticeLog.storageKey]: entries });
      return {
        entry: entries.find((entry) => entry.attemptId === attempt.attemptId),
        combo: PracticeLog.getCombo(PracticeLog.getTodayEntries(entries))
      };
    });
    questionStatusWriteQueue = recorded.catch(() => {});
    return recorded.catch((error) => {
      handleExtensionApiError(error, "Unable to save practice progress.");
      return null;
    });
  }

  function clearAnswerResult(container) {
    container.querySelector(":scope > .question-result")?.remove();
  }

  // The wording must not contain "Correct Answer:", which the answer checker
  // searches the page for.
  async function showAnswerResult(container, isCorrect, answer, practice) {
    clearAnswerResult(container);
    const result = document.createElement("div");
    result.className = "question-result";
    result.dataset.outcome = isCorrect ? "correct" : "incorrect";
    result.setAttribute("role", "alert");

    const text = document.createElement("div");
    text.className = "question-result-text";
    const title = document.createElement("strong");
    title.textContent = isCorrect ? "Correct!" : "Not this one.";
    if (!isCorrect && answer) {
      title.textContent += ` The answer is ${answer}.`;
    }
    const detail = document.createElement("span");
    detail.textContent = isCorrect
      ? "Nice work."
      : "Jot down why in the side panel so it doesn't get you twice.";
    text.append(title, detail);

    const explain = document.createElement("button");
    explain.type = "button";
    explain.textContent = "See why";
    explain.addEventListener("click", showExplanation);
    result.append(text, explain);
    container.appendChild(result);

    const recorded = await practice;
    if (!isCorrect || !recorded || !result.isConnected) {
      return;
    }
    if (recorded.entry.outcome !== "correct") {
      detail.textContent = "Got it on another try. Your first answer is the one that counts.";
      return;
    }
    const pace = PracticeLog.describePace(
      recorded.entry.elapsedMs,
      recorded.entry.section
    );
    detail.textContent =
      [pace, recorded.combo > 1 ? `${recorded.combo} right in a row` : ""]
        .filter(Boolean)
        .join(" · ") || "Nice work.";
  }

  function showExplanation() {
    const dialog =
      getQuestionIdElement()?.closest(".cb-modal-container") || document;
    const checkbox = getRationaleCheckbox(dialog);
    if (checkbox && !checkbox.checked) {
      checkbox.click();
    }
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    // The site adds the explanation after the checkbox changes.
    window.setTimeout(() => {
      dialog.querySelector(".rationale")?.scrollIntoView({
        behavior: reduceMotion ? "auto" : "smooth",
        block: "start"
      });
    }, 150);
  }

  function createManualAnswerOverrideButtons(onChoose) {
    const controls = document.createElement("div");
    controls.className = "question-answer-manual-overrides";
    controls.hidden = true;

    [
      { isCorrect: true, label: "I was right" },
      { isCorrect: false, label: "I was wrong" }
    ].forEach(({ isCorrect, label }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.dataset.outcome = isCorrect ? "correct" : "incorrect";
      button.addEventListener("click", () => {
        controls.querySelectorAll("button").forEach((option) => {
          option.classList.toggle("selected", option === button);
        });
        onChoose(isCorrect);
      });
      controls.appendChild(button);
    });

    return controls;
  }

  function setManualAnswerOverridesVisible(controls, visible) {
    if (!controls) {
      return;
    }
    controls.hidden = !visible;
    if (!visible) {
      controls.querySelectorAll("button").forEach((button) => {
        button.classList.remove("selected");
      });
    }
  }

  // The page always contains an export modal, so look for the question itself.
  function isQuestionPopupOpen() {
    return getQuestionId() !== null;
  }

  function cancelSidePanelClose() {
    window.clearTimeout(sidePanelCloseTimer);
    sidePanelCloseTimer = null;
  }

  function closeQuestionSidePanel() {
    cancelSidePanelClose();
    questionPopupOpen = false;
    sendStopwatchMessage({ type: "closeQuestionSidePanel" });
  }

  function scrollToSearchCriteria() {
    document
      .querySelector(".search-criteria")
      ?.scrollIntoView({ block: "start" });
  }

  // Closing the panel widens the page, and the site scrolls to the top whenever
  // the width changes. Browsers send scroll events before drawing the frame, so
  // correcting the position in the event keeps the top from being shown.
  function returnToSearchCriteria() {
    const userInputEvents = ["wheel", "touchstart", "pointerdown", "keydown"];
    const listeners = new AbortController();
    const stop = () => listeners.abort();
    const options = { signal: listeners.signal, passive: true };

    window.addEventListener(
      "scroll",
      () => {
        if (window.scrollY === 0 && !isQuestionPopupOpen()) {
          scrollToSearchCriteria();
        }
      },
      options
    );
    // Never fight the user's own scrolling.
    userInputEvents.forEach((eventName) => {
      window.addEventListener(eventName, stop, options);
    });
    window.setTimeout(stop, 1500);
    scrollToSearchCriteria();
  }

  // Closes the panel only after a question popup closes, so a panel opened from
  // the toolbar icon stays open while no question has been opened.
  function closeSidePanelWithQuestionPopup() {
    // Opening a logged question may replace the popup or the whole results page.
    if (isOpeningLoggedQuestion) {
      return;
    }
    if (isQuestionPopupOpen()) {
      cancelSidePanelClose();
      questionPopupOpen = true;
      return;
    }

    if (questionPopupOpen && sidePanelCloseTimer === null) {
      // The site may briefly replace the popup when changing questions.
      sidePanelCloseTimer = window.setTimeout(closeQuestionSidePanel, 200);
      returnToSearchCriteria();
    }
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
      // Do not let the previous popup's pending close hide the reopened panel.
      cancelSidePanelClose();
      questionPopupOpen = isQuestionPopupOpen();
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

        openLoggedQuestion(message)
          .catch((error) => {
            handleExtensionApiError(error, "Unable to open the logged question.");
            return false;
          })
          .then((success) => sendResponse({ success }));
        return true;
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

  // The site's assessment, section, and domains identify a search.
  function getSearchKey() {
    return Array.from(document.querySelectorAll(".search-criteria p"))
      .map((criterion) => criterion.textContent.replace(/\s+/g, " ").trim())
      .sort()
      .join(" | ");
  }

  function updateAnsweredCount() {
    const header = getQuestionIdElement()?.closest(".cb-dialog-header");
    const searchKey = getSearchKey();
    if (!header || !searchKey || !cachedAnsweredBySearch) {
      return;
    }

    let badge = header.querySelector(".question-bank-answered-count");
    if (!badge) {
      badge = document.createElement("span");
      badge.className = "question-bank-answered-count";
      badge.title = "Questions answered in this search";
      badge.setAttribute("role", "status");
      getQuestionIdElement().insertAdjacentElement("afterend", badge);
    }

    const count = cachedAnsweredBySearch[searchKey]?.length || 0;
    const text = `${count} answered`;
    // Rewriting the same text would trigger the page observer again.
    if (badge.textContent !== text) {
      badge.textContent = text;
    }
  }

  function recordAnsweredQuestion(questionId) {
    const searchKey = getSearchKey();
    if (!searchKey || extensionContextInvalidated) {
      return;
    }

    questionStatusWriteQueue = questionStatusWriteQueue
      .then(async () => {
        const result = await chrome.storage.local.get({
          [answeredBySearchStorageKey]: {}
        });
        const answeredBySearch = result[answeredBySearchStorageKey];
        const answered = answeredBySearch[searchKey] || [];
        if (answered.includes(questionId)) {
          return;
        }

        answeredBySearch[searchKey] = [...answered, questionId];
        await chrome.storage.local.set({
          [answeredBySearchStorageKey]: answeredBySearch
        });
      })
      .catch((error) => {
        handleExtensionApiError(error, "Unable to save the answered count.");
      });
  }

  function renderQuestionStatuses(statuses) {
    updateAnsweredCount();
    updateQuestionNavigationColors(statuses);
    updateCurrentQuestionIdColor(statuses);
  }

  // Storage is read once; storage.onChanged keeps the cache current afterwards.
  function refreshQuestionStatusColors() {
    if (cachedQuestionStatuses) {
      renderQuestionStatuses(cachedQuestionStatuses);
      return;
    }
    if (extensionContextInvalidated || questionStatusesLoading) {
      return;
    }

    questionStatusesLoading = true;
    try {
      const defaults = {
        [statusesStorageKey]: {},
        [answeredBySearchStorageKey]: {}
      };
      chrome.storage.local.get(defaults, (result) => {
        questionStatusesLoading = false;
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

        // A change event during the load is newer than this result.
        cachedQuestionStatuses ??= result[statusesStorageKey] || {};
        cachedAnsweredBySearch ??= result[answeredBySearchStorageKey] || {};
        renderQuestionStatuses(cachedQuestionStatuses);
      });
    } catch (error) {
      questionStatusesLoading = false;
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
        button.setAttribute("aria-pressed", String(statusRecord.review));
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

  function resetStoredQuestionData(questionId) {
    const resetPromise = questionStatusWriteQueue.then(
      () =>
        new Promise((resolve, reject) => {
          if (extensionContextInvalidated) {
            reject(new Error("Extension context invalidated"));
            return;
          }

          try {
            chrome.storage.local.get(
              {
                [statusesStorageKey]: {},
                [mistakesLogStorageKey]: [],
                [answeredBySearchStorageKey]: {},
                [PracticeLog.storageKey]: []
              },
              (result) => {
                if (chrome.runtime.lastError) {
                  reject(chrome.runtime.lastError);
                  return;
                }

                const storedStatuses = result[statusesStorageKey];
                const statuses =
                  storedStatuses &&
                  typeof storedStatuses === "object" &&
                  !Array.isArray(storedStatuses)
                    ? storedStatuses
                    : {};
                delete statuses[questionId];

                const storedMistakes = result[mistakesLogStorageKey];
                const changes = {
                  [PracticeLog.storageKey]: result[
                    PracticeLog.storageKey
                  ].filter((entry) => entry.questionId !== questionId),
                  [statusesStorageKey]: statuses,
                  [answeredBySearchStorageKey]: Object.fromEntries(
                    Object.entries(result[answeredBySearchStorageKey]).map(
                      ([searchKey, answered]) => [
                        searchKey,
                        answered.filter((id) => id !== questionId)
                      ]
                    )
                  )
                };
                if (Array.isArray(storedMistakes)) {
                  changes[mistakesLogStorageKey] = storedMistakes.filter(
                    (entry) => entry?.questionId !== questionId
                  );
                }

                try {
                  chrome.storage.local.set(changes, () => {
                    if (chrome.runtime.lastError) {
                      reject(chrome.runtime.lastError);
                      return;
                    }
                    updateQuestionNavigationColors(statuses);
                    updateCurrentQuestionIdColor(statuses);
                    resolve();
                  });
                } catch (error) {
                  reject(error);
                }
              }
            );
          } catch (error) {
            reject(error);
          }
        })
    );

    questionStatusWriteQueue = resetPromise.catch(() => {});
    return resetPromise
      .then(() => true)
      .catch((error) => {
        handleExtensionApiError(error, "Unable to reset question data.");
        return false;
      });
  }

  function saveQuestionOutcome(questionId, outcome) {
    updateQuestionStatus(questionId, (record) => {
      record.outcome = outcome;
    });
    recordAnsweredQuestion(questionId);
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

  function getAnswerManualOverrideControls(list, create = false) {
    const checkButton = getAnswerCheckButton(list);
    if (!checkButton) {
      return null;
    }

    let controls = checkButton.nextElementSibling;
    if (!controls?.classList.contains("question-choice-manual-overrides")) {
      controls = null;
    }
    if (!controls && create) {
      controls = createManualAnswerOverrideButtons((isCorrect) => {
        const selectedOption = getAnswerOptions(list).find(
          (option) => option.getAttribute("aria-checked") === "true"
        );
        if (!selectedOption) {
          setManualAnswerOverridesVisible(controls, false);
          return;
        }

        clearAnswerCheckResult(list);
        selectedOption.parentElement.classList.add(
          isCorrect
            ? "question-choice-answer-correct"
            : "question-choice-answer-incorrect"
        );
        setManualAnswerOverridesVisible(controls, true);
        controls.querySelectorAll("button").forEach((button) => {
          button.classList.toggle(
            "selected",
            button.dataset.outcome === (isCorrect ? "correct" : "incorrect")
          );
        });

        const selectedLetter = selectedOption
          .querySelector(".question-choice-letter")
          ?.textContent.trim();
        const answer = selectedLetter
          ? `${selectedLetter}. ${getAnswerChoiceText(selectedOption)}`
          : getAnswerChoiceText(selectedOption);
        const questionId = getQuestionId();
        if (questionId) {
          const metadata = getQuestionMetadata();
          saveQuestionOutcome(questionId, isCorrect ? "correct" : "incorrect");
          recordStopwatchAnswerOutcome(questionId, isCorrect, answer, metadata);
          showAnswerResult(
            list.parentElement,
            isCorrect,
            null,
            recordPractice(
              questionId,
              isCorrect ? "correct" : "incorrect",
              metadata,
              true
            )
          );
        }
      });
      controls.classList.add("question-choice-manual-overrides");
      checkButton.insertAdjacentElement("afterend", controls);
    }

    return controls;
  }

  function showAnswerManualOverrides(list) {
    setManualAnswerOverridesVisible(
      getAnswerManualOverrideControls(list, true),
      true
    );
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

  function getTextIncludingMath(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      return node.nodeValue || "";
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return "";
    }

    if (node.tagName.toLowerCase() === "mjx-container") {
      return node.getAttribute("aria-label") || node.textContent || "";
    }

    return Array.from(node.childNodes)
      .map((child) => getTextIncludingMath(child))
      .join("");
  }

  function cleanCorrectAnswerText(answer) {
    return answer
      .replace(/\s+(?:The correct answer|One method|It(?:'s| is) given|It follows|Note that|Therefore)\b.*$/i, "")
      .trim()
      .replace(/[.;]\s*$/, "")
      .trim();
  }

  function getCorrectAnswerText(container) {
    const answerContent = container.querySelector(".answer-content") || container;
    const answerLabels = answerContent.querySelectorAll("p, h1, h2, h3, h4, h5, strong");
    for (const element of answerLabels) {
      const elementText = getTextIncludingMath(element).replace(/\s+/g, " ").trim();
      const match = elementText.match(/^Correct\s+Answer\s*:\s*(.*)$/i);
      if (match) {
        const answer = cleanCorrectAnswerText(match[1]);
        if (answer) {
          return answer;
        }
      }
    }

    const text = (answerContent.innerText || answerContent.textContent || "")
      .replace(/\r/g, "")
      .replace(/\u00a0/g, " ");
    const lines = text.split("\n");

    for (let index = 0; index < lines.length; index += 1) {
      const match = lines[index].match(/\bCorrect\s+Answer\s*:\s*(.*)/i);
      if (!match) {
        continue;
      }

      const answer = cleanCorrectAnswerText(
        match[1].trim() || lines[index + 1]?.trim() || ""
      );
      return answer.replace(/\s+/g, " ").trim() || null;
    }

    return null;
  }

  function waitForCorrectAnswerText(container) {
    return new Promise((resolve) => {
      const currentAnswer = getCorrectAnswerText(container);
      if (currentAnswer) {
        resolve(currentAnswer);
        return;
      }

      let timeoutId;
      const observer = new MutationObserver(() => {
        const answer = getCorrectAnswerText(container);
        if (answer) {
          observer.disconnect();
          clearTimeout(timeoutId);
          resolve(answer);
        }
      });

      observer.observe(container, {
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

  function greatestCommonDivisor(first, second) {
    let left = first < 0n ? -first : first;
    let right = second < 0n ? -second : second;
    while (right !== 0n) {
      [left, right] = [right, left % right];
    }
    return left;
  }

  function makeRational(numerator, denominator) {
    if (denominator === 0n) {
      return null;
    }
    const sign = denominator < 0n ? -1n : 1n;
    const divisor = greatestCommonDivisor(numerator, denominator);
    return {
      numerator: (numerator / divisor) * sign,
      denominator: (denominator / divisor) * sign
    };
  }

  function parseNumericAnswer(value) {
    const text = value
      .trim()
      .replace(/[−–]/g, "-")
      .replace(/\\frac\s*\{\s*([+-]?\d+)\s*\}\s*\{\s*(\d+)\s*\}/i, "$1/$2")
      .replace(/\b(?:negative|minus)\s+/gi, "-")
      .replace(/(?:start\s*)?fraction\s+([+-]?\d+)\s+over\s+(\d+)(?:\s+end\s*fraction)?/i, "$1/$2")
      .replace(/\s+over\s+/i, "/")
      .trim();
    const mixedMatch = text.match(/^([+-]?)(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
    if (mixedMatch) {
      const sign = mixedMatch[1] === "-" ? -1n : 1n;
      const whole = BigInt(mixedMatch[2]);
      const numerator = BigInt(mixedMatch[3]);
      const denominator = BigInt(mixedMatch[4]);
      return makeRational(sign * (whole * denominator + numerator), denominator);
    }

    const fractionMatch = text.match(/^([+-]?\d+)\s*\/\s*([+-]?\d+)$/);
    if (fractionMatch) {
      return makeRational(BigInt(fractionMatch[1]), BigInt(fractionMatch[2]));
    }

    const decimalMatch = text.match(/^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))$/);
    if (!decimalMatch) {
      return null;
    }
    const sign = decimalMatch[1] === "-" ? -1n : 1n;
    const whole = decimalMatch[2] || "0";
    const decimal = decimalMatch[3] ?? decimalMatch[4] ?? "";
    const denominator = 10n ** BigInt(decimal.length);
    const numerator = BigInt(`${whole}${decimal}` || "0") * sign;
    return makeRational(numerator, denominator);
  }

  function fitsAnswerEntry({ numerator, denominator }) {
    const magnitude = numerator < 0n ? -numerator : numerator;
    const whole = magnitude / denominator;
    const wholeLength = whole === 0n ? 0 : String(whole).length;
    if (denominator === 1n) {
      return wholeLength <= maxAnswerEntryLength;
    }

    const decimalPlaces = maxAnswerEntryLength - wholeLength - 1;
    return (
      decimalPlaces > 0 &&
      (magnitude * 10n ** BigInt(decimalPlaces)) % denominator === 0n
    );
  }

  // The SAT accepts a truncated or rounded decimal only when the exact value
  // does not fit the entry box and the submitted decimal fills the box.
  function isAcceptedDecimalApproximation(userAnswer, correct) {
    const match = userAnswer
      .trim()
      .replace(/[−–]/g, "-")
      .match(/^([+-]?)(\d*)\.(\d+)$/);
    if (
      !match ||
      match[2].length + 1 + match[3].length < maxAnswerEntryLength ||
      (match[1] === "-") !== correct.numerator < 0n ||
      fitsAnswerEntry(correct)
    ) {
      return false;
    }

    const submitted = BigInt(`${match[2]}${match[3]}`);
    const magnitude =
      correct.numerator < 0n ? -correct.numerator : correct.numerator;
    const scaled = magnitude * 10n ** BigInt(match[3].length);
    const truncated = scaled / correct.denominator;
    const rounded =
      (scaled * 2n + correct.denominator) / (correct.denominator * 2n);
    return submitted === truncated || submitted === rounded;
  }

  function isEquivalentNumericAnswer(userAnswer, correctAnswerText) {
    const submitted = parseNumericAnswer(userAnswer);
    if (!submitted) {
      return false;
    }

    return correctAnswerText
      .split(/[,;]|\bor\b/i)
      .map((answer) => parseNumericAnswer(answer))
      .some(
        (correct) =>
          correct &&
          (submitted.numerator * correct.denominator ===
            correct.numerator * submitted.denominator ||
            isAcceptedDecimalApproximation(userAnswer, correct))
      );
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
    clearAnswerResult(list.parentElement);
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
    setManualAnswerOverridesVisible(
      getAnswerManualOverrideControls(list),
      false
    );
  }

  function clearCurrentQuestionAnswerUi() {
    document.querySelectorAll(answerChoicesSelector).forEach((list) => {
      clearAnswerResult(list.parentElement);
      getAnswerOptions(list).forEach((option) => {
        option.setAttribute("aria-checked", "false");
        option.removeAttribute("aria-disabled");
        option.parentElement.classList.remove(
          "question-choice-selected",
          "question-choice-eliminated",
          "question-choice-answer-correct",
          "question-choice-answer-incorrect"
        );

        const eliminateButton = option.parentElement.querySelector(
          ":scope > .question-choice-eliminate"
        );
        const letter = option.querySelector(".question-choice-letter")?.textContent;
        if (eliminateButton && letter) {
          eliminateButton.setAttribute("aria-pressed", "false");
          eliminateButton.setAttribute("aria-label", `Eliminate choice ${letter}`);
          eliminateButton.querySelector(
            ".question-choice-eliminate-label"
          ).textContent = letter;
        }
      });

      const checkButton = getAnswerCheckButton(list);
      if (checkButton) {
        delete checkButton.dataset.checking;
        checkButton.textContent = "Check answer";
        checkButton.disabled = true;
        checkButton.hidden = true;
      }
      setManualAnswerOverridesVisible(
        getAnswerManualOverrideControls(list),
        false
      );
      updateAnswerOptionTabStops(list);
    });

    document.querySelectorAll(".question-free-response").forEach((controls) => {
      clearAnswerResult(controls);
      controls.classList.remove(
        "question-free-response-correct",
        "question-free-response-incorrect"
      );
      const input = controls.querySelector(".question-free-response-input");
      const button = controls.querySelector(".question-free-response-check");
      const feedback = controls.querySelector(".question-free-response-feedback");
      input.value = "";
      button.disabled = true;
      button.textContent = "Check answer";
      feedback.textContent = "";
      setManualAnswerOverridesVisible(
        controls.querySelector(".question-free-response-manual-overrides"),
        false
      );
    });

    const questionIdElement = getQuestionIdElement();
    const dialog =
      questionIdElement?.closest(".cb-modal-container") ||
      questionIdElement?.closest(".cb-dialog-container") ||
      document;
    const rationaleCheckbox = getRationaleCheckbox(dialog);
    if (rationaleCheckbox?.checked) {
      rationaleCheckbox.click();
    }
  }

  function celebrateCorrectAnswer(button) {
    const bounds = button.getBoundingClientRect();
    launchConfetti(
      bounds.left + bounds.width / 2,
      bounds.top + bounds.height / 2
    );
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
      showAnswerManualOverrides(list);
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
      showAnswerManualOverrides(list);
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
      showAnswerManualOverrides(list);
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
      showAnswerResult(
        list.parentElement,
        isCorrect,
        correctLetter,
        recordPractice(
          questionId,
          isCorrect ? "correct" : "incorrect",
          questionMetadata,
          false
        )
      );
    } else {
      console.error("Could not save the checked answer without a question ID.");
    }
    showAnswerManualOverrides(list);
    updateAnswerCheckButton(list);
    if (isCorrect) {
      celebrateCorrectAnswer(button);
    }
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
    if (!hasSelection) {
      setManualAnswerOverridesVisible(
        getAnswerManualOverrideControls(list),
        false
      );
    }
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

  async function checkFreeResponseAnswer(controls, input, button, feedback) {
    const submittedAnswer = input.value.trim();
    if (!submittedAnswer) {
      return;
    }
    const manualOverrides = controls.querySelector(
      ".question-free-response-manual-overrides"
    );
    setManualAnswerOverridesVisible(manualOverrides, false);

    const questionId = getQuestionId();
    const dialog =
      controls.closest(".cb-modal-container") ||
      controls.closest(".cb-dialog-container") ||
      document.body;
    const rationaleCheckbox = getRationaleCheckbox(dialog);
    if (!rationaleCheckbox) {
      feedback.textContent = "Could not find the answer explanation control.";
      setManualAnswerOverridesVisible(manualOverrides, true);
      return;
    }

    const answerPromise = waitForCorrectAnswerText(dialog);
    button.disabled = true;
    button.textContent = "Checking...";
    if (!rationaleCheckbox.checked) {
      rationaleCheckbox.click();
    }

    const correctAnswerText = await answerPromise;
    if (correctAnswerText && rationaleCheckbox.checked) {
      rationaleCheckbox.click();
    }
    button.textContent = "Check answer";

    if (
      !controls.isConnected ||
      getQuestionId() !== questionId ||
      controls.dataset.questionId !== questionId ||
      input.value.trim() !== submittedAnswer
    ) {
      button.disabled = !input.value.trim();
      return;
    }

    if (!correctAnswerText) {
      feedback.textContent = "Could not read the correct answer from the explanation.";
      button.disabled = !input.value.trim();
      setManualAnswerOverridesVisible(manualOverrides, true);
      return;
    }

    const isCorrect = isEquivalentNumericAnswer(submittedAnswer, correctAnswerText);
    controls.classList.toggle("question-free-response-correct", isCorrect);
    controls.classList.toggle("question-free-response-incorrect", !isCorrect);
    feedback.textContent = "";

    if (questionId) {
      const questionMetadata = getQuestionMetadata();
      saveQuestionOutcome(questionId, isCorrect ? "correct" : "incorrect");
      recordStopwatchAnswerOutcome(
        questionId,
        isCorrect,
        submittedAnswer,
        questionMetadata
      );
      showAnswerResult(
        controls,
        isCorrect,
        correctAnswerText.replace(/\s*[,;]\s*/g, " or "),
        recordPractice(
          questionId,
          isCorrect ? "correct" : "incorrect",
          questionMetadata,
          false
        )
      );
    } else {
      console.error("Could not save the checked answer without a question ID.");
    }
    setManualAnswerOverridesVisible(manualOverrides, true);
    button.disabled = !input.value.trim();
    if (isCorrect) {
      celebrateCorrectAnswer(button);
    }
  }

  function addFreeResponseControls() {
    const questionId = getQuestionId();
    const questionIdElement = getQuestionIdElement();
    const dialog =
      questionIdElement?.closest(".cb-modal-container") ||
      questionIdElement?.closest(".cb-dialog-container") ||
      document;
    const questionCard = dialog.querySelector("#question-card");
    const answerContent = questionCard?.querySelector(".answer-content");
    if (!answerContent || !questionId) {
      return;
    }

    let controls = answerContent.querySelector(".question-free-response");
    if (answerContent.querySelector(".answer-choices ul")) {
      controls?.remove();
      return;
    }

    if (!controls) {
      controls = document.createElement("div");
      controls.className = "question-free-response";

      const label = document.createElement("label");
      label.className = "question-free-response-label";
      label.textContent = "Your answer";

      const input = document.createElement("input");
      input.className = "question-free-response-input";
      input.type = "text";
      input.inputMode = "decimal";
      input.autocomplete = "off";
      input.setAttribute("aria-label", "Your answer");
      label.appendChild(input);

      const button = document.createElement("button");
      button.className = "question-free-response-check";
      button.type = "button";
      button.textContent = "Check answer";
      button.disabled = true;

      const manualOverrides = createManualAnswerOverrideButtons((isCorrect) => {
        controls.classList.toggle("question-free-response-correct", isCorrect);
        controls.classList.toggle("question-free-response-incorrect", !isCorrect);
        feedback.textContent = "";
        const currentQuestionId = getQuestionId();
        const answer = input.value.trim();
        if (currentQuestionId && answer) {
          const metadata = getQuestionMetadata();
          saveQuestionOutcome(
            currentQuestionId,
            isCorrect ? "correct" : "incorrect"
          );
          recordStopwatchAnswerOutcome(
            currentQuestionId,
            isCorrect,
            answer,
            metadata
          );
          showAnswerResult(
            controls,
            isCorrect,
            null,
            recordPractice(
              currentQuestionId,
              isCorrect ? "correct" : "incorrect",
              metadata,
              true
            )
          );
        }
      });
      manualOverrides.classList.add("question-free-response-manual-overrides");

      const feedback = document.createElement("p");
      feedback.className = "question-free-response-feedback";
      feedback.setAttribute("role", "status");
      feedback.setAttribute("aria-live", "polite");

      input.addEventListener("input", () => {
        clearAnswerResult(controls);
        controls.classList.remove(
          "question-free-response-correct",
          "question-free-response-incorrect"
        );
        feedback.textContent = "";
        button.textContent = "Check answer";
        button.disabled = !input.value.trim();
        setManualAnswerOverridesVisible(manualOverrides, false);
      });
      button.addEventListener("click", () => {
        stopStopwatchForCurrentQuestion();
        checkFreeResponseAnswer(controls, input, button, feedback);
      });

      controls.append(label, button, manualOverrides, feedback);
      const answerHeading = answerContent.querySelector(":scope > h5");
      if (answerHeading) {
        answerHeading.insertAdjacentElement("afterend", controls);
      } else {
        answerContent.appendChild(controls);
      }
    }

    if (controls.dataset.questionId !== questionId) {
      controls.dataset.questionId = questionId;
      clearAnswerResult(controls);
      controls.classList.remove(
        "question-free-response-correct",
        "question-free-response-incorrect"
      );
      const input = controls.querySelector(".question-free-response-input");
      const button = controls.querySelector(".question-free-response-check");
      const feedback = controls.querySelector(".question-free-response-feedback");
      const manualOverrides = controls.querySelector(
        ".question-free-response-manual-overrides"
      );
      input.value = "";
      button.disabled = true;
      button.textContent = "Check answer";
      feedback.textContent = "";
      setManualAnswerOverridesVisible(manualOverrides, false);
    }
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

  function wait(milliseconds) {
    return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
  }

  function getExcludeActiveQuestionsCheckbox() {
    return document.querySelector(
      '.bluebook-questions-filter input[aria-label="Exclude Active Questions Toggle"]'
    );
  }

  // The site applies this filter only when the checkbox changes. Results that
  // load after the change are shown unfiltered, so wait for the questions. The
  // site creates a new #results-table for each load, so handle each one once;
  // this also leaves the checkbox alone if the user clears it afterwards.
  async function prepareSearchResults() {
    const resultsTable = document.querySelector("#results-table");
    if (
      !resultsTable ||
      resultsTable === preparedResultsTable ||
      !resultsTable.querySelector("button.view-question-button[id]") ||
      !getExcludeActiveQuestionsCheckbox()
    ) {
      return;
    }

    preparedResultsTable = resultsTable;
    scrollToSearchCriteria();
    await excludeActiveQuestions(resultsTable);
    settledResultsTable = resultsTable;
  }

  async function excludeActiveQuestions(resultsTable) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      // Let the site finish processing the loaded results or the last click.
      await wait(150);
      if (!resultsTable.isConnected) {
        return;
      }

      const checkbox = getExcludeActiveQuestionsCheckbox();
      if (!checkbox || checkbox.disabled) {
        continue;
      }

      if (checkbox.checked) {
        // Checked before these results loaded, so it must change to apply.
        checkbox.click();
        await wait(150);
      }
      if (!checkbox.checked) {
        checkbox.click();
      }

      await wait(150);
      if (checkbox.isConnected && checkbox.checked) {
        return;
      }
    }

    console.error('Could not turn on "Exclude Active Questions".');
  }

  async function waitFor(getValue, timeout = 10000) {
    const startedAt = Date.now();
    for (;;) {
      const value = getValue();
      if (value || Date.now() - startedAt > timeout) {
        return value;
      }
      await wait(50);
    }
  }

  function findByText(selector, text) {
    const normalize = (value) => value.replace(/\s+/g, " ").trim().toLowerCase();
    return Array.from(document.querySelectorAll(selector)).find(
      (element) => normalize(element.textContent) === normalize(text)
    );
  }

  function getQuestionButton(questionId) {
    return Array.from(
      document.querySelectorAll("button.view-question-button[id]")
    ).find((button) => button.id === questionId);
  }

  // Opens a question on any page of the current results.
  async function openQuestionInResults(questionId) {
    if (!getQuestionButton(questionId)) {
      const page = ResultsPager.findPage(questionId);
      if (page === null) {
        return false;
      }
      await ResultsPager.goToPage(page);
      await waitFor(() => getQuestionButton(questionId), 2000);
    }

    getQuestionButton(questionId)?.click();
    return Boolean(await waitFor(() => getQuestionId() === questionId, 3000));
  }

  // The question may be missing only because it is an active question.
  async function openExcludedQuestion(questionId) {
    const checkbox = getExcludeActiveQuestionsCheckbox();
    if (!checkbox?.checked) {
      return false;
    }

    checkbox.click();
    const isListed = await waitFor(
      () =>
        getQuestionButton(questionId) ||
        ResultsPager.findPage(questionId) !== null,
      1000
    );
    if (isListed) {
      return openQuestionInResults(questionId);
    }
    getExcludeActiveQuestionsCheckbox()?.click();
    return false;
  }

  async function chooseSearchOption(text) {
    const option = await waitFor(() => findByText("#search select option", text));
    const select = option?.closest("select");
    if (!select) {
      return false;
    }
    select.value = option.value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  async function searchForDomain(assessment, section, domain) {
    findByText(".search-criteria button", "New Search")?.click();
    if (
      !(await chooseSearchOption(assessment)) ||
      !(await chooseSearchOption(section))
    ) {
      return false;
    }

    const label = await waitFor(() => findByText("#search label", domain));
    const checkbox =
      label?.querySelector("input") || document.getElementById(label?.htmlFor);
    if (!checkbox) {
      return false;
    }
    if (!checkbox.checked) {
      checkbox.click();
    }

    const searchButton = await waitFor(() => {
      const button = findByText("#search button", "Search");
      return button && !button.disabled ? button : null;
    });
    searchButton?.click();
    return Boolean(
      await waitFor(() => {
        const table = document.querySelector("#results-table");
        return table && table === settledResultsTable;
      }, 20000)
    );
  }

  async function findLoggedQuestion({ questionId, section, domain }) {
    if (await openQuestionInResults(questionId)) {
      return true;
    }

    const criteria = getSearchKey();
    if (!criteria && !document.querySelector("#search select")) {
      return false;
    }
    if (criteria.includes(domain) && (await openExcludedQuestion(questionId))) {
      return true;
    }
    if (!section || !domain) {
      return false;
    }

    document
      .querySelector('#question-modal .cb-btn[data-cb-modal-close="true"]')
      ?.click();
    // The log does not record the assessment, so start with the current one.
    const currentAssessment = criteria.match(/Assessment:\s*([^|]+)/)?.[1].trim();
    const assessments = new Set([
      currentAssessment || "SAT",
      "SAT",
      "PSAT/NMSQT & PSAT 10",
      "PSAT 8/9"
    ]);
    for (const assessment of assessments) {
      if (!(await searchForDomain(assessment, section, domain))) {
        return false;
      }
      if (
        (await openQuestionInResults(questionId)) ||
        (await openExcludedQuestion(questionId))
      ) {
        return true;
      }
    }
    return false;
  }

  async function openLoggedQuestion(entry) {
    if (isOpeningLoggedQuestion) {
      return false;
    }

    isOpeningLoggedQuestion = true;
    try {
      return await findLoggedQuestion(entry);
    } finally {
      isOpeningLoggedQuestion = false;
      // Keep the panel open to show its message if no question was opened.
      questionPopupOpen = isQuestionPopupOpen();
    }
  }

  addQuestionResetButton();
  addControls();
  addAnswerChoiceControls();
  addFreeResponseControls();
  prepareSearchResults();
  refreshQuestionStatusColors();
  startStopwatchForCurrentQuestion();
  closeSidePanelWithQuestionPopup();

  if (!extensionContextInvalidated) {
    document.addEventListener("click", openStopwatchOnQuestionNavigation, true);
    window.addEventListener("pagehide", () => {
      if (questionPopupOpen) {
        closeQuestionSidePanel();
      }
    });

    pageObserver = new MutationObserver(() => {
      if (extensionContextInvalidated) {
        return;
      }
      addQuestionResetButton();
      addControls();
      addAnswerChoiceControls();
      addFreeResponseControls();
      prepareSearchResults();
      refreshQuestionStatusColors();
      startStopwatchForCurrentQuestion();
      closeSidePanelWithQuestionPopup();
    });
    pageObserver.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  if (!extensionContextInvalidated) {
    try {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === "local" && changes[answeredBySearchStorageKey]) {
          cachedAnsweredBySearch =
            changes[answeredBySearchStorageKey].newValue || {};
          updateAnsweredCount();
        }
        if (areaName === "local" && changes[statusesStorageKey]) {
          cachedQuestionStatuses = changes[statusesStorageKey].newValue || {};
          renderQuestionStatuses(cachedQuestionStatuses);
        }
      });
    } catch (error) {
      handleExtensionApiError(error, "Unable to register the question status listener.");
    }
  }
})();

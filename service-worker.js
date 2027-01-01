"use strict";

const stopwatchStorageKey = "questionStopwatch";
const questionBankUrl = "https://satsuiteeducatorquestionbank.collegeboard.org/";
let stopwatchWriteQueue = Promise.resolve();

function enqueueStopwatchUpdate(update) {
  const updatePromise = stopwatchWriteQueue.then(update);
  stopwatchWriteQueue = updatePromise.catch(() => {});
  return updatePromise;
}

// Enabling the panel for one tab makes Chrome hide it on every other tab.
// Do not await setOptions: open() must run while the user gesture is active.
function openSidePanel(tabId) {
  const enabled = chrome.sidePanel.setOptions({
    tabId,
    path: "stopwatch.html",
    enabled: true
  });
  return Promise.all([enabled, chrome.sidePanel.open({ tabId })]);
}

// Chrome opens a panel only during the click, before the new tab exists, so open
// one for the whole window first. The new tab gets its own panel before it is
// shown, and turning the window's panel off leaves only that one.
async function openQuestionBank(windowId) {
  const panelOpened = Promise.all([
    chrome.sidePanel.setOptions({ path: "stopwatch.html", enabled: true }),
    chrome.sidePanel.open({ windowId })
  ]).catch((error) => {
    console.error("Unable to open the side panel from the toolbar icon.", error);
  });

  try {
    const tab = await chrome.tabs.create({
      url: `${questionBankUrl}digital/search`,
      windowId,
      active: false
    });
    await chrome.sidePanel.setOptions({
      tabId: tab.id,
      path: "stopwatch.html",
      enabled: true
    });
    await panelOpened;
    await chrome.tabs.update(tab.id, { active: true });
  } finally {
    await chrome.sidePanel.setOptions({ enabled: false });
  }
}

chrome.action.onClicked.addListener((tab) => {
  // The host permission shares the address of Question Bank tabs only.
  // A tab that is still loading has only a pending address.
  const url = tab.pendingUrl || tab.url;
  const opened = url?.startsWith(questionBankUrl)
    ? openSidePanel(tab.id)
    : openQuestionBank(tab.windowId);
  opened.catch((error) => {
    console.error("Unable to open the Question Bank from the toolbar icon.", error);
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== "string") {
    return;
  }

  if (message.type === "openQuestionStopwatch") {
    const tabId = sender.tab?.id;
    if (typeof tabId !== "number") {
      console.error("Unable to open the stopwatch without a source tab.");
      sendResponse({ success: false });
      return;
    }

    openSidePanel(tabId)
      .then(() => sendResponse({ success: true }))
      .catch((error) => {
        console.error("Unable to open the question stopwatch side panel.", error);
        sendResponse({ success: false });
      });
    return true;
  }

  if (message.type === "closeQuestionSidePanel") {
    const tabId = sender.tab?.id;
    if (typeof tabId !== "number") {
      console.error("Unable to close the side panel without a source tab.");
      sendResponse({ success: false });
      return;
    }

    // Disabling the panel closes it; opening it enables it again.
    chrome.sidePanel
      .setOptions({ tabId, enabled: false })
      .then(() => sendResponse({ success: true }))
      .catch((error) => {
        console.error("Unable to close the side panel.", error);
        sendResponse({ success: false });
      });
    return true;
  }

  if (message.type === "openQuestionFromMistakeLog") {
    if (
      sender.url !== chrome.runtime.getURL("stopwatch.html") ||
      typeof message.questionId !== "string"
    ) {
      sendResponse({ success: false });
      return;
    }

    chrome.tabs.query({ active: true, lastFocusedWindow: true }, (tabs) => {
      if (chrome.runtime.lastError) {
        console.error(
          "Unable to find the active Question Bank tab.",
          chrome.runtime.lastError
        );
        sendResponse({ success: false });
        return;
      }

      const tabId = tabs[0]?.id;
      if (typeof tabId !== "number") {
        console.error("Unable to find the active Question Bank tab.");
        sendResponse({ success: false });
        return;
      }

      chrome.tabs.sendMessage(
        tabId,
        {
          type: "openQuestionFromMistakeLog",
          questionId: message.questionId,
          section: message.section,
          domain: message.domain
        },
        (response) => {
          const error = chrome.runtime.lastError;
          if (error || !response?.success) {
            console.error(
              "Unable to open the question from the SAT mistakes log.",
              error || message.questionId
            );
            sendResponse({ success: false });
            return;
          }

          sendResponse({ success: true });
        }
      );
    });
    return true;
  }

  if (message.type === "startQuestionStopwatch") {
    if (
      typeof sender.tab?.id !== "number" ||
      typeof message.questionId !== "string" ||
      !Number.isFinite(message.startedAt) ||
      (message.section !== undefined &&
        message.section !== null &&
        typeof message.section !== "string") ||
      (message.domain !== undefined &&
        message.domain !== null &&
        typeof message.domain !== "string")
    ) {
      console.error("Received invalid question stopwatch start data.");
      sendResponse({ success: false });
      return;
    }

    enqueueStopwatchUpdate(() =>
      chrome.storage.session.set({
        [stopwatchStorageKey]: {
          tabId: sender.tab.id,
          questionId: message.questionId,
          startedAt: message.startedAt,
          stoppedAt: null,
          answerOutcome: null,
          answer: null,
          section: message.section || null,
          domain: message.domain || null
        }
      })
    )
      .then(() => sendResponse({ success: true }))
      .catch((error) => {
        console.error("Unable to start the question stopwatch.", error);
        sendResponse({ success: false });
      });
    return true;
  }

  if (message.type === "updateQuestionMetadata") {
    if (
      typeof sender.tab?.id !== "number" ||
      typeof message.questionId !== "string" ||
      (message.section !== null && typeof message.section !== "string") ||
      (message.domain !== null && typeof message.domain !== "string")
    ) {
      console.error("Received invalid question metadata.");
      sendResponse({ success: false });
      return;
    }

    enqueueStopwatchUpdate(() =>
      chrome.storage.session.get(stopwatchStorageKey).then((result) => {
        const timer = result[stopwatchStorageKey];
        if (
          !timer ||
          timer.tabId !== sender.tab.id ||
          timer.questionId !== message.questionId
        ) {
          return { updated: false };
        }

        return chrome.storage.session
          .set({
            [stopwatchStorageKey]: {
              ...timer,
              section: message.section,
              domain: message.domain
            }
          })
          .then(() => ({ updated: true }));
      })
    )
      .then(({ updated }) => sendResponse({ success: true, updated }))
      .catch((error) => {
        console.error("Unable to update question metadata.", error);
        sendResponse({ success: false });
      });
    return true;
  }

  if (message.type === "stopQuestionStopwatch") {
    if (
      typeof sender.tab?.id !== "number" ||
      typeof message.questionId !== "string" ||
      !Number.isFinite(message.stoppedAt)
    ) {
      console.error("Received invalid question stopwatch stop data.");
      sendResponse({ success: false });
      return;
    }

    enqueueStopwatchUpdate(() =>
      chrome.storage.session.get(stopwatchStorageKey)
      .then((result) => {
        const timer = result[stopwatchStorageKey];
        if (
          !timer ||
          timer.tabId !== sender.tab.id ||
          timer.questionId !== message.questionId ||
          timer.stoppedAt !== null
        ) {
          return { updated: false };
        }

        return chrome.storage.session
          .set({
            [stopwatchStorageKey]: {
              ...timer,
              stoppedAt: Math.max(timer.startedAt, message.stoppedAt)
            }
          })
          .then(() => ({ updated: true }));
      })
    )
      .then(({ updated }) => sendResponse({ success: true, updated }))
      .catch((error) => {
        console.error("Unable to stop the question stopwatch.", error);
        sendResponse({ success: false });
      });
    return true;
  }

  if (message.type === "recordQuestionAnswerOutcome") {
    if (
      typeof sender.tab?.id !== "number" ||
      typeof message.questionId !== "string" ||
      typeof message.isCorrect !== "boolean" ||
      typeof message.answer !== "string" ||
      (message.section !== null && typeof message.section !== "string") ||
      (message.domain !== null && typeof message.domain !== "string")
    ) {
      console.error("Received invalid question answer outcome data.");
      sendResponse({ success: false });
      return;
    }

    enqueueStopwatchUpdate(() =>
      chrome.storage.session.get(stopwatchStorageKey).then((result) => {
        const timer = result[stopwatchStorageKey];
        if (
          !timer ||
          timer.tabId !== sender.tab.id ||
          timer.questionId !== message.questionId
        ) {
          return { updated: false };
        }

        return chrome.storage.session
          .set({
            [stopwatchStorageKey]: {
              ...timer,
              answerOutcome: message.isCorrect ? "correct" : "incorrect",
              answer: message.answer,
              section: message.section,
              domain: message.domain
            }
          })
          .then(() => ({ updated: true }));
      })
    )
      .then(({ updated }) => sendResponse({ success: true, updated }))
      .catch((error) => {
        console.error("Unable to record the question answer outcome.", error);
        sendResponse({ success: false });
      });
    return true;
  }
});

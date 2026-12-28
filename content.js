(function () {
  "use strict";

  const controls = [
    { label: "Correct", className: "question-bank-control-correct" },
    { label: "Incorrect", className: "question-bank-control-incorrect" },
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

    correctOption.parentElement.classList.add("question-choice-answer-correct");
    if (selectedOption !== correctOption) {
      selectedOption.parentElement.classList.add(
        "question-choice-answer-incorrect"
      );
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
  addAnswerChoiceControls();
  loadQuestionNavigationColors();

  const observer = new MutationObserver(() => {
    addControls();
    addAnswerChoiceControls();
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

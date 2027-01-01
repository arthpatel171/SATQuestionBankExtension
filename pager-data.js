"use strict";

// Runs in the page's own context, because only the page can see React's data.
// The site shows one page of results at a time but keeps the whole ordered list
// in memory. This reads the question IDs for pager.js and changes nothing.
(() => {
  function getArrays(fiber) {
    const values = Object.values(fiber.memoizedProps || {});
    // Function components keep their state in a linked list of hooks.
    let hook = typeof fiber.type === "function" ? fiber.memoizedState : null;
    while (hook && typeof hook === "object" && "next" in hook) {
      values.push(hook.memoizedState);
      if (Array.isArray(hook.memoizedState)) {
        values.push(hook.memoizedState[0]);
      }
      hook = hook.next;
    }
    return values.filter((value) => Array.isArray(value));
  }

  // Accept only a list that fills the pager and matches the visible questions
  // at the position of the current page.
  function isResultList(list, { page, pageCount, pageSize, visibleIds }) {
    const start = (page - 1) * pageSize;
    return (
      Math.ceil(list.length / pageSize) === pageCount &&
      list.every((question) => typeof question?.uid === "string") &&
      visibleIds.length === Math.min(pageSize, list.length - start) &&
      visibleIds.every((id, index) => list[start + index].uid === id)
    );
  }

  function findQuestionIds(view) {
    const table = document.querySelector("#questions-table");
    const fiberKey = Object.keys(table || {}).find((key) =>
      key.startsWith("__reactFiber")
    );
    let fiber = fiberKey ? table[fiberKey] : null;
    while (fiber) {
      // React keeps two copies of each component; either can be current.
      for (const copy of [fiber, fiber.alternate]) {
        const list =
          copy && getArrays(copy).find((value) => isResultList(value, view));
        if (list) {
          return list.map((question) => question.uid);
        }
      }
      fiber = fiber.return;
    }
    return null;
  }

  document.addEventListener("question-pager-request", (event) => {
    let questionIds = null;
    try {
      questionIds = findQuestionIds(JSON.parse(event.detail));
    } catch (error) {
      console.error("Unable to read the results list.", error);
    }
    document.dispatchEvent(
      new CustomEvent("question-pager-response", {
        detail: JSON.stringify(questionIds)
      })
    );
  });
})();

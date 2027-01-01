"use strict";

// Replaces the results pager with a full-width one that lists every page. The
// site's pager only links to a few pages, but it changes pages without loading,
// so this one reaches the rest by clicking the site's hidden links in turn.
const ResultsPager = (() => {
  const stepTimeout = 3000;
  const statusesStorageKey = "questionStatuses";
  const answeredLabels = {
    all: "All answered",
    some: "Some answered",
    none: "None answered"
  };
  let questionStatuses = null;
  let sitePager = null;
  let sitePagerObserver = null;
  let isJumping = false;

  function getSiteLinks() {
    return Array.from(sitePager.querySelectorAll(".cb-pagination a"));
  }

  // Hidden labels such as "Go to page " come before the number in each link.
  function getPageNumber(link) {
    const text = link?.lastChild?.textContent.trim() || "";
    return /^\d+$/.test(text) ? Number(text) : null;
  }

  function getCurrentPage() {
    return getPageNumber(sitePager.querySelector(".cb-pagination .cb-active"));
  }

  function getPageCount() {
    return Math.max(0, ...getSiteLinks().map(getPageNumber));
  }

  // pager-data.js answers before dispatchEvent returns.
  function getAllQuestionIds(page, pageCount, pageSize) {
    const visibleIds = Array.from(
      document.querySelectorAll("#questions-table button.view-question-button[id]")
    ).map((button) => button.id);
    let questionIds = null;
    document.addEventListener(
      "question-pager-response",
      (event) => {
        questionIds = JSON.parse(event.detail);
      },
      { once: true }
    );
    document.dispatchEvent(
      new CustomEvent("question-pager-request", {
        detail: JSON.stringify({ page, pageCount, pageSize, visibleIds })
      })
    );
    return Array.isArray(questionIds) ? questionIds : null;
  }

  function isAnswered(questionId) {
    const status = questionStatuses[questionId];
    const outcome = typeof status === "string" ? status : status?.outcome;
    return outcome === "correct" || outcome === "incorrect";
  }

  function getPageSize() {
    return Number(
      sitePager.parentElement.querySelector(".page-size .selected")?.textContent
    );
  }

  // The results page that lists a question, or null if the results lack it.
  function findPage(questionId) {
    const page = sitePager?.isConnected ? getCurrentPage() : null;
    const pageSize = page === null ? 0 : getPageSize();
    const index = pageSize
      ? getAllQuestionIds(page, getPageCount(), pageSize)?.indexOf(questionId) ??
        -1
      : -1;
    return index < 0 ? null : Math.floor(index / pageSize) + 1;
  }

  // Returns the answered and total questions for each page, or null if the
  // site's list could not be read.
  function getPageProgress(page, pageCount) {
    const pageSize = getPageSize();
    const questionIds =
      questionStatuses && pageSize > 0
        ? getAllQuestionIds(page, pageCount, pageSize)
        : null;
    return (
      questionIds &&
      Array.from({ length: pageCount }, (unused, index) => {
        const ids = questionIds.slice(index * pageSize, (index + 1) * pageSize);
        return { answered: ids.filter(isAnswered).length, total: ids.length };
      })
    );
  }

  function renderPageProgress(pager, progress) {
    pager.nextElementSibling.hidden = !progress;
    pager.querySelectorAll(".question-pager-page").forEach((button, index) => {
      const label = `Page ${index + 1}`;
      if (!progress) {
        delete button.dataset.answered;
        button.removeAttribute("title");
        button.setAttribute("aria-label", label);
        return;
      }

      const { answered, total } = progress[index];
      button.dataset.answered =
        answered === 0 ? "none" : answered === total ? "all" : "some";
      button.style.setProperty("--answered", answered / total);
      button.title = `${answered} of ${total} answered`;
      button.setAttribute("aria-label", `${label}, ${button.title}`);
    });
  }

  function createLegend() {
    const legend = document.createElement("div");
    legend.className = "question-pager-legend";
    Object.entries(answeredLabels).forEach(([answered, label]) => {
      const item = document.createElement("span");
      item.dataset.answered = answered;
      item.textContent = label;
      legend.appendChild(item);
    });
    return legend;
  }

  function waitForPageChange(previousPage) {
    return new Promise((resolve) => {
      const startedAt = Date.now();
      const check = () => {
        const page = sitePager.isConnected ? getCurrentPage() : null;
        if (page !== null && page !== previousPage) {
          resolve(page);
        } else if (Date.now() - startedAt > stepTimeout) {
          resolve(null);
        } else {
          window.setTimeout(check, 0);
        }
      };
      check();
    });
  }

  // The link that gets closest to the target: a page number or Back/Next.
  function getNextLink(currentPage, targetPage) {
    const direction = targetPage > currentPage ? "next" : "prev";
    const options = getSiteLinks()
      .map((link) => ({ link, page: getPageNumber(link) }))
      .filter(({ page }) => page !== null && page !== currentPage);
    options.push({
      link: sitePager.querySelector(`.cb-pagination a[id$="_${direction}"]`),
      page: currentPage + (direction === "next" ? 1 : -1)
    });
    return options
      .filter(({ link }) => link)
      .sort(
        (first, second) =>
          Math.abs(first.page - targetPage) - Math.abs(second.page - targetPage)
      )[0]?.link;
  }

  async function goToPage(targetPage) {
    if (isJumping) {
      return;
    }

    isJumping = true;
    const { scrollY } = window;
    renderPager(targetPage);
    try {
      let page = getCurrentPage();
      while (page !== null && page !== targetPage) {
        const distance = Math.abs(page - targetPage);
        getNextLink(page, targetPage)?.click();
        page = await waitForPageChange(page);
        // Stop rather than loop if the site ever moves the wrong way.
        if (page !== null && Math.abs(page - targetPage) >= distance) {
          break;
        }
      }
      if (page !== targetPage) {
        console.error(`Unable to open results page ${targetPage}.`);
      }
    } finally {
      isJumping = false;
      renderPager();
      // Passing through a short last page can move the scroll position.
      window.scrollTo({ top: scrollY, behavior: "instant" });
    }
  }

  function createButton(className, label, text, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.setAttribute("aria-label", label);
    button.textContent = text;
    button.addEventListener("click", onClick);
    return button;
  }

  function createPager(pageCount) {
    const pager = document.createElement("nav");
    pager.className = "question-pager";
    pager.dataset.pageCount = pageCount;
    pager.setAttribute("aria-label", "Results pages");

    const pages = document.createElement("div");
    pages.className = "question-pager-pages";
    for (let page = 1; page <= pageCount; page += 1) {
      pages.appendChild(
        createButton("question-pager-page", `Page ${page}`, page, () =>
          goToPage(page)
        )
      );
    }
    pager.append(
      createButton("question-pager-step", "Previous page", "‹", () =>
        goToPage(getCurrentPage() - 1)
      ),
      pages,
      createButton("question-pager-step", "Next page", "›", () =>
        goToPage(getCurrentPage() + 1)
      )
    );
    return pager;
  }

  function removePager(pager) {
    pager?.nextElementSibling?.remove();
    pager?.remove();
  }

  function renderPager(page = getCurrentPage()) {
    const pageCount = getPageCount();
    let pager = sitePager.parentElement?.querySelector(
      ":scope > .question-pager"
    );
    if (!sitePager.isConnected || page === null || pageCount < 2) {
      // Without this pager, content.css shows the site's own again.
      removePager(pager);
      return;
    }

    if (pager?.dataset.pageCount !== String(pageCount)) {
      removePager(pager);
      pager = createPager(pageCount);
      sitePager.after(pager, createLegend());
    }

    pager.querySelectorAll(".question-pager-page").forEach((button, index) => {
      if (index + 1 === page) {
        button.setAttribute("aria-current", "page");
      } else {
        button.removeAttribute("aria-current");
      }
    });
    const [previous, next] = pager.querySelectorAll(".question-pager-step");
    previous.disabled = page <= 1;
    next.disabled = page >= pageCount;
    if (!isJumping) {
      renderPageProgress(pager, getPageProgress(page, pageCount));
    }
  }

  function attachToSitePager() {
    const currentSitePager = document.querySelector(
      "#results-table .pager-wrapper"
    );
    if (
      currentSitePager === sitePager &&
      (!sitePager || sitePager.nextElementSibling?.matches(".question-pager"))
    ) {
      return;
    }

    sitePagerObserver?.disconnect();
    sitePager = currentSitePager;
    if (!sitePager) {
      return;
    }

    sitePagerObserver = new MutationObserver(() => {
      if (!isJumping) {
        renderPager();
      }
    });
    sitePagerObserver.observe(sitePager, {
      attributeFilter: ["class"],
      characterData: true,
      childList: true,
      subtree: true
    });
    // Sorting and filtering can change the questions but not the page numbers.
    const table = document.querySelector("#questions-table");
    if (table) {
      sitePagerObserver.observe(table, {
        attributeFilter: ["id"],
        childList: true,
        subtree: true
      });
    }
    renderPager();
  }

  function setQuestionStatuses(statuses) {
    questionStatuses = statuses || {};
    if (sitePager && !isJumping) {
      renderPager();
    }
  }

  chrome.storage.local
    .get({ [statusesStorageKey]: {} })
    .then((result) => {
      // A change event during the load is newer than this result.
      if (!questionStatuses) {
        setQuestionStatuses(result[statusesStorageKey]);
      }
    })
    .catch((error) => {
      console.error("Unable to load answered questions for the pager.", error);
    });
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local" && changes[statusesStorageKey]) {
      setQuestionStatuses(changes[statusesStorageKey].newValue);
    }
  });

  attachToSitePager();
  new MutationObserver(attachToSitePager).observe(document.body, {
    childList: true,
    subtree: true
  });

  return { findPage, goToPage };
})();

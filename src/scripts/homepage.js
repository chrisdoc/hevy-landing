const tabs = [...document.querySelectorAll('[role="tab"]')];
function selectTab(tab) {
  tabs.forEach((item) => {
    const active = item === tab;
    item.setAttribute("aria-selected", String(active));
    item.tabIndex = active ? 0 : -1;
    document.getElementById(item.getAttribute("aria-controls")).hidden =
      !active;
  });
}
tabs.forEach((tab, index) => {
  const panel = document.getElementById(tab.getAttribute("aria-controls"));
  panel.setAttribute("role", "tabpanel");
  panel.setAttribute("aria-labelledby", tab.id);
  panel.tabIndex = 0;
  tab.addEventListener("click", () => selectTab(tab));
  tab.addEventListener("keydown", (event) => {
    let next;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    if (event.key === "ArrowLeft")
      next = (index - 1 + tabs.length) % tabs.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = tabs.length - 1;
    if (next !== undefined) {
      event.preventDefault();
      selectTab(tabs[next]);
      tabs[next].focus();
    }
  });
});
const COPY_RESET_MS = 1800;
let statusFrame;
let statusAnnounceTimer;
let statusClearTimer;
let statusAnnouncementId = 0;

function announceCopyStatus(message) {
  const status = document.getElementById("copy-status");
  if (!status) return;

  const announcementId = ++statusAnnouncementId;
  if (statusFrame !== undefined && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(statusFrame);
    statusFrame = undefined;
  }
  clearTimeout(statusAnnounceTimer);
  statusAnnounceTimer = undefined;
  clearTimeout(statusClearTimer);
  statusClearTimer = undefined;
  status.textContent = "";

  const writeMessage = () => {
    if (announcementId !== statusAnnouncementId) return;
    statusFrame = undefined;
    statusAnnounceTimer = undefined;
    status.textContent = message;
    statusClearTimer = setTimeout(() => {
      if (announcementId !== statusAnnouncementId) return;
      status.textContent = "";
      statusClearTimer = undefined;
    }, COPY_RESET_MS);
  };

  if (typeof requestAnimationFrame === "function") {
    statusFrame = requestAnimationFrame(writeMessage);
  } else {
    statusAnnounceTimer = setTimeout(writeMessage, 0);
  }
}

function getCopyItemLabel(button, ariaLabel) {
  const explicitLabel = button.dataset?.copyLabel?.trim();
  if (explicitLabel) return explicitLabel;
  if (!ariaLabel) return "";

  const derived = ariaLabel
    .trim()
    .replace(/^copy\s+/i, "")
    .trim();
  if (!derived) return "";
  return derived.charAt(0).toUpperCase() + derived.slice(1);
}

document.querySelectorAll("[data-copy]").forEach((button) => {
  const initialNodes = button.childNodes
    ? Array.from(button.childNodes, (node) => node.cloneNode(true))
    : null;
  const initialText = button.textContent;
  const getLabelEl = () =>
    button.querySelector?.("[data-copy-label]") ?? button;
  const ariaLabel = button.getAttribute("aria-label");
  const copyItemLabel = getCopyItemLabel(button, ariaLabel);
  let resetTimer;

  function restoreButton() {
    if (initialNodes && typeof button.replaceChildren === "function") {
      button.replaceChildren(
        ...initialNodes.map((node) => node.cloneNode(true)),
      );
    } else {
      button.textContent = initialText;
    }
    if (ariaLabel) {
      button.setAttribute("aria-label", ariaLabel);
    }
  }

  function scheduleButtonReset() {
    clearTimeout(resetTimer);
    resetTimer = setTimeout(() => {
      restoreButton();
      resetTimer = undefined;
    }, COPY_RESET_MS);
  }

  button.addEventListener("click", async () => {
    clearTimeout(resetTimer);
    const target = document.getElementById(button.dataset.copy);
    try {
      await navigator.clipboard.writeText(target.textContent.trim());
      getLabelEl().textContent = "Copied!";
      button.removeAttribute("aria-label");
      announceCopyStatus(
        copyItemLabel
          ? `${copyItemLabel} copied to clipboard.`
          : "Copied to clipboard.",
      );
      scheduleButtonReset();
    } catch {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(target);
      selection.removeAllRanges();
      selection.addRange(range);
      getLabelEl().textContent = "Select & copy";
      button.removeAttribute("aria-label");
      announceCopyStatus(
        "Clipboard unavailable. Text selected; use your device’s copy command.",
      );
      scheduleButtonReset();
    }
  });
});

selectTab(tabs[0]);
document.querySelector(".tabs").hidden = false;
document.documentElement.classList.add("enhanced");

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
document.querySelectorAll("[data-copy]").forEach((button) => {
  const labelEl = button.querySelector?.("[data-copy-label]") ?? button;
  const label = labelEl.textContent;
  const ariaLabel = button.getAttribute("aria-label");
  let resetTimer;
  button.addEventListener("click", async () => {
    clearTimeout(resetTimer);
    const target = document.getElementById(button.dataset.copy);
    const status = document.getElementById("copy-status");
    try {
      await navigator.clipboard.writeText(target.textContent.trim());
      labelEl.textContent = "Copied!";
      button.removeAttribute("aria-label");
      status.textContent = "Copied to clipboard.";
      resetTimer = setTimeout(() => {
        labelEl.textContent = label;
        if (ariaLabel) {
          button.setAttribute("aria-label", ariaLabel);
        }
      }, 1800);
    } catch {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(target);
      selection.removeAllRanges();
      selection.addRange(range);
      status.textContent =
        "Clipboard unavailable. Text selected; use your device’s copy command.";
      labelEl.textContent = "Select & copy";
      button.removeAttribute("aria-label");
    }
  });
});

selectTab(tabs[0]);
document.querySelector(".tabs").hidden = false;
document.documentElement.classList.add("enhanced");

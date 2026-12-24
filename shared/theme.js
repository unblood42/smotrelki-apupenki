(() => {
  const key = "smotrelki-theme";
  const root = document.documentElement;
  let theme = "system";

  try {
    const saved = localStorage.getItem(key);
    if (saved === "light" || saved === "dark") theme = saved;
  } catch {
    // The system preference still works when storage is unavailable.
  }
  root.dataset.theme = theme;

  function syncThemeControls() {
    document.querySelectorAll("select[data-theme-control]").forEach((control) => {
      control.value = root.dataset.theme;
    });
    document.querySelectorAll("button[data-theme-choice]").forEach((choice) => {
      choice.setAttribute("aria-pressed", String(choice.dataset.themeChoice === root.dataset.theme));
    });
  }

  function applyTheme(selected, preview = false) {
    root.dataset.theme = selected;
    syncThemeControls();
    if (preview) return;
    try {
      localStorage.setItem(key, selected);
      document.dispatchEvent(new CustomEvent("theme-saved", { detail: selected }));
    } catch {
      // The selection applies to the current page.
    }
  }

  document.addEventListener("DOMContentLoaded", syncThemeControls);
  document.addEventListener("change", (event) => {
    if (event.target.matches("select[data-theme-control]")) applyTheme(event.target.value, true);
  });
  document.addEventListener("click", (event) => {
    const choice = event.target.closest("button[data-theme-choice]");
    if (choice) applyTheme(choice.dataset.themeChoice);
  });
})();

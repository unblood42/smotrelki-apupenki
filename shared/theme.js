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

  document.addEventListener("change", (event) => {
    if (event.target.id !== "theme-select") return;

    const selected = event.target.value;
    root.dataset.theme = selected;
    try {
      localStorage.setItem(key, selected);
    } catch {
      // The selection applies to the current page.
    }
  });
})();

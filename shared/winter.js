(() => {
  // "auto" — ежегодно с 1 декабря по 14 января, "off" — убрать весь сезонный интерфейс.
  const season = "auto";
  function inSeason(date) {
    return season === "auto" && (date.getMonth() === 11 ||
      (date.getMonth() === 0 && date.getDate() <= 14));
  }

  const key = "smotrelki-winter";
  const control = document.querySelector("[data-winter-control]");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let preferred = true;
  let enabled = false;
  try {
    preferred = localStorage.getItem(key) !== "off";
  } catch {
    // The switch still works for the current page.
  }
  // Initialise before the settings form takes its DOMContentLoaded snapshot.
  if (control) control.checked = preferred;

  const arms = [
    "M0 0V-11 M-3 -8L0 -5L3 -8 M-2 -10L0 -8L2 -10",
    "M0 0V-10 M0 -3L-2 -6L0 -11L2 -6Z M-4 -8L0 -5L4 -8",
    "M0 0V-11 M-3 -5L0 -3L3 -5 M-3 -9L0 -6L3 -9 M-1 -10H1",
  ];
  function crystal(arm) {
    const rays = Array.from({ length: 6 }, (_, i) =>
      `<path transform="rotate(${i * 60})" d="${arm}"/>`);
    return `<svg viewBox="-12 -12 24 24" fill="none" stroke="currentColor"
      stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${rays.join("")}</svg>`;
  }
  const shapes = arms.map(crystal);
  const random = (min, max) => min + Math.random() * (max - min);

  const frame = document.createElement("div");
  frame.className = "winter-frame";
  frame.setAttribute("aria-hidden", "true");
  const snow = frame.cloneNode();
  snow.className = "winter-snow";
  const lights = frame.cloneNode();
  lights.className = "winter-lights";

  function populate() {
    const count = Math.min(46, Math.max(7, Math.round(innerWidth * innerHeight / 41000)));
    while (snow.childElementCount > count) snow.lastElementChild.remove();
    while (snow.childElementCount < count) {
      const flake = document.createElement("span");
      const size = random(8, 18);
      const duration = random(18, 30) * 13 / size;
      flake.style.cssText = `
        left: ${random(0, 100)}%;
        width: ${size}px;
        --brightness: ${random(0.35, 0.79)};
        --drift: ${random(-30, 30)}px;
        --spin: ${random(-220, 220)}deg;
        --pulse: ${random(2.6, 6)}s;
        --duration: ${duration}s;
        --delay: ${-Math.random() * duration}s;`;
      flake.innerHTML = shapes[Math.floor(Math.random() * shapes.length)];
      snow.append(flake);
    }
  }

  function updateSnow() {
    if (enabled && !motion.matches) {
      populate();
      document.body.append(snow);
      window.addEventListener("resize", populate);
    } else {
      window.removeEventListener("resize", populate);
      snow.remove();
      snow.replaceChildren();
    }
  }

  const catalogHeading = document.querySelector(".catalog-section-home > .catalog-heading");
  const clock = document.createElement("section");
  clock.className = "winter-clock";
  let tick;

  function updateClock() {
    clearTimeout(tick);
    if (!catalogHeading || !enabled) {
      clock.remove();
      return;
    }
    if (!clock.isConnected) catalogHeading.append(clock);
    const now = new Date();
    if (now.getMonth() === 0) {
      clock.innerHTML = `<strong>С Новым ${now.getFullYear()} годом!</strong>`;
      return;
    }
    const target = new Date(now.getFullYear() + 1, 0, 1);
    if (!clock.querySelector("[role=timer]")) {
      clock.innerHTML = `<strong>До Нового года</strong>
        <div role="timer" aria-label="До полуночи 1 января по местному времени">
          ${["д", "ч", "м", "с"].map(unit =>
            `<span><b></b><b></b><small>${unit}</small></span>`).join("")}
        </div>`;
    }
    const seconds = Math.ceil((target - now) / 1000);
    const parts = [seconds / 86400, seconds / 3600 % 24, seconds / 60 % 60, seconds % 60];
    const digits = parts.map(value => String(Math.floor(value)).padStart(2, "0")).join("");
    clock.querySelectorAll("b").forEach((el, i) => {
      if (el.textContent !== digits[i]) el.textContent = digits[i];
    });
    tick = setTimeout(updateClock, 1000 - now.getMilliseconds());
  }

  function celebrate(event) {
    if (!enabled || motion.matches) return;
    const burst = document.createElement("div");
    burst.className = "winter-sparks";
    burst.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 38; i++) {
      const spark = document.createElement("i");
      const side = i % 2 ? 1 : -1;
      spark.style.cssText = `
        left: calc(50% + ${side} * min(31%, 110px));
        top: ${random(26, 69)}%;
        width: ${random(4, 12)}px;
        --travel: calc(${side} * min(${random(6, 15)}cqw, ${random(52, 174)}px));
        --y: ${random(-142, -38)}px;
        animation-duration: ${random(.86, 1.45)}s;
        animation-delay: ${random(.1, .4)}s;`;
      burst.append(spark);
    }
    event.target.append(burst);
    setTimeout(() => burst.remove(), 1900);
  }

  document.addEventListener("DOMContentLoaded", () => {
    const header = document.querySelector(".header");
    const menu = header.querySelector("#header-theme-options");
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "winter-toggle";
    toggle.setAttribute("role", "switch");
    toggle.setAttribute("aria-label", "Новогоднее оформление");
    toggle.innerHTML = shapes[0] + "<span>Новый год</span>";
    document.addEventListener("wheel-winner", celebrate);

    function render() {
      const available = inSeason(new Date());
      enabled = available && preferred;
      if (available && !toggle.isConnected) (menu || header).append(toggle);
      if (!available) toggle.remove();
      document.documentElement.classList.toggle("winter-on", enabled);
      toggle.setAttribute("aria-checked", String(enabled));
      if (control) {
        control.checked = preferred;
        control.closest("label").hidden = season === "off";
      }
      if (enabled) {
        if (!lights.isConnected) header.append(lights);
        if (!frame.isConnected) document.body.append(frame);
      } else {
        frame.remove();
        lights.remove();
      }
      updateSnow();
      updateClock();
    }

    toggle.addEventListener("click", () => {
      preferred = !preferred;
      render();
      const value = preferred ? "on" : "off";
      try {
        localStorage.setItem(key, value);
        document.dispatchEvent(new CustomEvent("winter-saved", { detail: value }));
      } catch {
        // Keep the preview when local storage is unavailable.
      }
    });
    control?.addEventListener("change", () => {
      preferred = control.checked;
      render();
    });
    motion.addEventListener("change", updateSnow);
    let midnight;
    function syncDate() {
      clearTimeout(midnight);
      const now = new Date();
      const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      midnight = setTimeout(syncDate, tomorrow - now);
      render();
    }
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) syncDate();
      else clearTimeout(tick);
    });
    syncDate();
  });
})();

// wheel.js

// ---------- Переключение исключения фильма ----------
function toggleExcluded(filmId) {
  const set = getExcluded();
  if (set.has(filmId)) {
    set.delete(filmId);
  } else {
    set.add(filmId);
  }
  updateWheelExclusions(set);
}

function updateWheelExclusions(set) {
  saveExcluded(set);
  excludedFilmIds = set;
  renderExcludedList();
  refreshWheel();
}

function getFranchiseFilmIds(collection, filmsById) {
  return collection.films.map((id) => filmsById.get(id)).filter((id) => id !== undefined);
}

function setFranchiseExcluded(collectionId, excluded) {
  const collection = wheelCollections?.find((entry) => entry.id === collectionId && entry.type === "franchise");
  if (!collection) return;
  const filmsById = new Map(allFilms.map((film) => [String(film.id), film.id]));
  const set = getExcluded();
  for (const id of getFranchiseFilmIds(collection, filmsById)) {
    if (excluded) set.add(id);
    else set.delete(id);
  }
  updateWheelExclusions(set);

  const targets = document.querySelectorAll(excluded
    ? "#excluded-list [data-restore-franchise]"
    : "#films-container details[data-collection-id] > summary");
  const next = Array.from(targets).find((target) =>
    (excluded ? target.dataset.restoreFranchise : target.parentElement.dataset.collectionId) === collectionId);
  next?.focus();
}

// ---------- Рендер доступных фильмов ----------
function renderAvailableFilms(pool = getActivePool()) {
  if (!wheelInitialized) return;
  const container = document.getElementById("films-container");
  if (!container) return;

  let available = pool;

  // Текстовый поиск
  if (availableSearchQuery.trim()) {
    available = available.filter((entry) => matchesSearch(entry, availableSearchQuery) ||
      entry.members?.some((film) => matchesSearch(film, availableSearchQuery)));
  }

  if (available.length === 0) {
    const msg = availableSearchQuery.trim()
      ? "По вашему запросу ничего не найдено"
      : "Нет доступных участников";
    container.innerHTML = `<p class="empty-message">${msg}</p>`;
    return;
  }

  const openCollections = new Set(Array.from(container.querySelectorAll("details[open][data-collection-id]"),
    (details) => details.dataset.collectionId));
  container.innerHTML = available.map((entry) => entry.collectionId
    ? createWheelCollectionCard(entry, openCollections.has(entry.collectionId))
    : createFilmCard(entry)).join("");
}

function createWheelCollectionCard(entry, expanded) {
  const title = escapeHtml(entry.title);
  const href = `collection.html?id=${encodeURIComponent(entry.collectionId)}`;
  return `
    <article class="film-card wheel-collection-card">
      <a class="film-poster" href="${href}" aria-label="${title}">
        ${entry.poster ? `<img src="${escapeHtml(entry.poster)}" alt="" loading="lazy">`
          : '<div class="poster-placeholder"><i class="fas fa-layer-group" aria-hidden="true"></i></div>'}
      </a>
      <div class="film-info">
        <span class="wheel-collection-type">${entry.collectionTypeLabel}</span>
        <h3 class="film-title"><a class="text-link" href="${href}">${title}</a></h3>
        <details class="wheel-collection-members" data-collection-id="${escapeHtml(entry.collectionId)}"${expanded ? " open" : ""}>
          <summary>${entry.memberCountLabel} в колесе</summary>
          ${entry.collectionType === "franchise" ? `
            <button type="button" class="theme-button theme-button--glass wheel-exclude-franchise"
              data-exclude-franchise="${escapeHtml(entry.collectionId)}">Исключить франшизу целиком</button>` : ""}
          <ul>${entry.members.map((film) => `
            <li><span>${escapeHtml(film.title)}</span>
              ${filmWatchStatus.button(film)}
              <button type="button" class="exclude-btn theme-button" data-film-id="${film.id}"
                aria-label="Исключить из колеса: ${escapeHtml(film.title)}">×</button></li>`).join("")}</ul>
        </details>
      </div>
    </article>`;
}

function createFilmCard(film) {
  const genresHtml = (film.genres || [])
    .map((genre) => `<span class="film-genre">${escapeHtml(genre)}</span>`)
    .join("");
  const durationText = film.duration || "—";
  const safeTitle = escapeHtml(film.title);
  const year = film.year;

  return `
    <div class="film-card" data-id="${film.id}">
        <div class="film-poster">
            ${film.poster ? `<img src="${escapeHtml(film.poster)}" alt="" loading="lazy">` : '<div class="poster-placeholder"><i class="fas fa-film" aria-hidden="true"></i></div>'}
        </div>
        <div class="film-info">
            <div class="film-header">
                <h3 class="film-title">${safeTitle}</h3>
                <span class="film-year film-genre">${year}</span>
            </div>
            <div class="film-genres">${genresHtml}</div>
            <div class="film-actions">
                <span class="film-duration film-rating"><i class="far fa-clock"></i> ${durationText}</span>
                ${filmWatchStatus.button(film)}
                <button type="button" class="exclude-btn theme-button" data-film-id="${film.id}" aria-label="Исключить из колеса: ${safeTitle}" title="Исключить из колеса">
                    <span aria-hidden="true">×</span>
                </button>
            </div>
        </div>
    </div>
    `;
}

// ---------- Рендер исключённых ----------
function renderExcludedList() {
  const container = document.getElementById("excluded-list");
  if (!container) return;

  if (excludedFilmIds.size === 0) {
    container.innerHTML =
      '<p class="empty-excluded">Нет исключённых фильмов</p>';
    return;
  }

  const filmsById = new Map(allFilms.map((film) => [String(film.id), film.id]));
  const franchiseButtons = (wheelCollections || []).map((collection) => {
    if (collection.type !== "franchise") return "";
    const ids = getFranchiseFilmIds(collection, filmsById);
    if (!ids.length || !ids.every((id) => excludedFilmIds.has(id))) return "";
    return `
      <button type="button" class="excluded-item excluded-franchise" data-restore-franchise="${escapeHtml(collection.id)}">
        <span><span class="excluded-title">${escapeHtml(collection.name)}</span>
          <span class="excluded-franchise-action">Вернуть франшизу целиком</span></span>
        <span class="return-icon" aria-hidden="true">↶</span>
      </button>`;
  }).join("");

  const filmButtons = allFilms.filter((film) => excludedFilmIds.has(film.id))
    .map(
      (film) => `
        <button type="button" class="excluded-item" data-id="${film.id}" title="Вернуть в колесо">
            <span class="excluded-title">${escapeHtml(film.title)} (${film.year})</span>
            <span class="return-icon" aria-hidden="true">↶</span>
        </button>
    `,
    )
    .join("");
  container.innerHTML = franchiseButtons + filmButtons;
}

// ---------- Утилита: перемешивание ----------
function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- Состояние пула ----------
const POOL_STORAGE_KEY = "spinPool";
const narrowWheel = window.matchMedia("(max-width: 600px)");
const POOL_MAX_SIZE = 50;

// Поиск в блоке «Доступные фильмы»
let availableSearchQuery = "";

let poolState = {
  mode: "all", // "all" | "custom"
  customIds: [],
  customCollectionIds: [],
};
let wheelCollections = null;
let wheelInitialized = false;
let wheelLoadFailed = false;

async function loadWheelCollections() {
  try {
    const snapshot = await firebase.database().ref("collections").once("value");
    const collections = [];
    snapshot.forEach((entry) => {
      const { name, type, films, iconUrl, coverUrl } = entry.val();
      if (type !== "franchise" && type !== "theme") return;
      collections.push({ id: entry.key, name, type, films: Object.keys(films || {}), coverUrl, iconUrl });
    });
    return collections;
  } catch (error) {
    console.warn("Не удалось загрузить коллекции для колеса:", error);
    return null;
  }
}

function loadPoolState() {
  try {
    const raw = localStorage.getItem(POOL_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && (parsed.mode === "all" || parsed.mode === "custom")) {
      poolState.mode = parsed.mode;
      poolState.customIds = Array.isArray(parsed.customIds)
        ? parsed.customIds
        : [];
      poolState.customCollectionIds = Array.isArray(parsed.customCollectionIds)
        ? parsed.customCollectionIds
        : [];
    }
  } catch (e) {
    warn("Не удалось загрузить пул:", e.message);
  }
}

function savePoolState() {
  try {
    localStorage.setItem(POOL_STORAGE_KEY, JSON.stringify(poolState));
  } catch (e) {
    warn("Не удалось сохранить пул:", e.message);
  }
}

function getAvailableWheelFilms() {
  return filteredFilms.filter((film) => !excludedFilmIds.has(film.id));
}

function getWheelCollectionEntries(available, franchisesOnly = false) {
  const filmsById = new Map(available.map((film) => [String(film.id), film]));
  return (wheelCollections || []).flatMap((collection) => {
    if (franchisesOnly && collection.type !== "franchise") return [];
    const members = collection.films.map((id) => filmsById.get(id)).filter(Boolean);
    if (!members.length) return [];
    const candidates = [...members].sort((a, b) => ((Number(b.year) || 0) - (Number(a.year) || 0)) || a.id - b.id);
    return [{
      collectionId: collection.id,
      collectionType: collection.type,
      collectionTypeLabel: collection.type === "franchise" ? "Франшиза" : "Тематическая подборка",
      title: collection.name,
      members,
      poster: collectionImageUrl(collection.coverUrl) ||
        normalizePosterUrl(candidates.find((film) => film.poster)?.poster) ||
        collectionImageUrl(collection.iconUrl),
      memberCountLabel: formatCollectionFilmCount(members),
    }];
  });
}

function poolEntryKey(entry) {
  return entry.collectionId ? `collection:${entry.collectionId}` : `film:${entry.id}`;
}

function storedPoolEntryKeys() {
  return [...poolState.customIds.map((id) => `film:${id}`),
    ...poolState.customCollectionIds.map((id) => `collection:${id}`)];
}

function getPoolChoices() {
  const available = getAvailableWheelFilms();
  return [...available, ...getWheelCollectionEntries(available)];
}

function getActivePool() {
  if (poolState.mode === "custom") {
    const selected = new Set(storedPoolEntryKeys());
    return getPoolChoices().filter((entry) => selected.has(poolEntryKey(entry)));
  }
  if (!wheelCollections) return [];
  const available = getAvailableWheelFilms();
  const franchises = getWheelCollectionEntries(available, true);
  const represented = new Set(franchises.flatMap((entry) => entry.members.map((film) => film.id)));
  return [...available.filter((film) => !represented.has(film.id)), ...franchises];
}

// ---------- Обновление UI пула ----------
function renderPoolControls(pool = getActivePool()) {
  const selectedCount = storedPoolEntryKeys().length;
  const tabs = document.querySelectorAll(".wheel-pool-tab");
  tabs.forEach((tab) => {
    const selected = tab.dataset.mode === poolState.mode;
    tab.classList.toggle("active", selected);
    tab.setAttribute("aria-pressed", String(selected));
  });

  const countEl = document.getElementById("wheel-pool-count");
  if (countEl) {
    if (poolState.mode === "custom" && selectedCount > 0) {
      countEl.textContent = ` (${selectedCount})`;
      countEl.style.display = "inline";
    } else {
      countEl.textContent = "";
      countEl.style.display = "none";
    }
  }

  const editBtn = document.getElementById("wheel-pool-edit");
  if (editBtn) {
    editBtn.style.display =
      poolState.mode === "custom" ? "inline-flex" : "none";
  }

  const statusEl = document.getElementById("wheel-pool-status");
  if (statusEl) {
    if (!wheelCollections && poolState.mode === "all") {
      statusEl.textContent = "Не удалось загрузить франшизы. Обновите страницу или соберите свой пул.";
      return;
    }
    const total = pool.length;
    const viz = total <= MAX_RING_CARDS ? "колесо" : "рулетка";

    if (poolState.mode === "custom") {
      const lost = selectedCount > total ? ` · недоступно: ${selectedCount - total}` : "";
      statusEl.textContent = `Пул: ${total} · источник: свой список · визуализация: ${viz}${lost}`;
    } else {
      const excludedCount = filteredFilms.length - getAvailableWheelFilms().length;
      const ex = excludedCount > 0 ? ` · исключено: ${excludedCount}` : "";
      statusEl.textContent = `Пул: ${total} · источник: фильмы и франшизы · визуализация: ${viz}${ex}`;
    }
  }
}

// ---------- Модалка пула ----------
let poolModalSelection = new Set();

function openPoolModal() {
  const modal = document.getElementById("pool-modal");
  if (!modal) return;

  poolModalSelection = new Set(storedPoolEntryKeys());

  const searchInput = document.getElementById("pool-search-input");
  if (searchInput) searchInput.value = "";

  document.getElementById("pool-only-selected")?.setAttribute("aria-pressed", "false");

  renderPoolModalList();
  updatePoolModalCounter();

  modal.style.display = "flex";
  (narrowWheel.matches ? modal : searchInput)?.focus();
}

function closePoolModal() {
  const modal = document.getElementById("pool-modal");
  if (modal) modal.style.display = "none";
}

function renderPoolModalList() {
  const container = document.getElementById("pool-modal-list");
  const searchInput = document.getElementById("pool-search-input");
  if (!container) return;

  for (const id of ["pool-random-btn", "pool-clear-btn", "pool-save-btn"]) {
    document.getElementById(id).disabled = !wheelInitialized;
  }
  if (!wheelInitialized) {
    const message = document.createElement("p");
    message.className = "pool-modal-empty";
    message.setAttribute("role", "status");
    message.textContent = wheelLoadFailed
      ? "Не удалось загрузить фильмы. Обновите страницу."
      : "Загружаем участников…";
    container.replaceChildren(message);
    return;
  }

  const query = (searchInput?.value || "").trim().toLowerCase();
  const onlySelected = document.getElementById("pool-only-selected")?.getAttribute("aria-pressed") === "true";

  let available = getPoolChoices();

  if (onlySelected) {
    available = available.filter((entry) => poolModalSelection.has(poolEntryKey(entry)));
  }

  if (query) {
    available = available.filter((f) => matchesSearch(f, query));
  }

  if (available.length === 0) {
    container.innerHTML = `
      <p class="pool-modal-empty">
        ${onlySelected ? "Ничего не выбрано." : "Ничего не найдено."}
      </p>
    `;
    return;
  }

  container.innerHTML = available
    .map((entry) => {
      const key = poolEntryKey(entry);
      const checked = poolModalSelection.has(key);
      const isMaxed = !checked && poolModalSelection.size >= POOL_MAX_SIZE;
      const disabled = isMaxed ? "disabled" : "";
      const posterUrl = entry.poster
        ? `<img src="${escapeHtml(entry.poster)}" alt="" loading="lazy">`
        : `<div class="pool-modal-poster-ph"><i class="fas ${entry.collectionId ? "fa-layer-group" : "fa-film"}" aria-hidden="true"></i></div>`;
      const detail = entry.collectionId
        ? `${entry.collectionTypeLabel} · ${entry.memberCountLabel}`
        : String(entry.year || "—");

      return `
        <label class="pool-modal-item ${checked ? "checked" : ""} ${isMaxed ? "disabled" : ""}">
          <input type="checkbox" data-entry-key="${escapeHtml(key)}" ${checked ? "checked" : ""} ${disabled}>
          <div class="pool-modal-poster">${posterUrl}</div>
          <div class="pool-modal-info">
            <div class="pool-modal-title">${escapeHtml(entry.title)}</div>
            <div class="pool-modal-year">${escapeHtml(detail)}</div>
          </div>
        </label>
      `;
    })
    .join("");

  container.querySelectorAll("input[type='checkbox']").forEach((cb) => {
    cb.addEventListener("change", (e) => {
      const key = e.currentTarget.dataset.entryKey;
      if (e.target.checked) {
        if (poolModalSelection.size >= POOL_MAX_SIZE) {
          e.target.checked = false;
          alert(`Максимум ${POOL_MAX_SIZE} позиций в пуле`);
          return;
        }
        poolModalSelection.add(key);
      } else {
        poolModalSelection.delete(key);
      }
      updatePoolModalCounter();
      renderPoolModalList();
      Array.from(container.querySelectorAll("input")).find((input) => input.dataset.entryKey === key)?.focus();
    });
  });
}

function updatePoolModalCounter() {
  const counterEl = document.getElementById("pool-selected-count");
  if (counterEl) counterEl.textContent = poolModalSelection.size;
}

function poolModalSave() {
  if (poolModalSelection.size === 0) {
    if (confirm("Пул пустой. Переключиться на режим «Фильмы и франшизы»?")) {
      poolState.mode = "all";
      poolState.customIds = [];
      poolState.customCollectionIds = [];
      savePoolState();
      closePoolModal();
      refreshWheel();
    }
    return;
  }

  poolState.mode = "custom";
  const keys = [...poolModalSelection];
  poolState.customIds = keys.filter((key) => key.startsWith("film:")).map((key) => Number(key.slice(5)));
  poolState.customCollectionIds = keys.filter((key) => key.startsWith("collection:")).map((key) => key.slice(11));
  savePoolState();
  closePoolModal();
  refreshWheel();
}

function poolModalClear() {
  if (poolModalSelection.size === 0) return;
  if (!confirm("Снять выделение со всех позиций?")) return;
  poolModalSelection.clear();
  updatePoolModalCounter();
  renderPoolModalList();
}

function poolModalRandom() {
  const maxAvailable = getPoolChoices();
  if (maxAvailable.length === 0) {
    alert("Нет доступных участников");
    return;
  }

  const input = prompt(
    `Сколько позиций случайно выбрать? (1–${POOL_MAX_SIZE})`,
    "12",
  );
  if (input === null) return;
  const n = parseInt(input, 10);
  if (isNaN(n) || n < 1 || n > POOL_MAX_SIZE) {
    alert(`Введите число от 1 до ${POOL_MAX_SIZE}`);
    return;
  }

  const shuffled = shuffleArray(maxAvailable);
  const picked = shuffled.slice(0, Math.min(n, maxAvailable.length));

  poolModalSelection = new Set(picked.map(poolEntryKey));
  updatePoolModalCounter();
  renderPoolModalList();
}

// ---------- Состояние колеса ----------
let currentRotation = 0;
let wheelPool = [];
let wheelMode = null; // "ring" | "reel"
let isSpinning = false;
let spinTimeouts = []; // активные setTimeout от спина — чтобы отменить их при прерывании
const MAX_RING_CARDS = 12;

function renderWheelEntryBadge(entry) {
  return entry.collectionId
    ? `<span class="wheel-entry-badge" title="${escapeHtml(entry.title)}">${escapeHtml(entry.title)}</span>`
    : "";
}

// ==================== КОЛЬЦО ====================
function renderRingInto(container, pool) {
  const ringContainer = document.getElementById("wheel-ring-container");
  const reelContainer = document.getElementById("wheel-reel-container");
  const ring = document.getElementById("wheel-ring");
  const loading = document.getElementById("wheel-ring-loading");
  if (!ring || !ringContainer) return;

  ringContainer.style.display = "block";
  if (reelContainer) reelContainer.style.display = "none";

  if (!pool || pool.length === 0) {
    wheelPool = [];
    ring.innerHTML = "";
    if (loading) {
      loading.style.display = "flex";
      loading.innerHTML = `
        <i class="fas fa-exclamation-circle" style="font-size:2rem;"></i>
        <span>Нет доступных участников</span>
      `;
    }
    return;
  }

  if (loading) loading.style.display = "none";

  wheelMode = "ring";
  wheelPool = [...pool];

  const N = pool.length;
  const angleStep = 360 / N;

  const size = ringContainer.offsetWidth;
  const cardW = Math.min(90, Math.floor(size * Math.min(0.23, 1.86 / N)));
  const cardH = Math.round(cardW * 1.5);
  const radius = (size - cardH) / 2 - 14;

  ring.innerHTML = "";
  ring.style.transition = "none";

  currentRotation = Math.random() * 360;
  ring.style.transform = `rotate(${currentRotation}deg)`;

  pool.forEach((film, i) => {
    const angle = i * angleStep;
    const card = document.createElement("div");
    card.className = "wheel-ring-card";
    card.dataset.index = i;
    card.style.width = cardW + "px";
    card.style.height = cardH + "px";
    card.style.marginLeft = -(cardW / 2) + "px";
    card.style.marginTop = -(cardH / 2) + "px";
    card.style.transform = `rotate(${angle}deg) translateY(-${radius}px)`;

    if (film.poster) {
      const img = document.createElement("img");
      img.src = film.poster;
      img.alt = film.title;
      img.style.width = cardW + "px";
      img.style.height = cardH + "px";
      card.appendChild(img);
    } else {
      const ph = document.createElement("div");
      ph.className = "wheel-ring-card-placeholder";
      ph.style.width = cardW + "px";
      ph.style.height = cardH + "px";
      ph.innerHTML = `<i class="fas ${film.collectionId ? "fa-layer-group" : "fa-film"}" aria-hidden="true"></i>`;
      card.appendChild(ph);
    }

    card.insertAdjacentHTML("beforeend", renderWheelEntryBadge(film));
    ring.appendChild(card);
  });
}

let clickFrame;
const spinEasing = "cubic-bezier(0.12, 0.62, 0.28, 1)";

function trackCardCrossings(element, start, end, lastCard) {
  const clicks = window.spinClicks;
  if (!clicks?.enabled) return;
  const transition = element.getAnimations().find((animation) => animation.transitionProperty === "transform");
  if (!transition) return;
  // Use the browser's easing with the actual transition clock, including full turns.
  const timing = new KeyframeEffect(null, [], {
    duration: transition.effect.getTiming().duration,
    easing: spinEasing,
    fill: "both",
  });
  const clock = new Animation(timing);
  const direction = Math.sign(end - start);
  let previous = Math.floor(direction * start + 1e-6);
  const isReel = element.id === "wheel-reel";
  let nextTick = 0;
  function tick() {
    if (!isSpinning || transition.playState === "idle") return;
    clock.currentTime = transition.currentTime ?? 0;
    const progress = timing.getComputedTiming().progress;
    const position = start + progress * (end - start);
    const current = Math.floor(Math.min(direction * position, direction * lastCard) + 1e-6);
    const crossed = current - previous;
    if (isReel) {
      // Merge dense bursts while the reel is fast. Always mark the winning card.
      const now = performance.now();
      if (crossed > 0 && (now >= nextTick || current === direction * lastCard)) {
        clicks.play(0, 1);
        nextTick = now + 42 + Math.random() * 12;
      }
    } else {
      for (let i = 0; i < crossed; i++) clicks.play(i * 0.012 / crossed, crossed);
    }
    previous = current;
    if (transition.playState !== "finished" && current < direction * lastCard) {
      clickFrame = requestAnimationFrame(tick);
    }
  }
  clickFrame = requestAnimationFrame(tick);
}

function spinRing() {
  const ring = document.getElementById("wheel-ring");
  if (!ring) return;

  const N = wheelPool.length;
  const angleStep = 360 / N;
  const winnerIndex = Math.floor(Math.random() * N);
  const winner = wheelPool[winnerIndex];

  const durationSec = getSpinDurationSeconds();
  const fullRotations = Math.max(2, Math.round(2 + durationSec * 1.4));

  const currentMod = ((currentRotation % 360) + 360) % 360;
  const targetMod = (((360 - winnerIndex * angleStep) % 360) + 360) % 360;

  let delta = targetMod - currentMod;
  if (delta < 0) delta += 360;
  delta += 360 * fullRotations;

  const overshoot = 4;
  const overshootRotation = currentRotation + delta + overshoot;
  const finalRotation = currentRotation + delta;
  currentRotation = finalRotation;

  ring.style.transition = `transform ${durationSec}s ${spinEasing}`;
  ring.style.transform = `rotate(${overshootRotation}deg)`;
  trackCardCrossings(ring, (finalRotation - delta) / angleStep, overshootRotation / angleStep,
    Math.round(finalRotation / angleStep));

  const t1 = setTimeout(
    () => {
      ring.style.transition = `transform 0.35s cubic-bezier(0.34, 1.56, 0.64, 1)`;
      ring.style.transform = `rotate(${finalRotation}deg)`;

      const t2 = setTimeout(() => {
        const winnerCard = ring.querySelector(
          `.wheel-ring-card[data-index="${winnerIndex}"]`,
        );
        if (winnerCard) winnerCard.classList.add("winner");
        finishSpin(winner);
      }, 350);
      spinTimeouts.push(t2);
    },
    Math.round(durationSec * 1000) + 50,
  );
  spinTimeouts.push(t1);
}

// ==================== РУЛЕТКА ====================
function renderReelInto(container, pool) {
  const ringContainer = document.getElementById("wheel-ring-container");
  const reelContainer = document.getElementById("wheel-reel-container");
  const reel = document.getElementById("wheel-reel");
  if (!reel || !reelContainer) return;

  if (ringContainer) ringContainer.style.display = "none";
  reelContainer.style.display = "block";

  wheelMode = "reel";
  wheelPool = [...pool];

  const cardW = 110;
  const cardH = 165;
  const K = 3;
  const fullArray = [];
  for (let i = 0; i < K; i++) fullArray.push(...pool);

  reel.style.transition = "none";
  reel.style.transform = "translateX(0) translateY(-50%)";

  reel.innerHTML = fullArray
    .map((film) => {
      const posterHtml = film.poster
        ? `<img src="${escapeHtml(film.poster)}" alt="${escapeHtml(film.title)}">`
        : `<div class="wheel-reel-poster-ph"><i class="fas ${film.collectionId ? "fa-layer-group" : "fa-film"}" aria-hidden="true"></i></div>`;
      return `<div class="wheel-reel-card" style="width:${cardW}px;height:${cardH}px;">${posterHtml}${renderWheelEntryBadge(film)}</div>`;
    })
    .join("");

}

function spinReel() {
  const reel = document.getElementById("wheel-reel");
  const reelContainer = document.getElementById("wheel-reel-container");
  if (!reel || !reelContainer) return;

  const poolLength = wheelPool.length;
  const winnerIndex = Math.floor(Math.random() * poolLength);
  const winner = wheelPool[winnerIndex];

  const repeatIdx = 1;
  const winnerFullIdx = repeatIdx * poolLength + winnerIndex;
  const winnerCard = reel.children[winnerFullIdx];

  reel.style.transition = "none";
  reel.style.transform = "translateX(0) translateY(-50%)";

  const durationSec = getSpinDurationSeconds();
  const targetX = reelContainer.clientWidth / 2 - (winnerCard.offsetLeft + winnerCard.offsetWidth / 2);

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (!isSpinning) return;
      reel.style.transition = `transform ${durationSec}s ${spinEasing}`;
      reel.style.transform = `translateX(${targetX}px) translateY(-50%)`;
      const pitch = reel.children[1].offsetLeft - reel.children[0].offsetLeft;
      if (pitch > 0) trackCardCrossings(reel, winnerFullIdx + targetX / pitch, winnerFullIdx, winnerFullIdx);

      const t = setTimeout(
        () => {
          winnerCard.classList.add("winner");
          finishSpin(winner);
        },
        Math.round(durationSec * 1000) + 50,
      );
      spinTimeouts.push(t);
    });
  });
}

// ==================== ОБЩЕЕ ====================
function renderWheelStage(pool = getActivePool()) {
  const stage = document.getElementById("wheel-stage");
  if (!stage) return;

  if (pool.length === 0) {
    wheelMode = null;
    wheelPool = [];
    const ringContainer = document.getElementById("wheel-ring-container");
    const reelContainer = document.getElementById("wheel-reel-container");
    if (ringContainer) ringContainer.style.display = "none";
    if (reelContainer) reelContainer.style.display = "none";
    return;
  }

  if (pool.length <= MAX_RING_CARDS) {
    renderRingInto(stage, pool);
  } else {
    renderReelInto(stage, pool);
  }
}

function finishSpin(winner) {
  cancelAnimationFrame(clickFrame);
  isSpinning = false;

  const resultEl = document.getElementById("wheel-result");
  if (resultEl) {
    const film = winner.collectionId ? winner : allFilms.find((item) => item.id === winner.id) || winner;
    const href = winner.collectionId
      ? `collection.html?id=${encodeURIComponent(winner.collectionId)}`
      : `film.html?id=${encodeURIComponent(film.id)}`;
    const caption = winner.collectionId
      ? (winner.collectionType === "franchise" ? "Выпала франшиза" : "Выпала подборка")
      : "Выпал фильм";
    const posterHtml = film.poster
      ? `<img src="${escapeHtml(film.poster)}" alt="">`
      : `<div class="wheel-result-poster-ph"><i class="fas ${winner.collectionId ? "fa-layer-group" : "fa-film"}" aria-hidden="true"></i></div>`;
    const runtime = Number(film.durationMinutes);
    const savedDuration = String(film.duration || "").trim();
    const duration = savedDuration && savedDuration !== "—"
      ? savedDuration
      : Number.isFinite(runtime) && runtime > 0
        ? `${runtime} мин`
        : "";

    resultEl.inert = false;
    resultEl.innerHTML = `
      <a class="wheel-result-card" href="${href}" draggable="false">
        <div class="wheel-result-caption">${caption}</div>
        <div class="wheel-result-poster">${posterHtml}</div>
        <div class="wheel-result-text">
          <div class="wheel-result-name">${escapeHtml(film.title)}</div>
          <div class="wheel-result-meta">
            <span class="wheel-result-year">${escapeHtml(winner.memberCountLabel || String(film.year || "—"))}</span>
            ${duration ? `<span class="wheel-result-duration">${escapeHtml(duration)}</span>` : ""}
          </div>
        </div>
        <span class="wheel-result-arrow" aria-hidden="true">→</span>
      </a>
    `;
    resultEl.classList.add("is-visible");
    resultEl.dispatchEvent(new CustomEvent("wheel-winner", { bubbles: true }));
    scrollToWheelWinner(resultEl);
  }

  const spinBtn = document.getElementById("spin-button");
  if (spinBtn) {
    spinBtn.disabled = false;
    spinBtn.innerHTML = '<i class="fas fa-dice"></i> Крутить ещё раз';
  }
}

function scrollToWheelWinner(resultEl) {
  const viewport = window.visualViewport;
  const viewportTop = viewport?.offsetTop || 0;
  const headerBottom = document.getElementById("main-header")?.getBoundingClientRect().bottom || 0;
  const visibleTop = Math.max(viewportTop, headerBottom) + 12;
  const visibleBottom = viewportTop + (viewport?.height || window.innerHeight) - 12;
  const result = resultEl.getBoundingClientRect();
  const targetTop = visibleTop + Math.max(0, (visibleBottom - visibleTop - result.height) / 2);

  window.scrollTo({
    top: window.scrollY + result.top - targetTop,
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
  });
}

function spinWheel() {
  if (isSpinning) return;
  if (!wheelPool || wheelPool.length === 0) return;
  if (!allFilms || allFilms.length === 0) return;

  isSpinning = true;
  window.spinClicks?.prepare();
  resetWheelResult({ keepLayout: true });

  const spinBtn = document.getElementById("spin-button");
  if (spinBtn) {
    spinBtn.disabled = true;
    spinBtn.innerHTML = '<i class="fas fa-sync-alt fa-spin"></i> Крутим...';
  }

  if (wheelMode === "ring") {
    spinRing();
  } else if (wheelMode === "reel") {
    spinReel();
  } else {
    isSpinning = false;
    if (spinBtn) {
      spinBtn.disabled = false;
      spinBtn.innerHTML = '<i class="fas fa-sync-alt"></i> Крутить!';
    }
  }
}

function resetWheelResult({ keepLayout = false } = {}) {
  const resultEl = document.getElementById("wheel-result");
  if (resultEl) {
    resultEl.classList.remove("is-visible");
    resultEl.inert = true;
    if (!keepLayout) resultEl.innerHTML = "";
  }

  const ring = document.getElementById("wheel-ring");
  if (ring) {
    ring
      .querySelectorAll(".wheel-ring-card.winner")
      .forEach((c) => c.classList.remove("winner"));
  }

  const reel = document.getElementById("wheel-reel");
  if (reel) {
    reel
      .querySelectorAll(".wheel-reel-card.winner")
      .forEach((c) => c.classList.remove("winner"));
  }
}

// ---------- Отмена активного спина ----------
// Останавливает все setTimeout, гасит transition на элементе
// и сбрасывает флаг isSpinning. Используется, когда пользователь
// меняет пул прямо во время вращения.
function cancelSpin() {
  cancelAnimationFrame(clickFrame);
  window.spinClicks?.stop();
  spinTimeouts.forEach((id) => clearTimeout(id));
  spinTimeouts = [];

  if (!isSpinning) return;
  isSpinning = false;

  const ring = document.getElementById("wheel-ring");
  if (ring) ring.style.transition = "none";

  const reel = document.getElementById("wheel-reel");
  if (reel) reel.style.transition = "none";
}

function setWheelReady() {
  const spinBtn = document.getElementById("spin-button");
  if (!spinBtn) return;
  spinBtn.disabled = wheelPool.length === 0;
  spinBtn.innerHTML = wheelPool.length ? '<i class="fas fa-sync-alt"></i> Крутить!' : "Нет участников";
}

function refreshOpenPool() {
  if (document.getElementById("pool-modal").style.display !== "flex") return;
  const focusedKey = document.activeElement?.dataset.entryKey;
  renderPoolModalList();
  if (focusedKey) {
    document.querySelector(`#pool-modal-list [data-entry-key="${CSS.escape(focusedKey)}"]`)?.focus({ preventScroll: true });
  }
}

function refreshWheel() {
  if (!wheelInitialized) return;
  cancelSpin();
  resetWheelResult();
  const pool = getActivePool();
  renderWheelStage(pool);
  renderPoolControls(pool);
  renderAvailableFilms(pool);
  refreshOpenPool();
  setWheelReady();
}

// ---------- Настройка длительности ----------
const SPIN_DURATION_STORAGE_KEY = "spinDuration";
const SPIN_DURATION_MIN = 0.5;
const SPIN_DURATION_MAX = 15;

function loadSpinDuration() {
  const minInput = document.getElementById("spin-duration-min");
  const maxInput = document.getElementById("spin-duration-max");
  const randomCb = document.getElementById("spin-duration-random");
  if (!minInput || !maxInput || !randomCb) return;

  try {
    const stored = JSON.parse(
      localStorage.getItem(SPIN_DURATION_STORAGE_KEY) || "{}",
    );

    if (typeof stored.min === "number") minInput.value = stored.min;
    if (typeof stored.max === "number") maxInput.value = stored.max;
    randomCb.checked = !!stored.random;

    applySpinDurationView();
  } catch (e) {
    /* ignore */
  }
}

function applySpinDurationView() {
  const randomCb = document.getElementById("spin-duration-random");
  const maxInput = document.getElementById("spin-duration-max");
  const sep = document.getElementById("spin-duration-sep");
  if (!randomCb || !maxInput || !sep) return;

  const isRandom = randomCb.checked;
  maxInput.style.display = isRandom ? "inline-block" : "none";
  sep.style.display = isRandom ? "inline" : "none";
}

function saveSpinDuration() {
  const minInput = document.getElementById("spin-duration-min");
  const maxInput = document.getElementById("spin-duration-max");
  const randomCb = document.getElementById("spin-duration-random");
  if (!minInput || !maxInput || !randomCb) return;

  const min = parseFloat(minInput.value);
  const max = parseFloat(maxInput.value);
  try {
    localStorage.setItem(
      SPIN_DURATION_STORAGE_KEY,
      JSON.stringify({ min, max, random: randomCb.checked }),
    );
  } catch (e) {
    /* ignore */
  }
}

function getSpinDurationSeconds() {
  const minInput = document.getElementById("spin-duration-min");
  const maxInput = document.getElementById("spin-duration-max");
  const randomCb = document.getElementById("spin-duration-random");
  if (!minInput || !maxInput || !randomCb) return 2;

  const isRandom = randomCb.checked;

  let min = parseFloat(minInput.value);
  let max = isRandom ? parseFloat(maxInput.value) : min;

  if (isNaN(min)) min = 2;
  if (isNaN(max)) max = min;

  min = Math.max(SPIN_DURATION_MIN, Math.min(SPIN_DURATION_MAX, min));
  max = Math.max(SPIN_DURATION_MIN, Math.min(SPIN_DURATION_MAX, max));

  if (min > max) [min, max] = [max, min];

  return min === max ? min : min + Math.random() * (max - min);
}

// ---------- Инициализация ----------
document.addEventListener("DOMContentLoaded", function () {
  const wheelSettings = document.querySelector(".wheel-settings");
  const filters = document.querySelector(".wheel-page .filters");
  const wheelContainer = document.querySelector(".wheel-container");
  const spinDuration = document.querySelector(".spin-duration-settings");

  function placeWheelSettings() {
    if (narrowWheel.matches) {
      wheelSettings.hidden = false;
      wheelSettings.append(filters, spinDuration);
    } else {
      wheelContainer.before(filters);
      wheelSettings.before(spinDuration);
      wheelSettings.hidden = true;
    }
  }

  if (narrowWheel.matches) placeWheelSettings();
  narrowWheel.addEventListener("change", placeWheelSettings);

  filterStateKey = "wheelFilterState";
  loadFilterState();
  loadPoolState();
  const filmsContainer = document.getElementById("films-container");
  const stageSkeleton = document.getElementById("wheel-stage-skeleton");
  renderSkeletons(filmsContainer, 5);
  window.addEventListener("user-filters-updated", () => {
    if (!wheelInitialized) return;
    renderExcludedList();
    updateFilteredFilms(refreshWheel);
  });
  Promise.all([loadAllFilmsFromFirebase(), loadWheelCollections()])
    .then(([films, collections]) => {
      allFilms = films;
      wheelCollections = collections;
      allFilms.forEach((film, index) => {
        if (film.id === undefined) film.id = index;
      });

      excludedFilmIds = getExcluded();

      if (typeof window.onFilmsLoaded === "function") {
        window.onFilmsLoaded();
      }

      populateGenreList();
      syncGenreCheckboxes();

      renderExcludedList();
      wheelInitialized = true;
      updateFilteredFilms(refreshWheel);

      // Настройка длительности
      loadSpinDuration();
      const durMinInput = document.getElementById("spin-duration-min");
      const durMaxInput = document.getElementById("spin-duration-max");
      const durRandomCb = document.getElementById("spin-duration-random");
      if (durMinInput) durMinInput.addEventListener("change", saveSpinDuration);
      if (durMaxInput) durMaxInput.addEventListener("change", saveSpinDuration);
      if (durRandomCb) {
        durRandomCb.addEventListener("change", () => {
          applySpinDurationView();
          saveSpinDuration();
        });
      }

      document.addEventListener("click", (e) => {
        const exclude = e.target.closest("#films-container [data-exclude-franchise]");
        const restore = e.target.closest("#excluded-list [data-restore-franchise]");
        const film = e.target.closest("#films-container .exclude-btn, #excluded-list .excluded-item[data-id]");
        if (exclude) setFranchiseExcluded(exclude.dataset.excludeFranchise, true);
        else if (restore) setFranchiseExcluded(restore.dataset.restoreFranchise, false);
        else if (film) toggleExcluded(Number(film.dataset.filmId ?? film.dataset.id));
      });

      enrichFilmsProgressively(films, (updated) => {
        allFilms = updated;
        updateFilteredFilms(() => {
          const pool = getActivePool();
          renderAvailableFilms(pool);
          refreshOpenPool();
          if (!isSpinning && !document.getElementById("wheel-result")?.classList.contains("is-visible")) {
            renderWheelStage(pool);
            renderPoolControls(pool);
            setWheelReady();
          }
        });
        renderExcludedList();
      });
    })
    .catch((error) => {
      wheelInitialized = false;
      wheelLoadFailed = true;
      refreshOpenPool();
      console.error("Ошибка загрузки фильмов:", error);
      const status = document.getElementById("wheel-pool-status");
      status.textContent = "Не удалось загрузить фильмы. Попробуйте обновить страницу.";
      status.classList.add("wheel-load-error");
      filmsContainer.replaceChildren();
    })
    .finally(() => {
      stageSkeleton.hidden = true;
      filmsContainer.removeAttribute("aria-busy");
    });

  // ---------- Фильтры ----------
  const yearFromInput = document.getElementById("year-from");
  const yearToInput = document.getElementById("year-to");
  const minDurInput = document.getElementById("duration-min");
  const maxDurInput = document.getElementById("duration-max");
  const favoritesBtn = document.getElementById("favorites-filter");
  yearFromInput.value = yearFrom;
  yearToInput.value = yearTo;
  favoritesBtn.setAttribute("aria-pressed", String(showOnlyFavorites));

  document.getElementById("wheel-ranges").addEventListener("submit", (event) => {
    event.preventDefault();
    yearFrom = yearFromInput.value;
    yearTo = yearToInput.value;
    const min = minDurInput.valueAsNumber || 0;
    const max = maxDurInput.valueAsNumber || 0;
    durationFilter = min || max ? { min, max: max || Infinity } : null;
    saveFilterState();
    updateFilteredFilms(refreshWheel);
  });

  favoritesBtn.addEventListener("click", () => {
    showOnlyFavorites = !showOnlyFavorites;
    favoritesBtn.setAttribute("aria-pressed", String(showOnlyFavorites));
    saveFilterState();
    updateFilteredFilms(refreshWheel);
  });

  const genreFilterBtn = document.querySelector(".genre-filter-btn");
  const genreDropdown = document.querySelector(".genre-dropdown");
  if (genreFilterBtn && genreDropdown) {
    genreFilterBtn.addEventListener("click", () => {
      genreFilterBtn.setAttribute("aria-expanded", String(!genreDropdown.classList.toggle("hidden")));
    });
    document.addEventListener("click", (e) => {
      if (
        !genreFilterBtn.contains(e.target) &&
        !genreDropdown.contains(e.target)
      ) {
        genreDropdown.classList.add("hidden");
        genreFilterBtn.setAttribute("aria-expanded", "false");
      }
    });
  }

  const genreSearch = document.querySelector(".genre-search");
  if (genreSearch) {
    genreSearch.addEventListener("input", (e) => {
      filterGenreList(e.target.value);
    });
  }

  const genreClear = document.querySelector(".genre-clear");
  if (genreClear) {
    genreClear.addEventListener("click", () => {
      clearGenreFilter();
      updateFilteredFilms(refreshWheel);
    });
  }

  document.addEventListener("change", (e) => {
    if (e.target.closest(".genre-item input")) {
      setTimeout(() => {
        updateFilteredFilms(refreshWheel);
      }, 0);
    }
  });

  const resetBtn = document.getElementById("reset-filters");
  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      yearFrom = "";
      yearTo = "";
      if (yearFromInput) yearFromInput.value = "";
      if (yearToInput) yearToInput.value = "";
      if (minDurInput) minDurInput.value = "";
      if (maxDurInput) maxDurInput.value = "";
      durationFilter = null;
      showOnlyFavorites = false;
      favoritesBtn.setAttribute("aria-pressed", "false");
      activeGenres = [];
      syncGenreCheckboxes();
      saveFilterState();
      updateFilteredFilms(refreshWheel);
    });
  }

  // ---------- Поиск в блоке доступных фильмов ----------
  const availableSearchInput = document.getElementById(
    "available-search-input",
  );
  const availableSearchClear = document.getElementById(
    "available-search-clear",
  );
  if (availableSearchInput) {
    availableSearchInput.addEventListener("input", (e) => {
      availableSearchQuery = e.target.value;
      renderAvailableFilms();
    });
  }
  if (availableSearchClear) {
    availableSearchClear.addEventListener("click", () => {
      availableSearchQuery = "";
      if (availableSearchInput) availableSearchInput.value = "";
      renderAvailableFilms();
    });
  }

  const spinBtn = document.getElementById("spin-button");
  if (spinBtn) spinBtn.addEventListener("click", spinWheel);

  // ---------- Обработчики пула ----------
  document.querySelectorAll(".wheel-pool-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      const mode = tab.dataset.mode;
      if (mode === "all") {
        poolState.mode = "all";
        poolState.customIds = [];
        poolState.customCollectionIds = [];
        savePoolState();
        refreshWheel();
      } else if (mode === "custom") {
        openPoolModal();
      }
    });
  });

  const poolEditBtn = document.getElementById("wheel-pool-edit");
  if (poolEditBtn) {
    poolEditBtn.addEventListener("click", openPoolModal);
  }

  const poolSearchInput = document.getElementById("pool-search-input");
  if (poolSearchInput) {
    poolSearchInput.addEventListener("input", renderPoolModalList);
  }

  const poolOnlySelected = document.getElementById("pool-only-selected");
  if (poolOnlySelected) {
    poolOnlySelected.addEventListener("click", () => {
      const active = poolOnlySelected.getAttribute("aria-pressed") === "true";
      poolOnlySelected.setAttribute("aria-pressed", String(!active));
      renderPoolModalList();
    });
  }

  const poolRandomBtn = document.getElementById("pool-random-btn");
  if (poolRandomBtn) poolRandomBtn.addEventListener("click", poolModalRandom);

  const poolClearBtn = document.getElementById("pool-clear-btn");
  if (poolClearBtn) poolClearBtn.addEventListener("click", poolModalClear);

  const poolCancelBtn = document.getElementById("pool-cancel-btn");
  if (poolCancelBtn) poolCancelBtn.addEventListener("click", closePoolModal);

  const poolSaveBtn = document.getElementById("pool-save-btn");
  if (poolSaveBtn) poolSaveBtn.addEventListener("click", poolModalSave);

  const poolModal = document.getElementById("pool-modal");
  if (poolModal) {
    poolModal.addEventListener("click", (e) => {
      if (e.target.id === "pool-modal") closePoolModal();
    });
  }
});

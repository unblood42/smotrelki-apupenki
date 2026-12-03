// recent-reviews.js
// Блок «Свежие отзывы» на главной странице.
// Показывает последние записи из comments/.

const RECENT_LIMIT = 12;

let recentReviewsAll = [];
let recentReviewsStatus = null;
let recentReviewsLoading = true;
let recentReviewSkeletons = "";

// ---------- Рендер ----------
function renderRecentReviews() {
  const block = document.getElementById("recent-reviews");
  const track = document.getElementById("recent-reviews-track");
  if (!block || !track) return;
  block.setAttribute("aria-busy", String(recentReviewsLoading));
  track.classList.toggle("recent-reviews-status", Boolean(recentReviewsStatus));

  if (recentReviewsLoading) {
    block.style.display = "block";
    if (!track.querySelector(".recent-card-skeleton")) track.innerHTML = recentReviewSkeletons;
    return;
  }

  if (recentReviewsStatus) {
    block.style.display = "block";
    track.textContent = recentReviewsStatus;
    return;
  }

  if (recentReviewsAll.length === 0) {
    track.textContent = "";
    block.style.display = "none";
    return;
  }

  const items = recentReviewsAll.slice(0, RECENT_LIMIT);
  block.style.display = "block";

  track.innerHTML = items.map((item) => renderRecentCard(item)).join("");

}

function renderRecentCard(item) {
  const film = (allFilms || []).find((f) => f.id == item.filmId);

  const filmTitle = film ? film.title : `Фильм #${item.filmId}`;
  const filmYear = film && film.year ? film.year : "";
  const filmPoster = film && film.poster ? film.poster : "";

  const posterHtml = filmPoster
    ? `<img src="${escapeHtml(filmPoster)}" alt="" loading="lazy">`
    : `<div class="recent-card-poster-ph"><i class="fas fa-film"></i></div>`;

  const author = recentAuthorName(item);
  const initials = recentInitials(author);
  const dateStr = recentFormatDate(item.createdAt);

  // Плашка оценки (если есть)
  let ratingHtml = "";
  if (item.ratingSnapshot) {
    const pair = getScoreColor(item.ratingSnapshot.total);
    const breakdown = [
      `Сценарий: ${item.ratingSnapshot.s1}`,
      `Режиссура: ${item.ratingSnapshot.s2}`,
      `Визуал: ${item.ratingSnapshot.s3}`,
      `Актёры: ${item.ratingSnapshot.s4}`,
      `Жанр: ${item.ratingSnapshot.s5}`,
      `Впечатление: ${item.ratingSnapshot.m}`,
    ].join("\n");

    ratingHtml = `
      <div class="comment-rating-badge" title="${escapeHtml(breakdown)}">
        <span class="comment-rating-score"
          style="background-color: ${pair.bg}; border-color: ${pair.border}; color: ${pair.text};"
        >${item.ratingSnapshot.total}</span>
      </div>
    `;
  }

  // Текст (если есть)
  let textHtml = "";
  if (item.text) {
    textHtml = `<div class="recent-card-text">${escapeHtml(item.text)}</div>`;
  } else if (item.ratingSnapshot) {
    textHtml = `<div class="recent-card-text recent-card-text-muted">поставил оценку</div>`;
  }

  return `
    <a class="recent-card" draggable="false" href="film.html?id=${encodeURIComponent(item.filmId)}">
      <div class="recent-card-poster">${posterHtml}</div>
      <div class="recent-card-body">
        <div class="recent-card-film">
          <span class="recent-card-film-title">${escapeHtml(filmTitle)}</span>
          ${filmYear ? `<span class="recent-card-film-year">${escapeHtml(String(filmYear))}</span>` : ""}
          ${ratingHtml}
        </div>
        <div class="recent-card-author">
          <div class="recent-card-avatar">${escapeHtml(initials)}</div>
          <span>${escapeHtml(author)}</span>
          <span class="recent-card-date">${escapeHtml(dateStr)}</span>
        </div>
        ${textHtml}
      </div>
    </a>
  `;
}

// ---------- Утилиты ----------
function recentAuthorName(item) {
  if (item.uidEmail) {
    const at = item.uidEmail.indexOf("@");
    return at > 0 ? item.uidEmail.slice(0, at) : item.uidEmail;
  }
  return item.uid || "Аноним";
}

function recentInitials(name) {
  if (!name) return "?";
  const parts = name
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function recentFormatDate(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  const now = new Date();
  const sameYear = d.getFullYear() === now.getFullYear();
  const sameDay =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    sameYear;

  const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (sameDay) return `сегодня, ${time}`;

  const months = [
    "янв",
    "фев",
    "мар",
    "апр",
    "мая",
    "июн",
    "июл",
    "авг",
    "сен",
    "окт",
    "ноя",
    "дек",
  ];
  const day = d.getDate();
  const month = months[d.getMonth()];
  if (sameYear) return `${day} ${month}`;
  return `${day} ${month} ${d.getFullYear()}`;
}

function setupRecentReviewTrack(track) {
  const controls = document.querySelector(".recent-reviews-controls");
  const previous = controls.querySelector('[data-review-step="-1"]');
  const next = controls.querySelector('[data-review-step="1"]');
  let drag = null;
  let suppressClick = false;

  function updateControls() {
    const remaining = track.scrollWidth - track.clientWidth;
    controls.hidden = !track.querySelector("a.recent-card") || remaining <= 1;
    previous.disabled = track.scrollLeft <= 1;
    next.disabled = track.scrollLeft >= remaining - 1;
  }

  controls.addEventListener("click", (event) => {
    const button = event.target.closest("[data-review-step]");
    const card = track.querySelector("a.recent-card");
    if (!button || !card) return;
    const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
    track.scrollBy({
      left: (card.offsetWidth + gap) * Number(button.dataset.reviewStep),
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  });
  track.addEventListener("scroll", updateControls, { passive: true });
  new ResizeObserver(updateControls).observe(track);
  new MutationObserver(updateControls).observe(track, { childList: true });
  updateControls();

  track.addEventListener("pointerdown", (event) => {
    suppressClick = false;
    if (event.pointerType !== "mouse" || event.button !== 0 || controls.hidden) return;
    drag = { id: event.pointerId, x: event.clientX, left: track.scrollLeft };
  });
  track.addEventListener("dragstart", (event) => event.preventDefault());
  track.addEventListener("pointermove", (event) => {
    if (drag?.id !== event.pointerId || !(event.buttons & 1)) return;
    const distance = event.clientX - drag.x;
    if (!suppressClick && Math.abs(distance) < 6) return;
    if (!suppressClick) {
      suppressClick = true;
      track.setPointerCapture(event.pointerId);
      track.classList.add("is-dragging");
    }
    track.scrollLeft = drag.left - distance;
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture", "pointerleave"]) {
    track.addEventListener(type, (event) => {
      if (drag?.id !== event.pointerId) return;
      if (type === "pointerleave" && track.hasPointerCapture(event.pointerId)) return;
      drag = null;
      track.classList.remove("is-dragging");
    });
  }
  track.addEventListener("click", (event) => {
    if (!suppressClick || !event.detail) return;
    suppressClick = false;
    event.preventDefault();
    event.stopPropagation();
  }, true);
}

document.addEventListener("DOMContentLoaded", () => {
  const track = document.getElementById("recent-reviews-track");
  if (!track) return;
  recentReviewSkeletons = track.innerHTML;
  setupRecentReviewTrack(track);
  observeSignedInQuery(firebase.database().ref("comments"), {
    onSession(user) {
      recentReviewsAll = [];
      recentReviewsLoading = Boolean(user);
      recentReviewsStatus = user ? null : "Войдите в аккаунт, чтобы увидеть свежие отзывы.";
      renderRecentReviews();
    },
    onValue(snapshot) {
      recentReviewsLoading = false;
      recentReviewsAll = Object.entries(snapshot.val() || {})
        .map(([id, item]) => ({ id, ...item }))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      recentReviewsStatus = null;
      renderRecentReviews();
    },
    onError(error) {
      console.error(error);
      recentReviewsLoading = false;
      recentReviewsStatus = "Не удалось загрузить свежие отзывы.";
      renderRecentReviews();
    },
  });

  window.addEventListener("films-enriched", renderRecentReviews);
});

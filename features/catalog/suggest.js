// suggest.js
// Модалка «Предложить фильм»:
//  - Форма с превью TMDB
//  - Мои предложения с удалением из истории

let suggestCurrentUser = null;
let selectedTmdbId = null;
let selectedYear = null;

// ---------- Модалка ----------
function ensureSuggestModal() {
  if (document.getElementById("suggest-modal")) return;

  const modalHtml = `
    <div id="suggest-modal" class="theme-dialog" role="dialog" aria-labelledby="suggest-title-heading" style="display: none">
      <div class="theme-dialog-panel suggest-panel">
        <h3 id="suggest-title-heading">Предложить фильм</h3>
        <p class="suggest-intro">Поиск в TMDB поможет администратору проверить предложение.</p>

        <div class="suggest-tabs glass-button-group" role="group" aria-label="Разделы предложений">
          <button type="button" class="theme-button theme-button--glass suggest-tab active" data-tab="form" aria-pressed="true">Отправить</button>
          <button type="button" class="theme-button theme-button--glass suggest-tab" data-tab="list" aria-pressed="false">
            Мои предложения <span id="suggest-count-badge" style="display: none">0</span>
          </button>
        </div>

        <div id="suggest-tab-form" class="suggest-form">
          <div class="suggest-search">
            <input type="search" id="suggest-title" class="theme-field" aria-label="Название фильма" placeholder="Название фильма" />
            <button type="button" id="suggest-search-btn" class="theme-button theme-button--glass">
              <i class="fas fa-search" aria-hidden="true"></i> Найти
            </button>
          </div>

          <input type="number" id="suggest-year" class="theme-field" aria-label="Год выпуска" placeholder="Год (необязательно)" min="1888" max="2100" />
          <div id="suggest-candidates" style="display: none"></div>
          <div id="suggest-selected" style="display: none"></div>
          <textarea id="suggest-comment" class="theme-field" aria-label="Комментарий для друзей" placeholder="Комментарий для друзей (необязательно)"></textarea>
          <div id="suggest-error" class="suggest-message" role="status"></div>

          <div class="suggest-actions">
            <button type="button" id="suggest-cancel" class="theme-button theme-button--glass">Закрыть</button>
            <button type="button" id="suggest-submit" class="theme-button theme-button--capsule theme-button--primary">
              <i class="fas fa-paper-plane" aria-hidden="true"></i> Отправить
            </button>
          </div>
        </div>

        <div id="suggest-tab-list" style="display: none">
          <div id="suggest-list-container"></div>
          <div class="suggest-actions">
            <button type="button" id="suggest-list-close" class="theme-button theme-button--glass">Закрыть</button>
          </div>
        </div>
      </div>
    </div>
  `;
  document.body.insertAdjacentHTML("beforeend", modalHtml);

  document
    .getElementById("suggest-cancel")
    .addEventListener("click", closeSuggestModal);
  document
    .getElementById("suggest-list-close")
    .addEventListener("click", closeSuggestModal);
  document.getElementById("suggest-modal").addEventListener("click", (e) => {
    if (e.target.id === "suggest-modal") closeSuggestModal();
  });
  document.querySelectorAll(".suggest-tab").forEach((tab) => {
    tab.addEventListener("click", () => switchSuggestTab(tab.dataset.tab));
  });
  document
    .getElementById("suggest-submit")
    .addEventListener("click", submitSuggestion);
  document
    .getElementById("suggest-search-btn")
    .addEventListener("click", runPreviewSearch);

  // При изменении названия вручную — сбрасываем выбор
  document.getElementById("suggest-title").addEventListener("input", () => {
    if (selectedTmdbId) {
      selectedTmdbId = null;
      document.getElementById("suggest-selected").style.display = "none";
    }
  });
  // При изменении года — тоже
  document.getElementById("suggest-year").addEventListener("input", () => {
    if (selectedTmdbId) {
      selectedTmdbId = null;
      document.getElementById("suggest-selected").style.display = "none";
    }
  });
}

function switchSuggestTab(tabName) {
  document.querySelectorAll(".suggest-tab").forEach((tab) => {
    const active = tab.dataset.tab === tabName;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-pressed", String(active));
  });
  document.getElementById("suggest-tab-form").style.display =
    tabName === "form" ? "block" : "none";
  document.getElementById("suggest-tab-list").style.display =
    tabName === "list" ? "block" : "none";
  if (tabName === "list") loadMySuggestions();
}

function openSuggestModal() {
  ensureSuggestModal();
  document.getElementById("suggest-title").value = "";
  document.getElementById("suggest-year").value = "";
  document.getElementById("suggest-comment").value = "";
  document.getElementById("suggest-error").textContent = "";
  document.getElementById("suggest-candidates").style.display = "none";
  document.getElementById("suggest-selected").style.display = "none";
  selectedTmdbId = null;
  selectedYear = null;
  switchSuggestTab("form");
  document.getElementById("suggest-modal").style.display = "flex";
  setTimeout(() => document.getElementById("suggest-title").focus(), 50);
  updateSuggestBadge();
}

function closeSuggestModal() {
  const modal = document.getElementById("suggest-modal");
  if (modal) modal.style.display = "none";
}

// ---------- Кнопка в каталоге ----------
function updateSuggestButton(user) {
  suggestCurrentUser = user;
  if (!document.getElementById("films-container")) return;

  const slot = document.getElementById("suggest-slot");
  if (!slot) return;

  const existing = document.getElementById("suggest-btn");
  const shouldShow = !!user;

  if (shouldShow && !existing) {
    const btn = document.createElement("button");
    btn.id = "suggest-btn";
    btn.type = "button";
    btn.className = "theme-button theme-button--capsule theme-button--primary";
    btn.title = "Предложить фильм";
    btn.innerHTML =
      '<i class="fas fa-lightbulb"></i> <span class="suggest-btn-text">Предложить фильм</span>';
    btn.addEventListener("click", openSuggestModal);
    slot.appendChild(btn);

    updateSuggestBadge();
  } else if (!shouldShow && existing) {
    existing.remove();
  }
}

// ---------- Превью: поиск в TMDB ----------
async function runPreviewSearch() {
  const title = document.getElementById("suggest-title").value.trim();
  const yearRaw = document.getElementById("suggest-year").value.trim();
  const errEl = document.getElementById("suggest-error");
  const candidatesEl = document.getElementById("suggest-candidates");
  const btn = document.getElementById("suggest-search-btn");

  errEl.textContent = "";
  selectedTmdbId = null;
  document.getElementById("suggest-selected").style.display = "none";

  if (!title) {
    errEl.textContent = "Введите название";
    return;
  }

  const yearNum = yearRaw ? parseInt(yearRaw, 10) : null;

  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
  candidatesEl.style.display = "block";
  candidatesEl.innerHTML =
    '<p style="color:var(--theme-muted); font-size:0.9rem;">Ищу в TMDB...</p>';

  try {
    const results = await searchMoviesInTMDB(title, yearNum);
    const filtered = (results || []).filter((r) => !r.adult);

    if (filtered.length === 0) {
      candidatesEl.innerHTML = `
        <p style="color:var(--theme-error); font-size:0.9rem;">
          Ничего не найдено. Можно отправить как есть — админ разберётся.
        </p>
      `;
      return;
    }

    const itemsHtml = filtered
      .slice(0, 20)
      .map((c) => {
        const year = c.release_date ? c.release_date.slice(0, 4) : "—";
        const poster = c.poster_path
          ? `${TMDB_IMAGE_BASE_URL}${c.poster_path}`
          : "";
        return `
          <div class="candidate-mini" data-tmdb-id="${c.id}" data-year="${year}" style="
            flex: 0 0 auto; width: 95px; cursor: pointer;
            border-radius: 8px; overflow: hidden;
            border: 3px solid transparent; transition: transform 0.15s;
            background: var(--theme-surface);
          ">
            ${
              poster
                ? `<img src="${poster}" style="width:95px;height:143px;object-fit:cover;display:block;">`
                : '<div style="width:95px;height:143px;background:var(--theme-inset);display:flex;align-items:center;justify-content:center;color:var(--theme-muted);"><i class="fas fa-film"></i></div>'
            }
            <div style="font-size:0.75rem;padding:4px 6px;color:var(--theme-text);line-height:1.2;height:40px;overflow:hidden;">
              ${escapeHtml(c.title)}<br>
              <span style="color:var(--theme-muted);">${year}</span>
            </div>
          </div>
        `;
      })
      .join("");

    candidatesEl.innerHTML = `
      <div style="font-size:0.85rem;color:var(--theme-muted);margin-bottom:6px;">
        Найдено: ${filtered.length}. Выберите фильм:
      </div>
      <div style="display:flex;gap:8px;overflow-x:auto;padding:6px 2px 10px;">
        ${itemsHtml}
      </div>
    `;

    candidatesEl.querySelectorAll(".candidate-mini").forEach((el) => {
      el.addEventListener("mouseenter", () => {
        if (!el.classList.contains("selected"))
          el.style.transform = "translateY(-2px)";
      });
      el.addEventListener("mouseleave", () => {
        if (!el.classList.contains("selected")) el.style.transform = "";
      });
      el.addEventListener("click", () => {
        selectCandidate(Number(el.dataset.tmdbId), Number(el.dataset.year));
      });
    });
  } catch (e) {
    console.error(e);
    candidatesEl.innerHTML = `<p style="color:var(--theme-error);">Ошибка: ${e.message}</p>`;
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-search"></i> Найти';
  }
}

// ---------- Выбор кандидата → загрузка деталей ----------
async function selectCandidate(tmdbId, year) {
  const selEl = document.getElementById("suggest-selected");
  const candEl = document.getElementById("suggest-candidates");
  selEl.style.display = "block";
  selEl.innerHTML = '<p style="color:var(--theme-muted);padding:10px;">Загружаю...</p>';

  try {
    const details = await getMovieDetailsFromTMDB(tmdbId);
    if (!details) {
      selEl.innerHTML = '<p style="color:var(--theme-error);">Не удалось загрузить</p>';
      return;
    }

    selectedTmdbId = details.tmdbId;
    selectedYear = details.year;

    // Подставляем в поля формы
    document.getElementById("suggest-title").value = details.title;
    if (details.year)
      document.getElementById("suggest-year").value = details.year;

    const genresHtml = (details.genres || [])
      .map((g) => `<span class="film-genre">${escapeHtml(g)}</span>`)
      .join("");

    selEl.innerHTML = `
      <div style="
        display: flex; gap: 12px; padding: 12px;
        background: var(--theme-inset); border: 1px solid var(--catalog-success); border-radius: 12px;
        align-items: flex-start;
      ">
        ${
          details.poster
            ? `<img src="${details.poster}" style="width:70px;height:105px;object-fit:cover;border-radius:6px;flex-shrink:0;">`
            : '<div style="width:70px;height:105px;background:var(--theme-inset);border-radius:6px;flex-shrink:0;"></div>'
        }
        <div style="flex:1;min-width:0;">
          <div style="font-weight:600;font-size:1rem;">
            ${escapeHtml(details.title)} (${details.year || "—"})
            <span style="color:var(--catalog-success);font-size:0.8rem;margin-left:6px;">✓ выбран</span>
          </div>
          <div style="color:var(--theme-muted);font-size:0.85rem;margin:4px 0;">
            ${escapeHtml(details.director || "—")} · ${escapeHtml(details.duration || "—")}
          </div>
          <div style="margin:4px 0;">${genresHtml}</div>
          <div style="color:var(--theme-muted);font-size:0.8rem;max-height:36px;overflow:hidden;">
            ${escapeHtml((details.description || "").slice(0, 140))}${details.description && details.description.length > 140 ? "..." : ""}
          </div>
        </div>
        <button id="candidate-clear" style="
          background:none;border:none;color:var(--theme-muted);cursor:pointer;
          font-size:1.2rem;padding:2px 6px;align-self:flex-start;
        " title="Отменить выбор">✕</button>
      </div>
    `;

    // Скрываем список кандидатов
    candEl.style.display = "none";

    document.getElementById("candidate-clear").addEventListener("click", () => {
      selectedTmdbId = null;
      selectedYear = null;
      selEl.style.display = "none";
      candEl.style.display = "block";
    });
  } catch (e) {
    console.error(e);
    selEl.innerHTML = `<p style="color:var(--theme-error);">Ошибка: ${e.message}</p>`;
  }
}

// ---------- Бейдж ----------
async function updateSuggestBadge() {
  if (!suggestCurrentUser) return;
  try {
    const snap = await firebase.database().ref("filmSuggestions").once("value");
    const data = snap.val() || {};
    const mine = Object.keys(data)
      .map((k) => ({ id: k, ...data[k] }))
      .filter((s) => s.suggestedBy === suggestCurrentUser.uid);

    const badge = document.getElementById("suggest-count-badge");
    if (badge) {
      if (mine.length > 0) {
        badge.textContent = mine.length;
        badge.style.display = "inline-block";
      } else {
        badge.style.display = "none";
      }
    }
  } catch (e) {
    warn("updateSuggestBadge error:", e.message);
  }
}

// ---------- Мои предложения ----------
async function loadMySuggestions() {
  const container = document.getElementById("suggest-list-container");
  if (!container) return;

  const user = suggestCurrentUser;
  const signInMessage = "<p>Войдите в аккаунт, чтобы увидеть свои предложения.</p>";
  if (!user) {
    container.innerHTML = signInMessage;
    return;
  }

  container.innerHTML =
    '<p style="color:var(--theme-muted); text-align:center; padding: 20px 0;">Загрузка...</p>';

  try {
    const snap = await firebase.database().ref("filmSuggestions").once("value");
    if (suggestCurrentUser !== user) {
      if (!suggestCurrentUser) container.innerHTML = signInMessage;
      return;
    }
    const data = snap.val() || {};
    const mine = Object.keys(data)
      .map((k) => ({ id: k, ...data[k] }))
      .filter((s) => s.suggestedBy === user.uid)
      .sort((a, b) => (b.suggestedAt || 0) - (a.suggestedAt || 0));

    const badge = document.getElementById("suggest-count-badge");
    if (badge) {
      if (mine.length > 0) {
        badge.textContent = mine.length;
        badge.style.display = "inline-block";
      } else {
        badge.style.display = "none";
      }
    }

    if (mine.length === 0) {
      container.innerHTML = `
        <p style="color:var(--theme-muted); text-align:center; padding: 30px 0;">
          Вы пока ничего не предлагали.
        </p>
      `;
      return;
    }

    const statusMap = {
      pending: { label: "На рассмотрении", color: "var(--catalog-warning)", icon: "⏳" },
      approved: { label: "Одобрено", color: "var(--catalog-success)", icon: "✅" },
      rejected: { label: "Отклонено", color: "var(--theme-error)", icon: "❌" },
    };

    container.innerHTML = mine
      .map((s) => {
        const st = statusMap[s.status] || statusMap.pending;
        const canDelete = true; // любой статус можно удалить
        return `
          <div style="
            padding: 12px;
            border-bottom: 1px solid var(--theme-border);
            position: relative;
          ">
            <div class="suggest-history-item">
              <div style="flex:1; min-width:0;">
                <div style="font-weight:600;">
                  ${escapeHtml(s.title)}${s.year ? ` (${s.year})` : ""}
                  ${s.tmdbId ? ' <span style="color:var(--theme-muted);font-size:0.75rem;font-weight:400;">• TMDB</span>' : ""}
                </div>
                <div style="color:var(--theme-muted); font-size:0.8rem; margin-top:2px;">
                  ${new Date(s.suggestedAt || 0).toLocaleString("ru-RU")}
                </div>
                ${s.comment ? `<div style="color:var(--theme-card-meta); font-size:0.88rem; margin-top:6px;">${escapeHtml(s.comment)}</div>` : ""}
              </div>
              <span style="
                color: ${st.color};
                font-weight:600;
                font-size:0.85rem;
                white-space:nowrap;
                background: color-mix(in srgb, ${st.color} 12%, transparent);
                padding: 3px 10px;
                border-radius: 12px;
              ">${st.icon} ${st.label}</span>
            </div>
            ${
              canDelete
                ? `<button class="suggest-delete-hist" data-id="${s.id}" title="Удалить из истории" style="
                    position:absolute; top:10px; right:6px;
                    background:none;border:none;color:var(--theme-muted);
                    cursor:pointer;font-size:1rem;padding:2px 6px;
                    transition: color 0.15s;
                  ">
                    <i class="fas fa-times"></i>
                  </button>`
                : ""
            }
          </div>
        `;
      })
      .join("");

    container.querySelectorAll(".suggest-delete-hist").forEach((btn) => {
      btn.addEventListener("mouseenter", () => (btn.style.color = "var(--theme-error)"));
      btn.addEventListener("mouseleave", () => (btn.style.color = ""));
      btn.addEventListener("click", () => deleteHistoryItem(btn.dataset.id));
    });
  } catch (e) {
    if (suggestCurrentUser !== user) {
      if (!suggestCurrentUser) container.innerHTML = signInMessage;
      return;
    }
    console.error(e);
    container.innerHTML = "<p>Не удалось загрузить ваши предложения.</p>";
  }
}

// ---------- Удаление из истории ----------
async function deleteHistoryItem(suggestionId) {
  if (!confirm("Удалить это предложение из истории? Отменить будет нельзя."))
    return;
  try {
    await firebase.database().ref(`filmSuggestions/${suggestionId}`).remove();
    loadMySuggestions();
  } catch (e) {
    console.error(e);
    alert("Не удалось удалить: " + e.message);
  }
}

// ---------- Отправка ----------
async function submitSuggestion() {
  if (!suggestCurrentUser) return;

  const title = document.getElementById("suggest-title").value.trim();
  const yearRaw = document.getElementById("suggest-year").value.trim();
  const comment = document.getElementById("suggest-comment").value.trim();
  const errorEl = document.getElementById("suggest-error");

  if (!title) {
    errorEl.style.color = "var(--theme-error)";
    errorEl.textContent = "Введите название фильма";
    return;
  }
  if (title.length > 300) {
    errorEl.style.color = "var(--theme-error)";
    errorEl.textContent = "Название слишком длинное (макс. 300 символов)";
    return;
  }

  const yearNum = yearRaw ? parseInt(yearRaw, 10) : null;
  if (yearRaw && (isNaN(yearNum) || yearNum < 1888 || yearNum > 2100)) {
    errorEl.style.color = "var(--theme-error)";
    errorEl.textContent = "Некорректный год";
    return;
  }

  const submitBtn = document.getElementById("suggest-submit");
  submitBtn.disabled = true;
  submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Отправляю...';
  errorEl.textContent = "";

  try {
    const payload = {
      title,
      comment: comment || "",
      suggestedBy: suggestCurrentUser.uid,
      suggestedByEmail: suggestCurrentUser.email || "",
      suggestedAt: Date.now(),
      status: "pending",
    };
    if (yearNum) payload.year = yearNum;
    if (selectedTmdbId) payload.tmdbId = selectedTmdbId;

    await firebase.database().ref("filmSuggestions").push(payload);

    document.getElementById("suggest-title").value = "";
    document.getElementById("suggest-year").value = "";
    document.getElementById("suggest-comment").value = "";
    document.getElementById("suggest-candidates").style.display = "none";
    document.getElementById("suggest-selected").style.display = "none";
    selectedTmdbId = null;
    selectedYear = null;

    errorEl.style.color = "var(--catalog-success)";
    errorEl.textContent = "✅ Спасибо! Предложение отправлено.";

    updateSuggestBadge();
  } catch (e) {
    console.error(e);
    errorEl.style.color = "var(--theme-error)";
    errorEl.textContent = "Ошибка отправки: " + e.message;
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = '<i class="fas fa-paper-plane"></i> Отправить';
  }
}

// ---------- Авторизация ----------
firebase.auth().onAuthStateChanged((user) => {
  updateSuggestButton(user);
});

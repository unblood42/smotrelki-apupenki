let currentLoadRating = null;

function reviewSections(subject = "фильм") {
  return `
    <div class="review-section">
      <h3>Ваш отзыв</h3>
      <div class="review-hint">
        <i class="fas fa-info-circle review-hint-icon"></i>
        <span>Можно поставить только оценку, написать только комментарий — или и то, и другое.</span>
      </div>

      <!-- Кнопка «Оценить ${subject}» (показывается когда оценки нет и ползунки закрыты) -->
      <div id="open-rating-block">
        <button type="button" id="open-rating-btn" class="theme-button theme-button--capsule theme-button--primary">
          <i class="fas fa-star"></i> Оценить ${subject}
        </button>
      </div>

      <!-- Свёрнутое состояние: показывается если оценка уже сохранена -->
      <div id="rating-summary" class="rating-summary" style="display: none;">
        <div class="rating-summary-content">
          <div class="rating-summary-label">Ваша оценка</div>
          <div class="rating-circle rating-summary-score" id="saved-score-badge">0</div>
        </div>
        <button type="button" id="edit-rating-btn" class="theme-button theme-button--glass film-rating-edit">
          <i class="fas fa-pen"></i> Изменить оценку
        </button>
      </div>

      <!-- Развёрнутое состояние: ползунки -->
      <div id="rating-full" style="display: none;">
        <div class="rating-scales">
          ${createScale("scale1", "Сценарий")}
          ${createScale("scale2", "Режиссура")}
          ${createScale("scale3", "Визуал + музыка")}
          ${createScale("scale4", "Актёрский состав")}
          ${createScale("scale5", "Хорош в рамках жанра + для своего времени?")}
          ${createScale("subj", "Общее впечатление", "subj")}
        </div>

        <div class="total-rating">
          <strong>Итоговая оценка:</strong> <span id="total-score" class="rating-circle score-badge">0</span>
        </div>
      </div>

      <div class="review-comment-block">
        <label for="review-comment-input" class="review-comment-label">
          Комментарий <span class="review-comment-hint">(опционально, можно оставить несколько)</span>
        </label>
        <textarea
          id="review-comment-input"
          class="theme-field"
          maxlength="1000"
          placeholder="Поделитесь впечатлениями, шуткой или запоминающейся фразой..."
        ></textarea>
      </div>

      <div id="comment-auth-hint" class="review-auth-hint" style="display: none;">
        <a class="text-link" href="#" onclick="signInWithGoogle(); return false;">Войдите</a>, чтобы оставить комментарий вместе с оценкой
      </div>

      <div class="review-actions">
        <button type="button" id="review-save-btn" class="theme-button theme-button--capsule theme-button--primary" disabled>
          Сохранить отзыв
        </button>
        <button type="button" id="cancel-edit-rating-btn" class="theme-button theme-button--glass" style="display: none;">
          Отмена
        </button>
        <button type="button" id="rating-delete-btn" class="theme-button theme-button--capsule theme-button--danger" style="display: none;">
          Удалить оценку
        </button>
      </div>
    </div>

    <div class="friends-ratings-section" id="friends-ratings-section" style="display: none;">
      <h3>Оценки друзей <span id="friends-ratings-count" class="friends-ratings-count-badge">0</span></h3>
      <div class="friends-ratings-summary" id="friends-ratings-summary"></div>
      <div class="friends-ratings-list" id="friends-ratings-list"></div>
    </div>

    <div class="comments-section">
      <h3>Отзывы и оценки <span id="comments-count"></span></h3>
      <div id="comments-list">
        <p class="film-state">Загрузка...</p>
      </div>
    </div>
  `;
}

// ---------- Блок «Оценки друзей» ----------
function initFriendsRatings(filmId) {
  const section = document.getElementById("friends-ratings-section");
  if (!section) return;

  const list = document.getElementById("friends-ratings-list");
  const summary = document.getElementById("friends-ratings-summary");
  const count = document.getElementById("friends-ratings-count");
  const showStatus = (message) => {
    renderFriendsRatings({});
    if (count) count.textContent = "";
    if (summary) summary.textContent = "";
    list.textContent = message;
    section.style.display = "block";
  };

  observeSignedInQuery(firebase.database().ref(`${isSeriesKey(filmId) ? "seriesRatings" : "filmRatings"}/${filmId}`), {
    onSession(user) {
      showStatus(user ? "Загрузка оценок…" : "Войдите в аккаунт, чтобы увидеть оценки друзей.");
    },
    onValue(snapshot) {
      renderFriendsRatings(snapshot.val() || {});
      revealFilmEntry("film-rating-", list.children.length ? section : document.querySelector(".comments-section"));
    },
    onError(error) {
      console.error(error);
      showStatus("Не удалось загрузить оценки друзей.");
    },
  });
}

function renderFriendsRatings(data) {
  const section = document.getElementById("friends-ratings-section");
  const countEl = document.getElementById("friends-ratings-count");
  const summaryEl = document.getElementById("friends-ratings-summary");
  const listEl = document.getElementById("friends-ratings-list");
  const inlineEl = document.getElementById("film-friends-rating-inline");

  if (!section || !listEl) return;

  const agg = aggregateFilmRatings(data);

  if (agg.count === 0) {
    listEl.replaceChildren();
    if (countEl) countEl.textContent = "";
    if (summaryEl) summaryEl.replaceChildren();
    section.style.display = "none";
    if (inlineEl) inlineEl.style.display = "none";
    return;
  }

  section.style.display = "block";
  if (countEl) countEl.textContent = agg.count;

  const pair = getScoreColor(agg.average);
  const breakdown = [
    `Сценарий: ${agg.breakdown.s1}`,
    `Режиссура: ${agg.breakdown.s2}`,
    `Визуал + музыка: ${agg.breakdown.s3}`,
    `Актёрский состав: ${agg.breakdown.s4}`,
    `Хорош в рамках жанра: ${agg.breakdown.s5}`,
    `Общее впечатление: ${agg.breakdown.m}`,
  ].join("\n");

  // --- Средняя оценка наверху, рядом с TMDB ---
  if (inlineEl) {
    inlineEl.style.display = "block";
    inlineEl.innerHTML = `
      <span class="film-friends-rating-label">
        <i class="fas fa-users"></i> Друзья:
      </span>
      <span class="rating-circle film-friends-rating-score has-tooltip"
        data-tooltip="${escapeHtml(breakdown)}"
        style="--rating-color: ${pair.bg}; --rating-border: ${pair.border};"
      >${agg.average}</span>
      <span class="film-friends-rating-count">(${agg.count})</span>
    `;
  }

  // --- Средняя оценка внутри блока (крупная карточка) ---
  if (summaryEl) {
    summaryEl.innerHTML = `
      <div class="friends-ratings-average has-tooltip" data-tooltip="${escapeHtml(breakdown)}">
        <span class="rating-circle friends-ratings-average-score"
          style="--rating-color: ${pair.bg}; --rating-border: ${pair.border};"
        >${agg.average}</span>
        <span class="friends-ratings-average-label">Средняя оценка друзей</span>
      </div>
    `;
  }

  // --- Список ---
  const items = [...agg.items].sort(
    (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0),
  );

  listEl.innerHTML = items
    .map((it) => {
      const itemPair = getScoreColor(it.total);
      const itemBreakdown = [
        `Сценарий: ${it.s1}`,
        `Режиссура: ${it.s2}`,
        `Визуал + музыка: ${it.s3}`,
        `Актёрский состав: ${it.s4}`,
        `Хорош в рамках жанра: ${it.s5}`,
        `Общее впечатление: ${it.m}`,
      ].join("\n");

      const { name, initials } = getUserDisplayInfo(it.uid);

      return `
        <div class="friends-rating-item" id="film-rating-${escapeHtml(it.uid)}" ${profileIdentity(it.uid)}>
          <div class="friends-rating-avatar" data-profile-avatar aria-hidden="true">${escapeHtml(initials)}</div>
          <a class="friends-rating-name text-link" data-profile-name data-profile-short href="${profileLink(it.uid)}">${escapeHtml(name)}</a>
          <div class="friends-rating-badge has-tooltip" data-tooltip="${escapeHtml(itemBreakdown)}">
            <span class="rating-circle friends-rating-score"
              style="--rating-color: ${itemPair.bg}; --rating-border: ${itemPair.border};"
            >${it.total}</span>
          </div>
        </div>
      `;
    })
    .join("");
}

function createScale(id, name, variant = "base") {
  return `
    <div class="scale-item scale-${variant}">
      <div class="scale-header">
        <label class="scale-name" for="${id}">${name}</label>
        <span class="rating-circle scale-value" id="${id}-value" aria-hidden="true">5</span>
      </div>
      <input type="range" class="theme-range" id="${id}" min="1" max="10" step="1" value="5">
    </div>
  `;
}

function initRatingSystem(filmId) {
  const series = isSeriesKey(filmId);
  // ---------- Элементы ----------
  const scale1 = document.getElementById("scale1");
  const scale2 = document.getElementById("scale2");
  const scale3 = document.getElementById("scale3");
  const scale4 = document.getElementById("scale4");
  const scale5 = document.getElementById("scale5");
  const subj = document.getElementById("subj");
  const commentInput = document.getElementById("review-comment-input");

  const scale1value = document.getElementById("scale1-value");
  const scale2value = document.getElementById("scale2-value");
  const scale3value = document.getElementById("scale3-value");
  const scale4value = document.getElementById("scale4-value");
  const scale5value = document.getElementById("scale5-value");
  const subjvalue = document.getElementById("subj-value");
  const totalSpan = document.getElementById("total-score");

  const ratingSummary = document.getElementById("rating-summary");
  const ratingFull = document.getElementById("rating-full");
  const openRatingBlock = document.getElementById("open-rating-block");
  const openRatingBtn = document.getElementById("open-rating-btn");
  const savedScoreBadge = document.getElementById("saved-score-badge");
  const editRatingBtn = document.getElementById("edit-rating-btn");
  const cancelEditBtn = document.getElementById("cancel-edit-rating-btn");

  const saveBtn = document.getElementById("review-save-btn");
  const deleteBtn = document.getElementById("rating-delete-btn");
  const authHint = document.getElementById("comment-auth-hint");

  if (!scale1 || !saveBtn) return;

  // ---------- Состояние ----------
  let isDirty = false; // ползунки изменены, но не сохранены
  let hasSavedRating = false; // у пользователя есть сохранённая оценка
  let isEditing = false; // правка сохранённой оценки
  let isRatingOpen = false; // открыто поле оценки в режиме «первой оценки»
  let ratingUnavailable = false;
  let isSaving = false;
  let lastLoadedRating = null;
  let currentUser = firebase.auth().currentUser;

  firebase.auth().onAuthStateChanged((user) => {
    currentUser = user;
    updateAuthState();
  });

  // ---------- Расчёт итоговой оценки ----------
  function computeTotal(s1, s2, s3, s4, s5, m) {
    return computeRatingTotal(s1, s2, s3, s4, s5, m);
  }

  // ---------- Визуал ползунков ----------
  function updateRangeBackground(range) {
    const min = parseFloat(range.min);
    const max = parseFloat(range.max);
    const val = parseFloat(range.value);
    const percent = ((val - min) / (max - min)) * 100;
    range.style.setProperty("--range-progress", `${percent}%`);
  }

  function setScoreColor(score, element) {
    const pair = getScoreColor(score);
    element.style.setProperty("--rating-color", pair.bg);
    element.style.setProperty("--rating-border", pair.border);
  }

  // ---------- Текстовый tooltip ----------
  // ---------- Обновление UI ползунков ----------
  function updateUI() {
    const s1 = parseFloat(scale1.value);
    const s2 = parseFloat(scale2.value);
    const s3 = parseFloat(scale3.value);
    const s4 = parseFloat(scale4.value);
    const s5 = parseFloat(scale5.value);
    const m = parseFloat(subj.value);

    scale1value.textContent = s1;
    scale2value.textContent = s2;
    scale3value.textContent = s3;
    scale4value.textContent = s4;
    scale5value.textContent = s5;
    subjvalue.textContent = m;

    [scale1, scale2, scale3, scale4, scale5, subj].forEach(updateRangeBackground);

    const total = computeTotal(s1, s2, s3, s4, s5, m);
    totalSpan.textContent = total;
    setScoreColor(total, totalSpan);

    const breakdown = formatRatingTooltip({ s1, s2, s3, s4, s5, m });
    if (savedScoreBadge) {
      savedScoreBadge.textContent = total;
      savedScoreBadge.dataset.tooltip = breakdown;
      savedScoreBadge.classList.add("has-tooltip");
      setScoreColor(total, savedScoreBadge);
    }
    if (totalSpan) {
      totalSpan.dataset.tooltip = breakdown;
      totalSpan.classList.add("has-tooltip");
    }
  }

  // ---------- Состояние «свёрнуто / развёрнуто» ----------
  function updateRatingView() {
    if (!ratingSummary || !ratingFull || !openRatingBlock) return;

    const showSummary = hasSavedRating && !isEditing;
    const showFull = isEditing || isRatingOpen;
    const showOpenBtn = !hasSavedRating && !isRatingOpen;

    ratingSummary.style.display = showSummary ? "flex" : "none";
    ratingFull.style.display = showFull ? "block" : "none";
    openRatingBlock.style.display = showOpenBtn ? "block" : "none";

    if (cancelEditBtn) {
      cancelEditBtn.style.display = showFull ? "inline-flex" : "none";
      cancelEditBtn.textContent = hasSavedRating ? "Отмена" : "Скрыть оценку";
    }
  }

  // ---------- Текст и состояние кнопки сохранения ----------
  function updateSaveButton() {
    if (!saveBtn) return;
    if (ratingUnavailable) {
      saveBtn.disabled = true;
      saveBtn.textContent = "Не удалось загрузить оценку. Обновите страницу.";
      return;
    }
    saveBtn.classList.remove("ready", "saved-pulse");
    saveBtn.disabled = false;

    if (deleteBtn) {
      deleteBtn.style.display = hasSavedRating ? "inline-flex" : "none";
    }

    if (isSaving) {
      saveBtn.innerHTML =
        '<i class="fas fa-spinner fa-spin"></i> Сохранение...';
      saveBtn.disabled = true;
      return;
    }

    const commentText = ((commentInput && commentInput.value) || "").trim();
    const hasComment = currentUser && commentText.length > 0;

    // Оценку сохраняем, если:
    // 1. Есть несохранённые изменения ползунков, ИЛИ
    // 2. Открыто поле первой оценки (даже без движения — дефолтные 5)
    const willSaveRating = isDirty || (isRatingOpen && !hasSavedRating);

    let text;
    if (willSaveRating && hasComment) {
      text = hasSavedRating
        ? "Обновить оценку и отправить комментарий"
        : "Сохранить оценку и комментарий";
    } else if (willSaveRating) {
      text = hasSavedRating
        ? "Обновить оценку"
        : "Сохранить оценку без комментария";
    } else if (hasComment) {
      text = "Отправить комментарий";
    } else {
      text = "Сохранить отзыв";
    }

    saveBtn.textContent = text;

    if (willSaveRating || hasComment) {
      saveBtn.classList.add("ready");
      saveBtn.disabled = false;
    } else {
      saveBtn.disabled = true;
    }
  }

  function markDirty() {
    isDirty = true;
    updateSaveButton();
  }

  // ---------- Гость/юзер ----------
  function updateAuthState() {
    if (!commentInput) return;
    if (currentUser) {
      commentInput.disabled = false;
      commentInput.placeholder =
        "Поделитесь впечатлениями, шуткой или запоминающейся фразой...";
      if (authHint) authHint.style.display = "none";
    } else {
      commentInput.disabled = true;
      commentInput.value = "";
      commentInput.placeholder = "Войдите, чтобы оставить комментарий";
      if (authHint) authHint.style.display = "block";
    }
    updateSaveButton();
  }

  // ---------- Сбор данных оценки ----------
  function collectRatingData() {
    const now = Date.now();
    const data = {
      s1: parseFloat(scale1.value),
      s2: parseFloat(scale2.value),
      s3: parseFloat(scale3.value),
      s4: parseFloat(scale4.value),
      s5: parseFloat(scale5.value),
      m: parseFloat(subj.value),
      updatedAt: now,
    };
    if (!hasSavedRating) {
      data.createdAt = now;
    } else {
      const existing = lastLoadedRating || {};
      data.createdAt = existing.createdAt || now;
    }
    return data;
  }

  // ---------- Сохранение ----------
  async function saveReview() {
    if (isSaving || ratingUnavailable) return;

    const commentText = ((commentInput && commentInput.value) || "").trim();
    const willSaveRating = isDirty || (isRatingOpen && !hasSavedRating);
    const willSaveComment = currentUser && commentText.length > 0;

    if (!willSaveRating && !willSaveComment) return;

    if (commentText.length > 1000) {
      alert("Комментарий слишком длинный (макс. 1000 символов)");
      return;
    }

    isSaving = true;
    updateSaveButton();

    try {
      // 1. Оценка
      if (willSaveRating) {
        let ratingData = collectRatingData();
        if (currentUser) {
          ratingData = series ? await saveSeriesReview(filmId, ratingData, commentText) : await saveRatingToFirebase(filmId, ratingData, {
            text: commentText,
            previousRating: lastLoadedRating,
          });
        } else {
          localStorage.setItem(
            `filmRating_${filmId}`,
            JSON.stringify(ratingData),
          );
        }
        isDirty = false;
        hasSavedRating = true;
        isEditing = false;
        isRatingOpen = false;
        lastLoadedRating = ratingData;
      }

      if (willSaveComment && !willSaveRating && series) {
        await saveSeriesReview(filmId, null, commentText);
      } else if (willSaveComment && !willSaveRating) {
        const key = firebase.database().ref("comments").push().key;
        await saveWithFilmWatch(currentUser.uid, filmId, "review", {
          [`comments/${key}`]: {
            filmId: Number(filmId), uid: currentUser.uid, createdAt: Date.now(), text: commentText,
          },
        });
      }
      if (willSaveComment) commentInput.value = "";

      updateRatingView();
      updateUI();

      isSaving = false;
      saveBtn.textContent = "✓ Сохранено";
      saveBtn.disabled = true;
      saveBtn.classList.add("saved-pulse");
      setTimeout(() => {
        saveBtn.classList.remove("saved-pulse");
        updateSaveButton();
      }, 1500);
    } catch (e) {
      console.error("Ошибка сохранения отзыва:", e);
      isSaving = false;
      updateSaveButton();
      alert("Не удалось сохранить: " + e.message);
    }
  }

  // ---------- Загрузка ----------
  async function loadRating(userFromEvent = null) {
    const user = userFromEvent || firebase.auth().currentUser;
    let data = null;
    ratingUnavailable = false;

    if (user) {
      if (series) {
        try {
          const ref = firebase.database().ref(`users/${user.uid}/seriesRatings/${filmId}`);
          data = (await ref.once("value")).val();
        } catch {
          if (firebase.auth().currentUser?.uid !== user.uid) return;
          ratingUnavailable = true;
        }
      } else {
        data = await loadRatingFromFirebase(filmId);
      }
      if (firebase.auth().currentUser?.uid !== user.uid) return;
    } else {
      const saved = localStorage.getItem(`filmRating_${filmId}`);
      if (saved) {
        try {
          data = JSON.parse(saved);
        } catch (e) {
          warn("Не удалось распарсить оценку:", e);
        }
      }
    }

    if (data) {
      scale1.value = data.s1;
      scale2.value = data.s2;
      scale3.value = data.s3;
      scale4.value = data.s4;
      scale5.value = data.s5;
      subj.value = data.m;
      hasSavedRating = true;
      lastLoadedRating = data;

      // Lazy-backfill: если оценка есть в users, но ещё нет в filmRatings —
      // пишем её. Нужно, чтобы в блоке «Оценки друзей» подтянулись старые оценки.
      if (user && !series) {
        try {
          const snap = await firebase
            .database()
            .ref(`filmRatings/${filmId}/${user.uid}`)
            .once("value");
          if (!snap.exists()) {
            const total = computeRatingTotal(
              data.s1,
              data.s2,
              data.s3,
              data.s4,
              data.s5,
              data.m,
            );
            await firebase
              .database()
              .ref(`filmRatings/${filmId}/${user.uid}`)
              .set({
                s1: data.s1,
                s2: data.s2,
                s3: data.s3,
                s4: data.s4,
                s5: data.s5,
                m: data.m,
                total: total,
                updatedAt: data.updatedAt || Date.now(),
              });
            log("🔁 Backfill filmRatings выполнен для", user.uid);
          }
        } catch (e) {
          warn("Backfill filmRatings не удался:", e.message);
        }
      }
    } else {
      hasSavedRating = false;
      lastLoadedRating = null;
      scale1.value = 5;
      scale2.value = 5;
      scale3.value = 5;
      scale4.value = 5;
      scale5.value = 5;
      subj.value = 5;
    }

    isDirty = false;
    isEditing = false;
    isRatingOpen = false;
    isSaving = false;
    updateUI();
    updateRatingView();
    updateSaveButton();
  }

  // ---------- Сброс ползунков к дефолту ----------
  function resetSlidersToDefault() {
    scale1.value = 5;
    scale2.value = 5;
    scale3.value = 5;
    scale4.value = 5;
    scale5.value = 5;
    subj.value = 5;
  }

  // ---------- Удаление оценки ----------
  async function deleteRating() {
    if (!hasSavedRating) return;
    if (!confirm(currentUser
      ? "Снять текущую оценку? Она перестанет учитываться в среднем, а запись останется в истории."
      : "Удалить оценку?"))
      return;

    try {
      const user = firebase.auth().currentUser;
      if (user) {
        if (series) await deleteSeriesRating(filmId);
        else await deleteRatingFromFirebase(filmId, lastLoadedRating);
      } else {
        localStorage.removeItem(`filmRating_${filmId}`);
      }
      hasSavedRating = false;
      isDirty = false;
      isEditing = false;
      isRatingOpen = false;
      lastLoadedRating = null;
      resetSlidersToDefault();
      updateUI();
      updateRatingView();
      updateSaveButton();
    } catch (e) {
      console.error("Ошибка удаления оценки:", e);
      alert("Не удалось удалить оценку: " + e.message);
    }
  }

  // ---------- Раскрыть поле оценки (первая оценка) ----------
  function startOpenRating() {
    isRatingOpen = true;
    isDirty = false;
    resetSlidersToDefault();
    updateUI();
    updateRatingView();
    updateSaveButton();
  }

  // ---------- Раскрыть поле оценки (правка сохранённой) ----------
  function startEditingRating() {
    isEditing = true;
    updateRatingView();
    updateSaveButton();
  }

  // ---------- Отмена: правка сохранённой ИЛИ скрытие новой ----------
  function cancelEditingRating() {
    if (hasSavedRating) {
      // Возвращаем ползунки к сохранённой оценке
      if (lastLoadedRating) {
        scale1.value = lastLoadedRating.s1;
        scale2.value = lastLoadedRating.s2;
        scale3.value = lastLoadedRating.s3;
        scale4.value = lastLoadedRating.s4;
        scale5.value = lastLoadedRating.s5;
        subj.value = lastLoadedRating.m;
      }
      isEditing = false;
    } else {
      // Просто закрываем — оценка не сохраняется
      isRatingOpen = false;
    }
    isDirty = false;
    updateUI();
    updateRatingView();
    updateSaveButton();
  }

  // ---------- Обработчики ----------
  [scale1, scale2, scale3, scale4, scale5, subj].forEach((el) => {
    el.addEventListener("input", () => {
      markDirty();
      updateUI();
    });
  });

  if (commentInput) {
    commentInput.addEventListener("input", updateSaveButton);
  }

  if (saveBtn) saveBtn.addEventListener("click", saveReview);
  if (deleteBtn) deleteBtn.addEventListener("click", deleteRating);
  if (openRatingBtn) openRatingBtn.addEventListener("click", startOpenRating);
  if (editRatingBtn)
    editRatingBtn.addEventListener("click", startEditingRating);
  if (cancelEditBtn)
    cancelEditBtn.addEventListener("click", cancelEditingRating);

  // ---------- Старт ----------
  currentLoadRating = loadRating;

  updateAuthState();
  loadRating();
}

firebase.auth().onAuthStateChanged(user => currentLoadRating?.(user));

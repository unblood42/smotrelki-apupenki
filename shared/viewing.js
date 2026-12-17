function detailSkeleton() {
  return `
    <div class="film-detail-card film-detail-skeleton">
      <div class="film-poster-column" aria-hidden="true">
        <div class="film-detail-poster">
          <div class="skeleton-poster" style="aspect-ratio: 2/3; border-radius: 8px;"></div>
        </div>
        <div class="skeleton-line film-poster-gallery-trigger film-poster-gallery-placeholder"></div>
      </div>
      <div class="film-detail-info">
        <div class="skeleton-line skeleton-title" style="height: 26px; width: 70%; margin-bottom: 20px;"></div>
        <div class="skeleton-line" style="height: 18px; width: 40%; margin-bottom: 15px;"></div>
        <div class="skeleton-line" style="height: 14px; width: 30%; margin-bottom: 20px;"></div>
        <div style="display: flex; gap: 8px; margin-bottom: 20px;">
          <div class="skeleton-line" style="height: 22px; width: 70px; border-radius: 5px;"></div>
          <div class="skeleton-line" style="height: 22px; width: 80px; border-radius: 5px;"></div>
          <div class="skeleton-line" style="height: 22px; width: 60px; border-radius: 5px;"></div>
        </div>
        <div class="skeleton-line" style="height: 16px; width: 50%; margin-bottom: 10px;"></div>
        <div class="skeleton-line" style="height: 14px; width: 100%; margin-bottom: 8px;"></div>
        <div class="skeleton-line" style="height: 14px; width: 95%; margin-bottom: 8px;"></div>
        <div class="skeleton-line" style="height: 14px; width: 88%; margin-bottom: 8px;"></div>
        <div class="skeleton-line" style="height: 14px; width: 60%;"></div>
      </div>
    </div>`;
}

function renderFilmSources(sources) {
  if (!sources.length) return "";
  const capsuleGroup = sources.length > 1 && sources.every((source) => !source.embedUrl);
  const sourceLinks = sources.map(({ href, embedUrl, name, icon, className }) => {
    const label = `
      <span class="film-source-icon film-source-icon--${className}" aria-hidden="true">${icon}</span>
      <span>${escapeHtml(name)}</span>
    `;
    const external = `href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer"`;
    return embedUrl ? `
      <div class="film-source-row">
        <button type="button" class="theme-button theme-button--glass film-source-link" data-film-embed="${escapeHtml(embedUrl)}"
          data-platform="${escapeHtml(name)}" aria-controls="film-embed-player" aria-pressed="false"
          aria-label="Смотреть здесь · ${escapeHtml(name)}">
          ${label}<i class="fas fa-play" aria-hidden="true"></i>
        </button>
        <a class="theme-button" ${external} aria-label="Открыть на площадке · ${escapeHtml(name)}" title="Открыть на площадке">
          <i class="fas fa-external-link-alt" aria-hidden="true"></i>
        </a>
      </div>
    ` : `<a class="theme-button theme-button--glass film-source-link" ${external}>
      ${label}<i class="fas fa-external-link-alt" aria-hidden="true"></i>
    </a>`;
  }).join("");
  return `
    <section class="film-sources" id="film-sources" aria-labelledby="film-sources-title" hidden>
      <div class="film-sources-content">
        <div class="film-links-header">
          <h3 id="film-sources-title" tabindex="-1">Где смотреть</h3>
          <button type="button" class="theme-button theme-button--glass" id="film-hide-sources">Свернуть</button>
        </div>
        <div class="film-embed-player" id="film-embed-player" hidden></div>
        <div class="film-sources-list${capsuleGroup ? " glass-button-group" : ""}">${sourceLinks}</div>
      </div>
    </section>
  `;
}

function setupFilmSources(container) {
  const panel = container.querySelector("#film-sources");
  if (!panel) return;
  const trigger = container.querySelector("#film-show-sources");
  const heading = panel.querySelector("#film-sources-title");
  const player = panel.querySelector("#film-embed-player");
  const playButtons = panel.querySelectorAll("[data-film-embed]");

  function closeSources() {
    player.replaceChildren();
    player.hidden = true;
    for (const button of playButtons) button.setAttribute("aria-pressed", "false");
    panel.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    trigger.focus();
  }

  trigger.addEventListener("click", () => {
    if (!panel.hidden) {
      closeSources();
      return;
    }
    panel.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    playButtons[0]?.click();
    heading.focus({ preventScroll: true });
    panel.scrollIntoView({ block: "start" });
  });
  panel.querySelector("#film-hide-sources").addEventListener("click", closeSources);

  for (const button of playButtons) {
    button.addEventListener("click", () => {
      if (button.getAttribute("aria-pressed") === "true") return;
      const embed = filmEmbedInfo(button.dataset.filmEmbed);
      if (!embed) return;
      const frame = document.createElement("iframe");
      frame.src = embed.embedUrl;
      frame.title = `Плеер · ${button.dataset.platform}`;
      frame.allow = "encrypted-media; fullscreen; picture-in-picture";
      frame.allowFullscreen = true;
      player.replaceChildren(frame);
      player.hidden = false;
      for (const item of playButtons) item.setAttribute("aria-pressed", String(item === button));
    });
  }
}

function sourceEditor(links, recording) {
  return `<details class="source-editor">
      <summary>Изменить источники</summary>
      <form>
        <label>HTTPS-ссылки или iframe VK Видео и RUTUBE, по одному на строку
          <textarea class="theme-field" rows="3" name="links">${escapeHtml(links.join("\n"))}</textarea>
        </label>
        <label>Запись совместного просмотра в Telegram
          <input class="theme-field" type="url" name="recording" value="${escapeHtml(recording)}" placeholder="https://t.me/…">
        </label>
        <button class="theme-button theme-button--capsule theme-button--primary">Сохранить</button>
        <span role="status"></span>
      </form></details>`;
}

function readSourceEditor(form, status) {
  const lines = form.elements.links.value.replace(/<iframe\b[\s\S]*?<\/iframe\s*>/gi, code => code.replace(/\r?\n/g, " "))
    .split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const links = lines.map(parseAdminFilmSource).map(info => info?.embedUrl || info?.href);
  const raw = form.elements.recording.value.trim();
  const recording = filmRecordingUrl(raw);
  if (links.length > 100 || links.some(url => !url || url.length > 2048) || (raw && !recording) || recording.length > 2048) {
    status.textContent = "Проверьте ссылки и адрес сообщения Telegram. Допустимо до 100 ссылок по 2048 символов.";
    return null;
  }
  return { links, recording };
}

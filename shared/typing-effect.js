(() => {
  const selector = 'textarea, input:not([type]), input:is([type="text"], [type="search"], [type="number"], [type="url"], [type="email"], [type="tel"])';
  const character = /^[\p{L}\p{Nd}\p{P}\p{S}]\p{M}*$/u;
  const motionDisabled = matchMedia("(prefers-reduced-motion: reduce), (forced-colors: active)");
  const preferenceKey = "smotrelki-typing-motion";
  let previousValue;
  let wave;
  let typingMotionEnabled = true;

  try {
    typingMotionEnabled = localStorage.getItem(preferenceKey) !== "off";
  } catch {
    // Keep the default when storage is unavailable.
  }
  const motionControl = document.querySelector("input[data-typing-motion]");
  if (motionControl) {
    motionControl.checked = typingMotionEnabled;
    motionControl.addEventListener("change", () => {
      typingMotionEnabled = motionControl.checked;
      if (!typingMotionEnabled) clearWave();
      try {
        localStorage.setItem(preferenceKey, typingMotionEnabled ? "on" : "off");
      } catch {
        // The selection still applies to the current page.
      }
    });
  }
  if (!Element.prototype.animate) return;

  function clearWave() {
    if (!wave) return;
    for (const glyph of wave.glyphs) glyph.animation.cancel();
    wave.input.classList.remove("is-typing");
    wave.overlay.remove();
    if (wave.positionedParent) wave.parent.classList.remove("typing-field-anchor");
    wave = null;
  }

  function startWave(input) {
    const parent = input.parentElement;
    const overlay = document.createElement("span");
    overlay.className = "typing-field-text";
    overlay.setAttribute("aria-hidden", "true");
    const line = document.createElement("span");
    line.className = "typing-field-line";
    overlay.append(line);
    const positionedParent = getComputedStyle(parent).position === "static";
    if (positionedParent) parent.classList.add("typing-field-anchor");
    parent.append(overlay);
    return { input, parent, overlay, line, positionedParent, glyphs: [] };
  }

  function positionMirror({ input, parent, overlay, line }) {
    const style = getComputedStyle(input);
    const box = input.getBoundingClientRect();
    const parentBox = parent.getBoundingClientRect();
    const multiline = input instanceof HTMLTextAreaElement;
    const width = input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const height = multiline ? input.clientHeight : box.height;
    const left = box.left - parentBox.left - parent.clientLeft + parent.scrollLeft +
      input.clientLeft + parseFloat(style.paddingLeft);
    const top = box.top - parentBox.top - parent.clientTop + parent.scrollTop +
      (multiline ? input.clientTop : 0);

    Object.assign(overlay.style, {
      left: left + "px",
      top: top + "px",
      width: width + "px",
      height: height + "px",
    });
    Object.assign(line.style, {
      left: -input.scrollLeft + "px",
      top: multiline ? parseFloat(style.paddingTop) - input.scrollTop + "px" : "50%",
      transform: multiline ? "none" : "translateY(-50%)",
      font: style.font,
      lineHeight: style.lineHeight,
      letterSpacing: style.letterSpacing,
      wordSpacing: style.wordSpacing,
      textAlign: style.textAlign,
      textIndent: style.textIndent,
      textTransform: style.textTransform,
      tabSize: style.tabSize,
      whiteSpace: multiline ? style.whiteSpace : "pre",
      overflowWrap: multiline ? style.overflowWrap : "normal",
      minWidth: "100%",
      width: multiline ? "100%" : "max-content",
    });
  }

  function drawWave(state) {
    const { input, line, glyphs } = state;
    const value = state.value;
    const text = [];
    let offset = 0;
    for (const glyph of glyphs) {
      text.push(value.slice(offset, glyph.start), glyph.slot);
      offset = glyph.end;
    }
    text.push(value.slice(offset));
    if (input instanceof HTMLTextAreaElement && value.endsWith("\n")) text.push("\u200b");
    line.replaceChildren(...text, ...glyphs.map(glyph => glyph.letter));

    const lineBox = line.getBoundingClientRect();
    for (const { slot, letter } of glyphs) {
      const box = slot.getBoundingClientRect();
      letter.style.left = (box.left - lineBox.left) + "px";
      letter.style.top = (box.top - lineBox.top + (box.height - letter.offsetHeight) / 2) + "px";
    }
  }

  function addGlyph(state, start, end, data) {
    const slot = document.createElement("span");
    slot.className = "typing-field-slot";
    slot.textContent = data;
    const letter = document.createElement("span");
    letter.className = "typing-field-letter";
    letter.textContent = data;
    const glow = "0 0 5px var(--typing-glow-core), 0 0 10px var(--typing-glow-edge)";
    const animation = letter.animate([
      { clipPath: "inset(-1em 100% -1em 0)", transform: "scale(1.14)", textShadow: glow },
      { clipPath: "inset(-1em)", transform: "scale(1.14)", textShadow: glow, offset: 0.28, easing: "ease-out" },
      { clipPath: "inset(-1em)", transform: "scale(1)", textShadow: "0 0 5px transparent, 0 0 10px transparent" },
    ], { duration: 290, fill: "both" });
    const glyph = { start, end, slot, letter, animation };
    state.glyphs.push(glyph);
    animation.onfinish = () => {
      if (wave !== state) return;
      state.glyphs.splice(state.glyphs.indexOf(glyph), 1);
      if (state.glyphs.length && state.value === state.input.value) drawWave(state);
      else clearWave();
    };
  }

  function insertionPosition(input, data) {
    if (input.selectionStart !== null) return input.selectionStart - data.length;

    // Number and email controls expose their value but do not expose a selection range.
    if (previousValue?.input !== input) return -1;
    const before = previousValue.value;
    const value = input.value;
    let start = 0;
    while (start < before.length && before[start] === value[start]) start++;
    return start;
  }

  document.addEventListener("beforeinput", ({ target }) => {
    if (target.matches(selector)) previousValue = { input: target, value: target.value };
  }, true);

  document.addEventListener("input", (event) => {
    const { target: input, data } = event;
    if (!input.matches(selector)) return;
    if (!typingMotionEnabled || motionDisabled.matches || input.matches(":disabled, [readonly]") ||
        event.isComposing || event.inputType !== "insertText" || !data ||
        getComputedStyle(input).direction !== "ltr") {
      clearWave();
      return;
    }

    const start = insertionPosition(input, data);
    const end = start + data.length;
    const value = input.value;
    if (start < 0 || value.slice(start, end) !== data) {
      clearWave();
      return;
    }

    const continuesWave = wave?.input === input && start === wave.end &&
      wave.value === value.slice(0, start) + value.slice(end);
    if (!continuesWave) clearWave();
    const animated = character.test(data);
    if (!wave && !animated) return;
    wave ??= startWave(input);
    wave.value = value;
    wave.end = end;
    if (animated) addGlyph(wave, start, end, data);
    positionMirror(wave);
    drawWave(wave);
    input.classList.add("is-typing");
  }, true);

  for (const type of ["blur", "pointerdown", "compositionstart"]) {
    document.addEventListener(type, clearWave, true);
  }
  document.addEventListener("select", ({ target }) => {
    if (wave?.input === target && target.selectionStart !== target.selectionEnd) clearWave();
  }, true);
  document.addEventListener("scroll", ({ target }) => {
    if (wave?.input === target) positionMirror(wave);
  }, true);
  window.addEventListener("resize", clearWave);
  motionDisabled.addEventListener("change", clearWave);
})();

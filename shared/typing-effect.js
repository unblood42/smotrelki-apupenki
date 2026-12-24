(() => {
  const selector = 'textarea, input:not([type]), input:is([type="text"], [type="search"], [type="number"], [type="url"], [type="email"], [type="tel"])';
  const soundUrl = new URL("../assets/typing/ink-black.wav", document.currentScript.src);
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
  setupSound("typing", 65);
  if (document.querySelector("#wheel-stage, [data-spin-sound]")) setupSound("spin", 50);
  if (!Element.prototype.animate) return;

  function setupSound(group, defaultVolume) {
    const AudioEngine = window.AudioContext || window.webkitAudioContext;
    const soundControl = document.querySelector(`input[data-${group}-sound]`);
    const volumeControl = document.querySelector(`input[data-${group}-volume]`);
    const soundKey = `smotrelki-${group}-sound`;
    const volumeKey = `smotrelki-${group}-volume`;
    let enabled = false;
    let volume = defaultVolume;
    let audio;
    const clips = { key: [0, 1, 2, 3], space: [4], delete: [5] };
    const clipDuration = 0.08;
    let download;
    let decoded;
    const previousVariant = new Map();
    let lastClick = -Infinity;

    try {
      enabled = localStorage.getItem(soundKey) === "on";
      const savedVolume = localStorage.getItem(volumeKey);
      if (savedVolume !== null && /^\d{1,3}$/.test(savedVolume)) {
        volume = Math.min(100, Number(savedVolume));
      }
    } catch {
      // Keep sound off when storage is unavailable.
    }

    function prepareAudio() {
      audio ??= new AudioEngine();
      return audio.state === "running" ? Promise.resolve() : audio.resume();
    }

    function fetchSamples() {
      download ??= fetch(soundUrl).then((response) => {
        if (!response.ok) throw new Error("Keyboard audio unavailable");
        return response.arrayBuffer();
      }).catch((error) => {
        download = null;
        throw error;
      });
      return download;
    }

    function loadSamples() {
      decoded ??= fetchSamples().then((data) => audio.decodeAudioData(data.slice(0))).catch((error) => {
        decoded = null;
        throw error;
      });
      return decoded;
    }

    if (volumeControl) {
      const reading = volumeControl.parentElement.querySelector("output");
      const showVolume = () => {
        reading.value = `${volume}%`;
        volumeControl.setAttribute("aria-valuetext", reading.value);
        volumeControl.style.setProperty("--range-progress", reading.value);
      };
      volumeControl.value = volume;
      volumeControl.disabled = !enabled || !AudioEngine;
      showVolume();
      volumeControl.addEventListener("input", () => {
        volume = volumeControl.valueAsNumber;
        showVolume();
      });
      volumeControl.addEventListener("change", () => {
        try {
          localStorage.setItem(volumeKey, String(volume));
        } catch {
          // The selection still applies to the current page.
        }
      });
    }

    if (soundControl) {
      soundControl.checked = enabled && Boolean(AudioEngine);
      soundControl.disabled = !AudioEngine;
      soundControl.addEventListener("change", (event) => {
        enabled = soundControl.checked;
        if (volumeControl) volumeControl.disabled = !enabled;
        try {
          localStorage.setItem(soundKey, enabled ? "on" : "off");
        } catch {
          // The selection still applies to the current page.
        }
        if (enabled && event.isTrusted) {
          Promise.resolve().then(prepareAudio).then(loadSamples).catch(() => {});
        }
      });
    }
    if (!AudioEngine) return;

    if (group === "spin") {
      let sample;
      const active = new Set();
      const warmup = () => {
        if (enabled && volume) fetchSamples().catch(() => {});
      };
      warmup();
      window.addEventListener("storage", (event) => {
        if (event.key === soundKey) enabled = event.newValue === "on";
        if (event.key === volumeKey) volume = Number(event.newValue ?? defaultVolume);
        warmup();
      });
      window.spinClicks = {
        get enabled() { return enabled && volume > 0; },
        async prepare() {
          if (!enabled || !volume) return;
          try {
            const ready = prepareAudio();
            [sample] = await Promise.all([loadSamples(), ready]);
          } catch {
            sample = null;
          }
        },
        play(delay, density) {
          if (!enabled || !volume || !sample || document.hidden) return;
          const source = audio.createBufferSource();
          source.buffer = sample;
          source.playbackRate.value = 1.28;
          const gain = audio.createGain();
          gain.gain.value = volume * 0.018 / Math.sqrt(density);
          source.connect(gain).connect(audio.destination);
          active.add(source);
          source.onended = () => {
            active.delete(source);
            source.disconnect();
            gain.disconnect();
          };
          source.start(audio.currentTime + delay, clipDuration, clipDuration);
        },
        stop() {
          for (const source of active) source.stop();
          active.clear();
        },
      };
      return;
    }

    function nextClick(kind) {
      const variants = clips[kind];
      if (variants.length === 1) return variants[0];
      const previous = previousVariant.get(kind);
      let index = Math.floor(Math.random() * (variants.length - Number(previous !== undefined)));
      if (previous !== undefined && index >= previous) index++;
      previousVariant.set(kind, index);
      return variants[index];
    }

    document.addEventListener("focusin", (event) => {
      if (enabled && event.target.matches(selector)) fetchSamples().catch(() => {});
    });

    document.addEventListener("input", async (event) => {
      if (!enabled || !volume || !event.isTrusted || event.isComposing || !event.target.matches(selector)) return;
      const isDeletion = /^delete(?:Content|Word|SoftLine|HardLine)(?:Backward|Forward)$/.test(event.inputType);
      if (event.inputType !== "insertText" && !isDeletion) return;

      const triggeredAt = performance.now();
      try {
        const ready = prepareAudio();
        const [buffer] = await Promise.all([loadSamples(), ready]);
        if (!enabled || !volume || performance.now() - triggeredAt > 150 || audio.currentTime - lastClick < 0.035) return;
        const source = audio.createBufferSource();
        const kind = isDeletion ? "delete" : event.data === " " ? "space" : "key";
        source.buffer = buffer;
        const gain = audio.createGain();
        gain.gain.value = volume * 0.024;
        source.connect(gain).connect(audio.destination);
        source.addEventListener("ended", () => {
          source.disconnect();
          gain.disconnect();
        }, { once: true });
        source.start(0, nextClick(kind) * clipDuration, clipDuration);
        lastClick = audio.currentTime;
      } catch {
        // Text input remains usable when the browser blocks audio.
      }
    }, true);
  }

  function clearWave() {
    if (!wave) return;
    for (const glyph of wave.glyphs) glyph.animation.cancel();
    wave.input.classList.remove("typing-active");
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
    // Let the same native control lay out the existing text, including soft wraps.
    const copy = document.createElement(input.localName);
    if (input instanceof HTMLInputElement) copy.type = "text";
    else copy.wrap = input.wrap;
    copy.readOnly = true;
    copy.setAttribute("form", "");
    copy.inert = true;
    copy.tabIndex = -1;
    copy.className = "typing-native-copy";
    overlay.append(copy, line);
    const positionedParent = getComputedStyle(parent).position === "static";
    if (positionedParent) parent.classList.add("typing-field-anchor");
    parent.append(overlay);
    return { input, parent, overlay, line, copy, positionedParent, glyphs: [] };
  }

  function positionMirror({ input, parent, overlay, line, copy }) {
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
    const typography = {
      fontFamily: style.fontFamily,
      fontSize: style.fontSize,
      fontStyle: style.fontStyle,
      fontWeight: style.fontWeight,
      fontStretch: style.fontStretch,
      fontVariant: style.fontVariant,
      fontKerning: style.fontKerning,
      fontFeatureSettings: style.fontFeatureSettings,
      fontVariationSettings: style.fontVariationSettings,
      fontOpticalSizing: style.fontOpticalSizing,
      lineHeight: style.lineHeight,
      letterSpacing: style.letterSpacing,
      wordSpacing: style.wordSpacing,
      textAlign: style.textAlign,
      textIndent: style.textIndent,
      textTransform: style.textTransform,
      tabSize: style.tabSize,
    };
    Object.assign(copy.style, typography, {
      left: -(input.clientLeft + parseFloat(style.paddingLeft)) + "px",
      top: multiline ? -input.clientTop + "px" : "0",
      width: style.width,
      height: style.height,
      padding: style.padding,
      borderWidth: style.borderWidth,
      overflow: style.overflow,
      scrollbarGutter: style.scrollbarGutter,
    });
    if (copy.value !== input.value) copy.value = input.value;
    copy.scrollTop = input.scrollTop;
    copy.scrollLeft = input.scrollLeft;
    Object.assign(line.style, typography, {
      left: -input.scrollLeft + "px",
      top: multiline ? parseFloat(style.paddingTop) - input.scrollTop + "px" : "50%",
      transform: multiline ? "none" : "translateY(-50%)",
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
    const copyBox = state.copy.getBoundingClientRect();
    const holes = [];
    for (const { slot, letter } of glyphs) {
      const box = slot.getBoundingClientRect();
      const x = box.left - copyBox.left;
      const y = box.top - copyBox.top;
      holes.push(`M${x} ${y}h${box.width}v${box.height}h-${box.width}Z`);
      letter.style.left = (box.left - lineBox.left) + "px";
      letter.style.top = (box.top - lineBox.top + (box.height - letter.offsetHeight) / 2) + "px";
    }
    state.copy.style.clipPath = `path(evenodd, "M0 0H${copyBox.width}V${copyBox.height}H0Z ${holes.join(" ")}")`;
    input.classList.add("typing-active");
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
    if (!typingMotionEnabled || motionDisabled.matches || !CSS.supports("clip-path", 'path(evenodd, "M0 0H1V1Z")') ||
        input.matches(":disabled, [readonly]") ||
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
  }, true);

  for (const type of ["blur", "pointerdown", "compositionstart"]) {
    document.addEventListener(type, clearWave, true);
  }
  document.addEventListener("select", ({ target }) => {
    if (wave?.input === target && target.selectionStart !== target.selectionEnd) clearWave();
  }, true);
  document.addEventListener("scroll", ({ target }) => {
    if (wave?.input === target) {
      positionMirror(wave);
      drawWave(wave);
    }
  }, true);
  window.addEventListener("resize", clearWave);
  motionDisabled.addEventListener("change", clearWave);
})();

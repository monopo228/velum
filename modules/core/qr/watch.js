// Runs on every page, so it does nothing until there is a candidate: a picture
// under a resting pointer, a paused video, or a visible video that is playing.
(() => {
  if (globalThis.velaQr) return;
  globalThis.velaQr = true;

  const REST_MS = 180;                       // The pointer has to stop on the picture.
  const MIN_SIDE = 40;
  const FIRST_MS = 1500, LAST_MS = 30000;    // Playing video: delays double while nothing is found.
  const FOUND_MS = 5000;
  const SIDE = {hover: 1400, paused: 1280, playing: 640};

  const results = new WeakMap();   // element -> {key, codes, misses, after}
  const videos = new Map();        // playing video -> {delay, timer}
  let rest, x = 0, y = 0, lastTarget, canvas;

  const boxOf = element => element.getBoundingClientRect();
  const onScreen = ({left, top, right, bottom, width, height}) =>
    width >= MIN_SIDE && height >= MIN_SIDE && right > 0 && bottom > 0 && left < innerWidth && top < innerHeight;

  function candidateAt() {
    for (const element of document.elementsFromPoint(x, y)) {
      const name = element.localName;
      if (name === 'img' || name === 'video' || name === 'canvas') return element;
      const {width, height} = boxOf(element);
      const squarish = width >= 60 && width <= 700 && Math.abs(width - height) < width * 0.25;
      if (squarish && (name === 'svg' || getComputedStyle(element).backgroundImage.startsWith('url('))) return element;
      if (element.shadowRoot) {
        const inner = element.shadowRoot.elementsFromPoint(x, y).find(e => /^(img|video|canvas)$/.test(e.localName));
        if (inner) return inner;
      }
    }
  }

  function grab(element, side) {
    const width = element.videoWidth || element.naturalWidth || element.width;
    const height = element.videoHeight || element.naturalHeight || element.height;
    if (!width || !height) return null;
    const scale = Math.min(1, side / Math.max(width, height));
    canvas ??= document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';  // Transparent pictures are dark on nothing.
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(element, 0, 0, canvas.width, canvas.height);
    // Throws for pictures from another site; the canvas is then unusable.
    return canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
  }

  async function scan(element, reason) {
    const box = boxOf(element);
    if (!onScreen(box)) return [];
    const message = {target: 'qr', type: 'scan', playing: reason === 'playing'};
    const drawable = /^(img|video|canvas)$/.test(element.localName);
    try {
      if (drawable) message.pixels = grab(element, SIDE[reason]);
      if (drawable && !message.pixels) return [];
    } catch {
      canvas = undefined;
    }
    let whole = Boolean(message.pixels);
    if (!whole) {
      if (element.localName === 'img') {
        message.url = element.currentSrc;
        whole = true;
      }
      // Its place on the screen, for what cannot be read or downloaded.
      const left = Math.max(0, box.left), top = Math.max(0, box.top);
      message.area = {x: left / innerWidth, y: top / innerHeight,
        width: (Math.min(innerWidth, box.right) - left) / innerWidth,
        height: (Math.min(innerHeight, box.bottom) - top) / innerHeight};
    }
    const reply = await chrome.runtime.sendMessage(message).catch(() => null);
    if (reply?.result?.off) return null;
    return reply?.result?.codes ?? [];
  }

  const keyOf = element => {
    const {width, height} = boxOf(element);
    return `${element.currentSrc ?? ''}|${Math.round(width)}x${Math.round(height)}|${element.localName === 'video' ? element.currentTime : ''}`;
  };

  async function look(element, reason) {
    const key = keyOf(element);
    let entry = results.get(element);
    if (entry?.key === key && (entry.codes?.length || performance.now() < entry.after)) {
      if (entry.codes?.length) present(element, entry.codes, reason);
      return entry.codes;
    }
    const misses = entry?.key === key ? entry.misses + 1 : 0;
    results.set(element, entry = {key, misses, codes: [], after: Infinity});
    const codes = await scan(element, reason);
    entry.codes = codes ?? [];
    // Pictures do not change; canvases, lazy pictures and backgrounds may.
    entry.after = performance.now() + Math.min(60000, 2000 * 2 ** misses);
    if (codes?.length && element.isConnected) present(element, codes, reason);
    return codes;
  }

  const present = (element, codes, reason) =>
    globalThis.velaQrUi?.show(element, codes, reason === 'hover' ? {x, y} : null);

  function rested() {
    const element = candidateAt();
    if (!element) return;
    if (videos.has(element)) plan(element, 0, FIRST_MS);
    else look(element, 'hover');
  }

  addEventListener('pointerover', event => {
    x = event.clientX;
    y = event.clientY;
    const target = event.composedPath()[0];
    if (target === lastTarget) return;
    lastTarget = target;
    clearTimeout(rest);
    rest = setTimeout(rested, REST_MS);
  }, {capture: true, passive: true});
  addEventListener('pointerout', event => {
    if (event.relatedTarget) return;
    clearTimeout(rest);
    lastTarget = undefined;
  }, {capture: true, passive: true});

  // delay: until the next look; later: the pause after it if nothing is found.
  function plan(video, delay, later) {
    const state = videos.get(video);
    if (!state) return;
    clearTimeout(state.timer);
    state.timer = setTimeout(() => requestIdleCallback(() => tick(video, later), {timeout: 1000}), delay);
  }

  async function tick(video, later) {
    if (!videos.has(video)) return;
    if (video.paused || video.ended || !video.isConnected) return videos.delete(video);
    if (document.hidden) return;  // visibilitychange starts it again.
    let next = Math.min(LAST_MS, later * 2);
    if (video.readyState >= 2 && boxOf(video).width >= 160 && onScreen(boxOf(video))) {
      const codes = await scan(video, 'playing');
      if (codes === null) return videos.delete(video);  // Switched off in the settings.
      if (!videos.has(video)) return;  // Paused meanwhile: that frame has its own look.
      if (codes.length) {
        present(video, codes, 'playing');
        next = FOUND_MS / 2;
      } else {
        globalThis.velaQrUi?.hide(video);
      }
    }
    plan(video, later, next);
  }

  addEventListener('playing', ({target}) => {
    if (target.localName !== 'video') return;
    // Also fires when a video loops or resumes after buffering: keep the marker.
    if (!videos.has(target)) {
      globalThis.velaQrUi?.hide(target);
      videos.set(target, {});
    }
    plan(target, FIRST_MS, FIRST_MS * 2);
  }, true);
  addEventListener('seeked', ({target}) => {
    if (target.localName !== 'video') return;
    if (videos.has(target)) plan(target, FIRST_MS, FIRST_MS * 2);
    else if (target.paused && target.currentTime > 0) look(target, 'paused');
  }, true);
  addEventListener('pause', ({target}) => {
    if (target.localName !== 'video') return;
    clearTimeout(videos.get(target)?.timer);
    videos.delete(target);
    if (!target.ended && !document.hidden) look(target, 'paused');
  }, true);
  document.addEventListener('visibilitychange', () => {
    for (const [video, {timer}] of videos) {
      if (document.hidden) clearTimeout(timer);
      else plan(video, FIRST_MS, FIRST_MS * 2);
    }
  });
})();

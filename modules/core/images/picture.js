// Draws the translation over a picture. Injected on demand.
(() => {
  if (globalThis.velaPicture) return;
  const shown = new WeakMap();  // img -> overlay
  let x = 0, y = 0;
  addEventListener('contextmenu', event => { x = event.clientX; y = event.clientY; }, {capture: true, passive: true});

  const find = url => [...document.images].filter(image => image.currentSrc === url || image.src === url)
      .sort((a, b) => distance(a) - distance(b))[0];
  const distance = image => {
    const r = image.getBoundingClientRect();
    return r.width && r.height ? Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y) : Infinity;
  };
  const STYLE = `:host{all:initial!important}
    .layer{position:absolute;overflow:hidden;pointer-events:none;container-type:size}
    .part{position:absolute;display:flex;align-items:center;justify-content:center;text-align:center;overflow:hidden;border-radius:3px;
      font-family:"Segoe UI",system-ui,sans-serif;font-weight:500;line-height:1.16;overflow-wrap:anywhere;pointer-events:auto;user-select:text}
    .bar{position:absolute;top:8px;left:8px;display:flex;gap:4px;align-items:center;padding:4px 5px 4px 11px;border-radius:10px;background:#131d33e8;color:#fff;
      font:13px/1.4 "Segoe UI",system-ui,sans-serif;pointer-events:auto}
    button{all:unset;cursor:pointer;padding:3px 8px;border-radius:7px} button:hover{background:#ffffff26} button:focus-visible{outline:2px solid #4db5ff}`;

  function overlay(image) {
    shown.get(image)?.remove();
    const host = document.createElement('vela-picture');
    const root = host.attachShadow({mode: 'closed'});
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(STYLE);
    root.adoptedStyleSheets = [sheet];
    const layer = root.appendChild(document.createElement('div'));
    layer.className = 'layer';
    layer.style.zIndex = 2147483000;
    const bar = document.createElement('div');
    bar.className = 'bar';
    bar.setAttribute('role', 'status');
    const label = bar.appendChild(document.createElement('span'));
    const button = (text, action) => {
      const node = bar.appendChild(document.createElement('button'));
      node.textContent = text;
      node.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); action(node); });
      return node;
    };
    const parts = layer.appendChild(document.createElement('div'));
    layer.append(bar);
    document.documentElement.append(host);
    const place = () => {
      if (!image.isConnected) return remove();
      const r = image.getBoundingClientRect();
      layer.style.left = `${r.left + scrollX}px`;
      layer.style.top = `${r.top + scrollY}px`;
      layer.style.width = `${r.width}px`;
      layer.style.height = `${r.height}px`;
    };
    const size = new ResizeObserver(place);
    size.observe(image);
    size.observe(document.documentElement);
    const remove = () => { size.disconnect(); host.remove(); shown.delete(image); };
    shown.set(image, {remove});
    place();
    return {parts, label, button, remove, bar};
  }

  // The picture may be fitted into its element: contain, cover or stretched.
  function fitted(image, width, height) {
    const box = image.getBoundingClientRect(), fit = getComputedStyle(image).objectFit;
    if (!/^(contain|cover|scale-down)$/.test(fit)) return {left: 0, top: 0, x: box.width / width, y: box.height / height};
    const scale = fit === 'cover' ? Math.max(box.width / width, box.height / height) : Math.min(box.width / width, box.height / height);
    return {left: (box.width - width * scale) / 2, top: (box.height - height * scale) / 2, x: scale, y: scale};
  }
  function pixels(image) {
    try {
      const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
      canvas.getContext('2d').drawImage(image, 0, 0);
      const plain = document.createElement('canvas');
      plain.width = canvas.width;
      plain.height = canvas.height;
      plain.getContext('2d').drawImage(image, 0, 0);
      return plain.toDataURL('image/png').split(',')[1];
    } catch { return undefined; }  // A picture from another site: the browser downloads it itself.
  }

  async function start(url) {
    const image = find(url);
    if (!image) throw new Error($t('Картинка не найдена на странице'));
    const {parts, label, button, remove, bar} = overlay(image);
    label.textContent = $t('Распознаю текст…');
    const reply = await chrome.runtime.sendMessage({target: 'translate', type: 'picture', pixels: pixels(image), url});
    if (!reply?.ok || !reply.result.parts.length) {
      label.textContent = reply?.ok ? $t('Текст на картинке не найден') : reply?.error ?? $t('Не удалось прочитать картинку');
      setTimeout(remove, 3500);
      return;
    }
    const {width, height, parts: found} = reply.result;
    const at = fitted(image, width, height), box = image.getBoundingClientRect();
    for (const {text, translated, box: [x0, y0, x1, y1], back, front, lines} of found) {
      const node = parts.appendChild(document.createElement('div'));
      node.className = 'part';
      node.textContent = translated;
      node.title = text;
      const w = (x1 - x0) * at.x + 6, h = (y1 - y0) * at.y + 4;
      Object.assign(node.style, {left: `${(at.left + x0 * at.x - 3) / box.width * 100}%`, top: `${(at.top + y0 * at.y - 2) / box.height * 100}%`,
        width: `${w / box.width * 100}%`, height: `${h / box.height * 100}%`, background: `rgb(${back})`, color: `rgb(${front})`});
      // The largest size at which the translation fits the place of the original.
      let size = Math.min(h / lines / 1.05, 90);
      const fits = () => node.scrollHeight <= node.clientHeight + 1 && node.scrollWidth <= node.clientWidth + 1;
      do node.style.fontSize = `${size}px`; while (!fits() && (size *= 0.93) > 7);
      node.style.fontSize = `${size / box.width * 100}cqw`;
    }
    label.textContent = $t('Картинка переведена');
    button($t('Оригинал'), node => {
      parts.hidden = !parts.hidden;
      parts.style.display = parts.hidden ? 'none' : '';
      node.textContent = parts.hidden ? $t('Перевод') : $t('Оригинал');
    });
    button('✕', remove).setAttribute('aria-label', $t('Убрать перевод'));
    bar.style.opacity = '.92';
  }
  globalThis.velaPicture = {start: url => start(url).catch(error => console.warn('[vela] picture', error))};
})();

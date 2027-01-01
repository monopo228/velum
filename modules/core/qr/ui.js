// Marker and card for found codes. Injected only after something was found.
(() => {
  if (globalThis.velaQrUi) return;

  const STYLE = `
    :host{all:initial!important;color-scheme:light dark!important}
    *{box-sizing:border-box}
    .layer{position:fixed;inset:0;width:auto;height:auto;margin:0;padding:0;border:0;background:none;overflow:visible;pointer-events:none;
      font:13px/1.45 "Segoe UI",system-ui,sans-serif;color:light-dark(#121b2c,#e9eef7)}
    .mark{position:absolute;pointer-events:auto;font:600 11px/1 "Segoe UI",system-ui,sans-serif;padding:5px 7px;border:0;border-radius:7px;
      background:#2563eb;color:#fff;box-shadow:0 1px 6px #0006;cursor:pointer}
    .card{position:absolute;pointer-events:auto;width:max-content;max-width:min(360px,calc(100vw - 16px));padding:10px 12px;border-radius:12px;
      border:1px solid light-dark(#0002,#fff3);background:var(--glass-color,light-dark(#fff,#1c2842));backdrop-filter:var(--glass-blur,none);box-shadow:0 6px 24px #0005}
    .host{font-weight:600;overflow-wrap:anywhere}
    .text{max-height:140px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text}
    .host+.text{opacity:.75;font-size:12px}
    .row{display:flex;gap:4px;margin:8px -6px -4px}
    .row button{font:inherit;color:inherit;background:transparent;border:0;border-radius:8px;height:28px;padding:0 9px;cursor:pointer}
    .row button:hover{background:light-dark(#0000000f,#ffffff1a)}
    .row button.main{color:light-dark(#0069c7,#4db5ff);font-weight:600}
    :focus-visible{outline:2px solid #0191fd;outline-offset:2px}
    .toast{position:absolute;left:50%;top:16px;translate:-50% 0;padding:8px 14px;border-radius:10px;
      background:var(--glass-color,light-dark(#fff,#1c2842));backdrop-filter:var(--glass-blur,none);border:1px solid light-dark(#0002,#fff3);box-shadow:0 4px 18px #0004}`;

  let host, layer, items = [], source, card, closing;
  let pointerX = -1, pointerY = -1;
  let gone = false;  // The code left the video while its card is being read.

  function element(tag, properties = {}, ...children) {
    const node = Object.assign(document.createElement(tag), properties);
    node.append(...children);
    return node;
  }

  function open() {
    if (host?.isConnected) return;
    host = document.createElement('vela-qr');
    const root = host.attachShadow({mode: 'closed'});
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(STYLE);
    root.adoptedStyleSheets = [sheet];
    $glass(root);
    layer = root.appendChild(element('div', {className: 'layer', lang: $t.language, popover: 'manual'}));
    layer.addEventListener('keydown', event => {
      if (event.key === 'Escape') close();
      event.stopPropagation();
    });
    document.documentElement.append(host);
    layer.showPopover();
  }

  function close() {
    host?.remove();
    host = layer = card = source = undefined;
    items = [];
    gone = false;
  }

  // Rectangle the picture itself takes inside its element.
  function pictureBox(target) {
    if (!target) return {left: 0, top: 0, width: innerWidth, height: innerHeight};
    const box = target.getBoundingClientRect();
    const width = target.videoWidth || target.naturalWidth, height = target.videoHeight || target.naturalHeight;
    const fit = getComputedStyle(target).objectFit;
    if (!width || !height || !/contain|cover|scale-down/.test(fit)) return box;
    const scale = Math[fit === 'cover' ? 'max' : 'min'](box.width / width, box.height / height);
    return {left: box.left + (box.width - width * scale) / 2, top: box.top + (box.height - height * scale) / 2,
      width: width * scale, height: height * scale};
  }

  function place() {
    if (!layer) return;
    if (source && !source.isConnected) return close();
    const box = pictureBox(source);
    for (const item of items) {
      const xs = item.code.points.map(([x]) => box.left + x * box.width);
      const ys = item.code.points.map(([, y]) => box.top + y * box.height);
      item.area = {left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys)};
      const {left, top, right, bottom} = item.area;
      item.mark.hidden = right < 0 || bottom < 0 || left > innerWidth || top > innerHeight;
      item.mark.style.left = `${Math.max(2, Math.min(left, innerWidth - 34))}px`;
      item.mark.style.top = `${Math.max(2, top - 24)}px`;
    }
    if (card) placeCard();
  }

  function placeCard() {
    const {left, top, bottom} = card.item.area;
    const {width, height} = card.node.getBoundingClientRect();
    const below = bottom + 8 + height < innerHeight;
    card.node.style.left = `${Math.max(8, Math.min(left, innerWidth - width - 8))}px`;
    card.node.style.top = `${Math.max(8, below ? bottom + 8 : Math.min(top, innerHeight) - height - 30)}px`;
  }

  function showCard(item) {
    clearTimeout(closing);
    if (card?.item === item) return;
    card?.node.remove();
    const {text, link} = item.code;
    const node = element('div', {className: 'card', role: 'dialog', ariaLabel: $t('Содержимое QR-кода')});
    // The real host in ASCII: look-alike letters and user@host tricks show up.
    if (link) node.append(element('div', {className: 'host', textContent: new URL(link).host}));
    node.append(element('div', {className: 'text', textContent: link ?? text, tabIndex: 0}));
    const row = node.appendChild(element('div', {className: 'row'}));
    const button = (label, action, className = '') => {
      const control = row.appendChild(element('button', {type: 'button', textContent: label, className}));
      control.addEventListener('click', event => {
        event.stopPropagation();
        if (event.isTrusted) action(control);
      });
    };
    if (link) {
      button($t('Открыть в новой вкладке'), () =>
        chrome.runtime.sendMessage({target: 'qr', type: 'open', url: link}), 'main');
    }
    button(link ? $t('Копировать адрес') : $t('Копировать'), async control => {
      await write(link ?? text);
      control.textContent = $t('Скопировано');
    });
    layer.append(node);
    card = {item, node};
    placeCard();
  }

  function hideCard() {
    card?.node.remove();
    card = undefined;
    if (gone) close();
  }

  async function write(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {  // Plain http pages have no clipboard API.
      const listener = event => {
        event.clipboardData.setData('text/plain', text);
        event.preventDefault();
        event.stopImmediatePropagation();
      };
      addEventListener('copy', listener, {capture: true, once: true});
      document.execCommand('copy');
      removeEventListener('copy', listener, {capture: true});
    }
  }

  const inside = ({left, top, right, bottom}, x, y, margin = 6) =>
    x >= left - margin && x <= right + margin && y >= top - margin && y <= bottom + margin;

  addEventListener('pointermove', event => {
    const {clientX: x, clientY: y} = event;
    [pointerX, pointerY] = [x, y];
    if (!layer) return;
    const item = items.find(({area}) => inside(area, x, y));
    if (item) return showCard(item);
    if (card && (event.target === host || inside(card.node.getBoundingClientRect(), x, y, 14))) {
      clearTimeout(closing);
      closing = undefined;
    } else if (card && !closing) {
      closing = setTimeout(() => { closing = undefined; hideCard(); }, 500);
    }
  }, {capture: true, passive: true});
  addEventListener('scroll', place, {capture: true, passive: true});
  addEventListener('resize', place, {passive: true});

  function show(target, codes, pointer) {
    const same = source === target && items.length === codes.length &&
        items.every(({code}, i) => code.text === codes[i].text);
    if (!same || !host?.isConnected) {
      close();
      open();
      source = target;
      items = codes.map(code => {
        const mark = layer.appendChild(element('button', {type: 'button', className: 'mark', textContent: 'QR',
          title: $t('Содержимое QR-кода'), ariaLabel: $t('Показать содержимое QR-кода')}));
        const item = {code, mark};
        mark.addEventListener('focus', () => showCard(item));
        mark.addEventListener('pointerenter', () => showCard(item));
        mark.addEventListener('click', event => { event.stopPropagation(); showCard(item); });
        return item;
      });
    } else {
      items.forEach((item, i) => { item.code = codes[i]; });
    }
    gone = false;
    place();
    // A code in a video can appear under a pointer that is already there.
    pointer ??= {x: pointerX, y: pointerY};
    const under = items.find(({area}) => inside(area, pointer.x, pointer.y));
    if (under) showCard(under);
  }

  globalThis.velaQrUi = {
    show,
    hide(target) {
      if (source !== target) return;
      if (card) gone = true; else close();
    },
    // Codes found on the whole visible area; they leave with the first scroll.
    showScreen(codes) {
      if (codes.length) {
        show(null, codes, null);
        showCard(items[0]);
        items[0].mark.focus({preventScroll: true});
        addEventListener('scroll', close, {capture: true, once: true});
        return;
      }
      close();
      open();
      layer.append(element('div', {className: 'toast', role: 'status', textContent: $t('QR-коды на экране не найдены')}));
      setTimeout(close, 2500);
    },
  };
})();

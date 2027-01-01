// Page part of the reader, injected on demand. Classic script: content scripts
// cannot be ES modules without exposing files to every site.
(() => {
  if (globalThis.velaSpeech) return;

  const SKIP = 'script,style,noscript,template,svg,math,canvas,iframe,object,select,textarea,input,button,nav,[aria-hidden="true"],[hidden],sup.reference,.mw-editsection';
  let blocks = [];   // [{text, nodes: [{node, offset, from, to}]}]
  let ranges = [];
  let host, ui, state, userScroll = 0, standalone = false;

  const send = (type, payload = {}) =>
    chrome.runtime.sendMessage({target: 'speech', type, ...payload}).catch(() => {});

  const styles = new WeakMap();
  const isInline = element => {
    let inline = styles.get(element);
    if (inline === undefined) {
      const {display, visibility} = getComputedStyle(element);
      inline = display === 'none' || visibility === 'hidden' ? null : /^inline|^contents|^ruby/.test(display);
      styles.set(element, inline);
    }
    return inline;
  };

  // Text nodes accepted by `take`, grouped by the nearest block element.
  function gather(root, take) {
    const groups = [];
    let container = null;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
        if (node.matches(SKIP) || isInline(node) === null) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }});
    for (let node = walker.currentNode; node; node = walker.nextNode()) {
      if (node.nodeType !== Node.TEXT_NODE) {
        if (node.localName === 'br' && groups.length) container = null;
        continue;
      }
      const piece = take(node);
      if (!piece || piece.from >= piece.to) continue;
      let block = node.parentElement;
      while (block && block !== document.body && isInline(block)) block = block.parentElement;
      if (block !== container || !groups.length) {
        groups.push({text: '', nodes: []});
        container = block;
      }
      const group = groups.at(-1);
      group.nodes.push({node, offset: group.text.length, ...piece});
      group.text += node.data.slice(piece.from, piece.to);
    }
    return groups.filter(group => /[\p{L}\p{N}]/u.test(group.text));
  }

  function fromSelection() {
    const selection = getSelection();
    if (!selection.rangeCount || selection.isCollapsed) return [];
    const range = selection.getRangeAt(0);
    const root = range.commonAncestorContainer;
    const top = root.nodeType === Node.TEXT_NODE ? root.parentElement : root;
    return gather(top, node => range.intersectsNode(node) && {
      from: node === range.startContainer ? range.startOffset : 0,
      to: node === range.endContainer ? range.endOffset : node.length});
  }

  // Readability works on a copy; marks let its answer be mapped back to the
  // elements that are really on the page.
  function fromArticle() {
    const copy = document.cloneNode(true);
    const originals = [...document.querySelectorAll('*')];
    const clones = [...copy.querySelectorAll('*')];
    if (originals.length !== clones.length) return [];
    clones.forEach((element, i) => element.setAttribute('data-vela-i', i));
    const article = new Readability(copy, {serializer: element => element, charThreshold: 250}).parse();
    if (!article?.content) return [];
    const parents = new Set();
    const walker = document.createTreeWalker(article.content, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      if (!walker.currentNode.data.trim()) continue;
      const marked = walker.currentNode.parentElement?.closest('[data-vela-i]');
      if (marked) parents.add(originals[marked.getAttribute('data-vela-i')]);
    }
    const heading = [...document.querySelectorAll('h1')].find(h => article.title?.includes(h.textContent.trim()));
    heading?.querySelectorAll('*').forEach(element => parents.add(element));
    if (heading?.textContent.trim()) parents.add(heading);
    return gather(document.body, node => parents.has(node.parentElement) && {from: 0, to: node.length});
  }

  function collect(mode) {
    blocks = mode === 'article' ? fromArticle() : fromSelection();
    const lang = getSelection().anchorNode?.parentElement?.closest('[lang]')?.lang || document.documentElement.lang;
    if (blocks.length) return {blocks: blocks.map(block => block.text), lang};
    const field = document.activeElement;
    if (mode === 'selection' && /^(textarea|input)$/.test(field?.localName) && field.type !== 'password') {
      const text = field.value.slice(field.selectionStart, field.selectionEnd);
      if (text) return {blocks: text.split(/\n+/), lang};
    }
    return {blocks: [], lang};
  }

  function rangeOf({block, start, end}) {
    const group = blocks[block];
    if (!group) return null;
    const locate = (position, last) => {
      const entry = group.nodes.findLast(({offset}) => last ? offset < position : offset <= position);
      return entry && [entry.node, Math.min(entry.node.length, entry.from + position - entry.offset)];
    };
    const from = locate(start, false), to = locate(end, true);
    if (!from || !to) return null;
    const range = new Range();
    range.setStart(...from);
    range.setEnd(...to);
    return range;
  }

  const highlightSheet = new CSSStyleSheet();
  highlightSheet.replaceSync('::highlight(vela-speech){background-color:#ffd54a99;color:inherit}' +
      '@media (prefers-color-scheme:dark){::highlight(vela-speech){background-color:#b8860b99}}');

  function highlight(index) {
    CSS.highlights.delete('vela-speech');
    if (index === null || !ranges[index]) return;
    let range;
    try {
      range = rangeOf(ranges[index]);
    } catch {}  // The page replaced its text meanwhile.
    if (!range?.startContainer.isConnected) return;
    if (!document.adoptedStyleSheets.includes(highlightSheet)) {
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, highlightSheet];
    }
    CSS.highlights.set('vela-speech', new Highlight(range));
    const box = range.getBoundingClientRect();
    const hidden = box.bottom < 60 || box.top > innerHeight - 90;
    if (state?.follow && hidden && Date.now() - userScroll > 4000) {
      range.startContainer.parentElement?.scrollIntoView({block: 'center',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
    }
  }
  for (const type of ['wheel', 'touchmove']) {
    addEventListener(type, () => { userScroll = Date.now(); }, {passive: true, capture: true});
  }

  const CSS_TEXT = `
    :host{all:initial!important;color-scheme:light dark!important}
    *{box-sizing:border-box}
    .bar{position:fixed;inset:auto 16px 16px auto;margin:0;padding:4px 6px;border:1px solid light-dark(#0002,#fff3);
      border-radius:12px;display:flex;align-items:center;gap:2px;font:13px/1.3 "Segoe UI",system-ui,sans-serif;
      background:var(--glass-color,light-dark(#fff,#1c2842));backdrop-filter:var(--glass-blur,none);color:light-dark(#121b2c,#e9eef7);box-shadow:0 4px 18px #0003;max-width:calc(100vw - 32px)}
    .bar.window{inset:8px;box-shadow:none;border:0;justify-content:center}
    button,select{font:inherit;color:inherit;background:transparent;border:0;border-radius:8px;height:30px;cursor:pointer}
    button{width:30px;padding:0;display:grid;place-items:center}
    select{padding:0 4px;max-width:104px}
    option{background:light-dark(#fff,#1c2842);color:inherit}
    button:hover,select:hover{background:light-dark(#0000000f,#ffffff1a)}
    :focus-visible{outline:2px solid #0191fd;outline-offset:1px}
    svg{width:16px;height:16px;fill:currentColor}
    .count{padding:0 6px;opacity:.7;font-variant-numeric:tabular-nums;white-space:nowrap}
    .notice{max-width:180px;padding:0 6px;font-size:11px;opacity:.8}
    .notice:empty{display:none}
    .offer{width:auto;padding:0 12px;margin:0 4px;white-space:nowrap;background:#0191fd!important;color:#fff}
    [hidden]{display:none!important}`;
  const ICONS = {
    previous: 'M3 2h2v12H3zM14 2v12L6 8z', next: 'M11 2h2v12h-2zM2 2v12l8-6z',
    play: 'M4 2v12l10-6z', pause: 'M3 2h4v12H3zM9 2h4v12H9z',
    close: 'm4 3-1 1 4 4-4 4 1 1 4-4 4 4 1-1-4-4 4-4-1-1-4 4z',
    settings: 'M7 1h2l.4 2 1.300.5 1.700-1.100 1.400 1.400L12.700 5.500l.5 1.300 2 .4v2l-2 .4-.5 1.300 1.100 1.700-1.400 1.400-1.700-1.100-1.300.5L9 15H7l-.4-2-1.300-.5-1.700 1.100-1.400-1.400 1.100-1.700-.5-1.300-2-.4v-2l2-.4.5-1.300-1.100-1.700 1.400-1.400 1.700 1.100 1.300-.5zM8 5.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z',
  };
  const svg = name => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    element.setAttribute('viewBox', '0 0 16 16');
    element.setAttribute('aria-hidden', 'true');
    const path = element.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path'));
    path.setAttribute('d', ICONS[name]);
    path.setAttribute('fill-rule', 'evenodd');
    return element;
  };

  function showPlayer() {
    if (host?.isConnected) return;
    host = document.createElement('vela-player');
    const root = host.attachShadow({mode: 'closed'});
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS_TEXT);
    root.adoptedStyleSheets = [sheet];
    globalThis.$glass?.(root);
    const bar = root.appendChild(document.createElement('div'));
    bar.className = standalone ? 'bar window' : 'bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', $t('Чтение вслух'));
    const button = (name, label, action) => {
      const element = bar.appendChild(document.createElement('button'));
      element.type = 'button';
      element.dataset.name = name;
      element.title = label;
      element.setAttribute('aria-label', label);
      element.append(svg(name));
      element.addEventListener('click', event => { if (event.isTrusted) action(); });
      return element;
    };
    const command = (name, value) => send('control', {command: name, value});
    button('previous', $t('Предыдущее предложение'), () => command('previous'));
    const play = button('pause', $t('Пауза'), () => command('toggle'));
    button('next', $t('Следующее предложение'), () => command('next'));
    const count = bar.appendChild(document.createElement('span'));
    count.className = 'count';
    const rate = bar.appendChild(document.createElement('select'));
    rate.title = $t('Скорость');
    rate.setAttribute('aria-label', $t('Скорость'));
    for (const value of [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3]) {
      rate.add(new Option(`${String(value).replace('.', ',')}×`, value));
    }
    rate.addEventListener('change', () => command('rate', Number(rate.value)));
    const voice = bar.appendChild(document.createElement('select'));
    voice.title = $t('Голос');
    voice.setAttribute('aria-label', $t('Голос'));
    voice.addEventListener('change', () => command('voice',
        {engine: state.choices.engine, lang: state.choices.lang, name: voice.value}));
    const notice = bar.appendChild(document.createElement('span'));
    notice.className = 'notice';
    notice.setAttribute('role', 'status');
    const offer = bar.appendChild(document.createElement('button'));
    offer.type = 'button';
    offer.className = 'offer';
    offer.dataset.name = 'offer';
    offer.textContent = $t('Включить живой голос');
    offer.title = $t('Сейчас читает стандартный голос Windows');
    offer.addEventListener('click', event => { if (event.isTrusted) send('openSettings'); });
    button('settings', $t('Настройки озвучивания'), () => send('openSettings'));
    button('close', $t('Остановить чтение'), () => command('stop'));
    bar.addEventListener('keydown', event => {
      if (event.key === 'Escape') command('stop');
      event.stopPropagation();
    });
    ui = {play, count, rate, voice, notice, offer};
    if (!standalone) bar.popover = 'manual';  // Top layer: above any z-index.
    document.documentElement.append(host);
    if (!standalone) bar.showPopover();
    if (state) render();
  }

  function toast(text) {
    const box = document.createElement('vela-player');
    const root = box.attachShadow({mode: 'closed'});
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS_TEXT);
    root.adoptedStyleSheets = [sheet];
    globalThis.$glass?.(root);
    const bar = root.appendChild(document.createElement('div'));
    bar.className = 'bar';
    bar.setAttribute('role', 'status');
    bar.style.padding = '8px 14px';
    bar.popover = 'manual';
    document.documentElement.append(box);
    bar.showPopover();
    bar.textContent = text;
    setTimeout(() => box.remove(), 4000);
  }

  function render() {
    if (!ui) return;
    const paused = state.status === 'paused', label = paused ? $t('Продолжить') : $t('Пауза');
    ui.play.replaceChildren(svg(paused ? 'play' : 'pause'));
    ui.play.title = label;
    ui.play.setAttribute('aria-label', label);
    ui.count.textContent = `${state.index + 1} / ${state.count}`;
    ui.rate.value = state.rate;
    ui.notice.textContent = state.notice;
    ui.offer.hidden = !state.offer;
    const choices = state.choices ?? {list: []};
    ui.voice.replaceChildren(...choices.list.map(({name, label}) => new Option(label, name)));
    ui.voice.value = choices.selected;
    ui.voice.hidden = choices.list.length < 2;
  }

  chrome.runtime.onMessage.addListener(message => {
    if (message?.target !== 'speech-ui') return;
    if (message.type === 'ranges') ranges = message.items;
    if (message.type === 'player') showPlayer();
    if (message.type === 'toast' && !host) toast(message.text);
    if (message.type === 'state') {
      state = message.state;
      if (state.status === 'idle') {
        host?.remove();
        host = ui = undefined;
        highlight(null);
        ranges = [];
        if (standalone) window.close();
      } else {
        render();
        highlight(state.index);
      }
    }
  });

  globalThis.velaSpeech = {collect, async standalone() {
    standalone = true;
    showPlayer();
    const reply = await send('state');
    state = reply?.result;
    if (!state || state.status === 'idle') window.close();
    else render();
  }};
})();

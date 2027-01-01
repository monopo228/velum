// Whole-page translation. Only the data of existing text nodes is changed, so
// the structure, links, listeners and form state of the page stay intact.
(() => {
  if (globalThis.velaPage) return;

  const SKIP = 'script,style,noscript,template,code,pre,kbd,samp,svg,math,textarea,input,select,iframe,object,canvas,' +
      '[translate="no"],.notranslate,[contenteditable=""],[contenteditable="true"],vela-page-bar,vela-player,vela-translate';
  const PER_REQUEST = 30, PARALLEL = 2;

  let known = new WeakMap();        // Text -> {original, translated}
  let live = new Set();             // Text nodes that currently show a translation.
  let waiting = new Map();          // block element -> its groups, until it is near the viewport
  let queue = [], running = 0, timer, pruneAt = 2000;
  let source = null;                // {code, name, always}: the language of the page
  let active = false, lang, mutations, visibility, bar, titleBefore;

  const inlineCache = new WeakMap();
  const isInline = element => {
    let inline = inlineCache.get(element);
    if (inline === undefined) {
      inline = /^inline|^contents|^ruby|^none/.test(getComputedStyle(element).display);
      inlineCache.set(element, inline);
    }
    return inline;
  };
  const blockOf = node => {
    let block = node.parentElement;
    while (block && block !== document.body && isInline(block)) block = block.parentElement;
    return block ?? document.body;
  };

  function scan(root) {
    const start = root.nodeType === Node.TEXT_NODE ? root.parentElement : root;
    if (!start?.isConnected || start.closest?.(SKIP)) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: node => node.nodeType === Node.ELEMENT_NODE && node.matches(SKIP) ?
        NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT});
    let block, group;
    for (let node = walker.currentNode; node; node = walker.nextNode()) {
      if (node.nodeType !== Node.TEXT_NODE) {
        if (node.localName === 'br') group = undefined;
        continue;
      }
      if (!node.data.trim()) continue;
      const entry = known.get(node);
      if (entry && node.data === entry.translated) {
        live.add(node);  // Moved by the page, already done.
        continue;
      }
      const owner = blockOf(node);
      if (owner !== block || !group) {
        block = owner;
        group = [];
        if (!waiting.has(block)) waiting.set(block, []);
        waiting.get(block).push(group);
        visibility.observe(block);
      }
      group.push(node);
    }
  }

  function approach(entries) {
    for (const {target, isIntersecting} of entries) {
      if (!isIntersecting) continue;
      visibility.unobserve(target);
      queue.push(...waiting.get(target) ?? []);
      waiting.delete(target);
    }
    schedule();
  }

  function schedule() {
    timer ??= setTimeout(() => {
      timer = undefined;
      while (active && queue.length && running < PARALLEL) send(queue.splice(0, PER_REQUEST));
    }, 120);
  }

  async function send(groups) {
    running++;
    const wanted = lang;
    // The text at the time of the request: the page may change it meanwhile.
    const before = groups.map(group => group.map(node => node.data));
    try {
      const reply = await chrome.runtime.sendMessage(
          {target: 'translate', type: 'blocks', blocks: before, to: wanted});
      if (!reply?.ok) throw new Error(reply?.error ?? $t('Нет ответа'));
      if (!active || lang !== wanted) return;
      reply.result.forEach((parts, i) => parts?.forEach((text, j) => {
        const node = groups[i][j];
        if (node.data !== before[i][j] || text === node.data) return;
        known.set(node, {original: node.data, translated: text});
        live.add(node);
        node.data = text;
      }));
      if (live.size > pruneAt) {
        live = new Set([...live].filter(node => node.isConnected));
        pruneAt = Math.max(2000, live.size * 2);
      }
    } catch (error) {
      queue.unshift(...groups);
      stop();
      showBar(error.message);
      return;
    } finally {
      running--;
    }
    if (queue.length) schedule();
  }

  function mutated(records) {
    const roots = new Set();
    for (const {type, target, addedNodes} of records) {
      if (type === 'characterData') {
        if (known.get(target)?.translated !== target.data) roots.add(target);
      } else {
        for (const node of addedNodes) {
          if (node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.TEXT_NODE) roots.add(node);
        }
      }
    }
    for (const root of roots) scan(root);
  }

  function start(to) {
    if (lang !== to) {
      restore();
      known = new WeakMap();
      live = new Set();
    }
    lang = to;
    active = true;
    for (const node of live) {
      const entry = known.get(node);
      if (node.data === entry.original) node.data = entry.translated;
    }
    visibility = new IntersectionObserver(approach, {rootMargin: '600px 200px'});
    mutations = new MutationObserver(mutated);
    mutations.observe(document.body, {subtree: true, childList: true, characterData: true});
    scan(document.body);
    if (top === window) translateTitle();
    showBar();
  }

  async function translateTitle() {
    const before = document.title;
    if (!before.trim()) return;
    const reply = await chrome.runtime.sendMessage({target: 'translate', type: 'blocks', blocks: [[before]], to: lang}).catch(() => {});
    if (active && reply?.result?.[0] && document.title === before) {
      titleBefore = before;
      document.title = reply.result[0][0];
    }
  }

  function stop() {
    active = false;
    mutations?.disconnect();
    visibility?.disconnect();
    waiting = new Map();
    queue = [];
  }

  // Shows the original; translations are kept for switching back at once.
  function restore() {
    stop();
    for (const node of live) {
      const entry = known.get(node);
      if (node.data === entry.translated) node.data = entry.original;
    }
    if (titleBefore) {
      document.title = titleBefore;
      titleBefore = undefined;
    }
  }

  function showBar(error) {
    if (top !== window) return;
    if (!bar) {
      const host = document.createElement('vela-page-bar');
      const root = host.attachShadow({mode: 'closed'});
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(`
        :host{all:initial!important;color-scheme:light dark!important}
        div{position:fixed;inset:12px 16px auto auto;margin:0;padding:4px 6px 4px 12px;display:flex;align-items:center;gap:4px;
          border:1px solid light-dark(#0002,#fff3);border-radius:12px;background:var(--glass-color,light-dark(#fff,#1c2842));backdrop-filter:var(--glass-blur,none);
          color:light-dark(#121b2c,#e9eef7);box-shadow:0 4px 18px #0003;font:13px/1.4 "Segoe UI",system-ui,sans-serif}
        button{font:inherit;color:inherit;background:transparent;border:0;border-radius:8px;height:28px;padding:0 9px;cursor:pointer}
        [hidden]{display:none!important} button:hover{background:light-dark(#0000000f,#ffffff1a)} span{max-width:340px}
        :focus-visible{outline:2px solid #0191fd;outline-offset:1px}`);
      root.adoptedStyleSheets = [sheet];
      $glass(root);
      const box = root.appendChild(document.createElement('div'));
      box.setAttribute('role', 'region');
      box.setAttribute('aria-label', $t('Перевод страницы'));
      const text = box.appendChild(document.createElement('span'));
      text.setAttribute('role', 'status');
      const toggle = box.appendChild(document.createElement('button'));
      const close = box.appendChild(document.createElement('button'));
      close.textContent = '✕';
      close.title = $t('Скрыть');
      close.setAttribute('aria-label', $t('Скрыть'));
      // Other frames of the page follow through the service worker.
      toggle.addEventListener('click', event => {
        if (event.isTrusted) chrome.runtime.sendMessage({target: 'translate', type: 'page', to: lang});
      });
      close.addEventListener('click', () => { host.remove(); bar = undefined; });
      const always = document.createElement('button');
      toggle.after(always);
      always.addEventListener('click', event => {
        if (!event.isTrusted) return;
        source.always = !source.always;
        chrome.runtime.sendMessage({target: 'translate', type: 'always', lang: source.code, on: source.always});
        showBar();
      });
      box.popover = 'manual';
      document.documentElement.append(host);
      box.showPopover();
      bar = {text, toggle, always};
    }
    bar.always.hidden = !source || Boolean(error) || !(active || source.always);
    bar.always.textContent = source ? (source.always ? $t`✓ Всегда: ${source.name}` : $t`Всегда переводить: ${source.name}`) : '';
    bar.text.textContent = error ?? (active ? $t('Страница переведена') : $t('Показан оригинал'));
    bar.toggle.textContent = error ? $t('Повторить') : active ? $t('Показать оригинал') : $t('Показать перевод');
  }

  globalThis.velaPage = {
    // Switches between the translation and the original; -> what is shown now.
    toggle(to, from = null, keep = false) {
      source = from;
      if (active && to === lang && keep) return 'translated';
      if (active && to === lang) {
        restore();
        showBar();
        return 'original';
      }
      start(to);
      return 'translated';
    },
  };
})();

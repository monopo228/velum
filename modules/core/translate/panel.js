// Panel with the full translation. Classic script injected on demand.
(() => {
  if (globalThis.velaTranslate) return;
  let host, request = 0;

  const call = async (target, type, payload) => {
    const reply = await chrome.runtime.sendMessage({target, type, ...payload});
    if (!reply?.ok) throw new Error(reply?.error ?? $t('Нет ответа'));
    return reply.result;
  };

  const STYLE = `
    :host{all:initial!important;color-scheme:light dark!important}
    *{box-sizing:border-box}
    .panel{position:fixed;margin:0;padding:12px 14px;width:min(420px,calc(100vw - 24px));max-height:min(460px,calc(100vh - 24px));
      display:flex;flex-direction:column;gap:8px;border:1px solid light-dark(#0002,#fff3);border-radius:12px;
      background:var(--glass-color,light-dark(#fff,#1c2842));backdrop-filter:var(--glass-blur,none);color:light-dark(#121b2c,#e9eef7);box-shadow:0 8px 30px #0004;
      font:14px/1.5 "Segoe UI",system-ui,sans-serif}
    .panel.window{inset:0!important;width:100vw;height:100vh;max-height:none;border:0;border-radius:0;box-shadow:none}
    .row{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
    .grow{flex:1}
    .from{opacity:.72;font-size:13px}
    button,select{font:inherit;font-size:13px;color:inherit;background:transparent;border:0;border-radius:8px;height:30px;padding:0 9px;cursor:pointer}
    option{background:light-dark(#fff,#1c2842);color:inherit}
    button:hover,select:hover{background:light-dark(#0000000f,#ffffff1a)}
    :focus-visible{outline:2px solid #0191fd;outline-offset:1px}
    .text{overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;min-height:24px}
    .result{flex:1 1 auto}
    .error{color:light-dark(#b3261e,#f2b8b5)}
    details{flex:0 1 auto;overflow:auto;max-height:140px;font-size:13px}
    summary{cursor:pointer;border-radius:6px;opacity:.72}
    .busy{opacity:.55}`;

  function element(tag, properties = {}, ...children) {
    const node = Object.assign(document.createElement(tag), properties);
    node.append(...children);
    return node;
  }

  async function open({text, to}, isWindow = false) {
    close();
    const back = document.activeElement;
    const place = selectionBox();
    host = document.createElement('vela-translate');
    const root = host.attachShadow({mode: 'closed'});
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(STYLE);
    root.adoptedStyleSheets = [sheet];
    globalThis.$glass?.(root);

    const from = element('span', {className: 'from'});
    const target = element('select', {title: $t('Язык перевода'), ariaLabel: $t('Язык перевода')});
    const result = element('div', {className: 'text result', tabIndex: 0, role: 'status'});
    const source = element('div', {className: 'text', textContent: text});
    const button = (label, action) => {
      const node = element('button', {type: 'button', textContent: label});
      node.addEventListener('click', event => { if (event.isTrusted) action(node); });
      return node;
    };
    const shut = button('✕', () => close(back));
    shut.ariaLabel = shut.title = $t('Закрыть');
    let current;
    const copy = button($t('Копировать'), async node => {
      await write(current.text);
      node.textContent = $t('Скопировано');
      setTimeout(() => { node.textContent = $t('Копировать'); }, 1500);
    });
    const speak = button($t('Слушать перевод'), () => say(current.text, current.to));
    const speakSource = button($t('Слушать оригинал'), () => say(text, current?.from));
    const say = (words, lang) => call('speech', 'speakText',
        {text: words, lang: lang === 'auto' ? undefined : lang}).catch(show);
    const show = error => {
      result.className = 'text result error';
      result.textContent = error.message;
    };
    const panel = element('div', {className: isWindow ? 'panel window' : 'panel', role: 'dialog', ariaLabel: $t('Перевод')},
        element('div', {className: 'row'}, from, target, element('span', {className: 'grow'}), shut),
        result,
        element('details', {open: text.length < 160}, element('summary', {textContent: $t('Исходный текст')}), source),
        element('div', {className: 'row'}, copy, speak, speakSource, element('span', {className: 'grow'}),
            button($t('Настройки'), () => call('translate', 'openSettings').catch(show))));
    panel.lang = $t.language;
    panel.addEventListener('keydown', event => {
      if (event.key === 'Escape') close(back);
      event.stopPropagation();
    });
    root.append(panel);
    document.documentElement.append(host);
    if (!isWindow) {
      panel.popover = 'manual';
      panel.showPopover();
      position(panel, place);
    }
    shut.focus({preventScroll: true});

    const {languages} = await call('translate', 'options');
    for (const [code, name] of Object.entries(languages)) target.add(new Option(name, code));
    const run = async lang => {
      const mine = ++request;
      result.className = 'text result busy';
      result.textContent = $t('Перевод…');
      copy.disabled = speak.disabled = true;
      try {
        const answer = await call('translate', 'translate', {text, to: lang});
        if (mine !== request) return;
        current = answer;
        result.className = 'text result';
        result.textContent = answer.text;
        result.lang = answer.to;
        from.textContent = `${languages[answer.from] ?? answer.from} →`;
        target.value = answer.to;
        copy.disabled = speak.disabled = false;
      } catch (error) {
        if (mine === request) show(error);
      }
    };
    target.addEventListener('change', () => run(target.value));
    await run(to);
  }

  function close(back) {
    request++;
    if (!host) return;
    host.remove();
    host = undefined;
    back?.focus?.({preventScroll: true});
    if (location.protocol === 'chrome-extension:' && back) window.close();
  }

  function selectionBox() {
    const selection = getSelection();
    const box = selection.rangeCount && selection.getRangeAt(0).getBoundingClientRect();
    return box && (box.width || box.height) ? box : null;
  }

  function position(panel, box) {
    const {width, height} = panel.getBoundingClientRect();
    const fit = (value, size, limit) => Math.max(12, Math.min(value, limit - size - 12));
    const expected = Math.max(height, 260);
    const left = box ? box.left : innerWidth - width - 12;
    let top = box ? box.bottom + 8 : 12;
    if (box && top + expected > innerHeight) top = box.top - expected - 8;
    panel.style.inset = `${fit(top, expected, innerHeight)}px auto auto ${fit(left, width, innerWidth)}px`;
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

  chrome.runtime.onMessage.addListener(message => {
    if (message?.target === 'translate-ui' && message.type === 'panel') open(message);
  });
  globalThis.velaTranslate = {open};
})();

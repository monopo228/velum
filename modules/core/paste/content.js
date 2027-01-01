// Notices when a page cancels a paste and offers to insert the text anyway.
// The clipboard is read only after an explicit user command, and its contents
// are never logged or stored.
(() => {
  // A built-in extension gets its content scripts in its own pages as well. There
  // this listener would share the message channel with the page and could close it
  // before the page replies.
  if (location.protocol === 'chrome-extension:') return;
  let enabled = true;
  chrome.storage.local.get('settings.paste').then(
      s => enabled = s['settings.paste']?.enabled ?? true, () => {});

  const deepActive = () => {
    let e = document.activeElement;
    while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement;
    return e;
  };
  const TEXT_TYPES = new Set(
      ['text', 'search', 'url', 'tel', 'email', 'password', 'number', '']);
  const isEditable = e => {
    if (!e) return false;
    if (e instanceof HTMLTextAreaElement) return !e.disabled && !e.readOnly;
    if (e instanceof HTMLInputElement) {
      return TEXT_TYPES.has(e.type) && !e.disabled && !e.readOnly;
    }
    return e.isContentEditable === true;
  };
  const contentOf = e => 'value' in e ? e.value : e.textContent;

  let lastField = null;  // The notice's button must not lose the target field.
  let pending = null;

  function watch(event) {
    if (!enabled || !event.isTrusted) return;
    const field = deepActive();
    if (!isEditable(field)) return;
    // Rich editors cancel the event and insert the text themselves, so only
    // report a paste after which the field stays unchanged.
    clearTimeout(pending?.timer);
    const check = pending = {field, before: contentOf(field), cancelled: false};
    check.timer = setTimeout(() => {
      if (check.cancelled && field.isConnected &&
          contentOf(field) === check.before) {
        showNotice(field);
      }
    }, 400);
    // Page handlers run after this capture listener; look at the final verdict.
    setTimeout(() => check.cancelled ||= event.defaultPrevented, 0);
  }

  window.addEventListener('keydown', event => {
    if ((event.ctrlKey && !event.altKey && !event.shiftKey && event.code === 'KeyV') ||
        (event.shiftKey && !event.ctrlKey && event.code === 'Insert')) {
      watch(event);
    }
  }, true);
  window.addEventListener('paste', watch, true);

  async function forcePaste(field = deepActive()) {
    if (!isEditable(field)) field = lastField;
    if (!isEditable(field) || !field.isConnected) return false;
    field.focus({preventScroll: true});
    const response =
        await chrome.runtime.sendMessage({target: 'paste-clipboard', type: 'read'});
    let text = response?.ok ? response.result : '';
    if (!text) return false;
    if (field instanceof HTMLInputElement) text = text.replace(/[\r\n]+/g, ' ');
    // Goes through Blink's editor: undo works and the page gets a trusted input
    // event, which React, Vue and Angular listen to. Blink does not fire
    // beforeinput for execCommand, so editors built on it may ignore the text.
    const before = contentOf(field);
    document.execCommand('insertText', false, text);
    return contentOf(field) !== before;
  }

  let notice = null;
  function closeNotice() {
    notice?.host.remove();
    clearTimeout(notice?.timer);
    notice = null;
  }

  function showNotice(field) {
    closeNotice();
    lastField = field;
    const host = document.createElement('div');
    host.style.cssText = 'all:initial;color-scheme:light dark;position:fixed;z-index:2147483647';
    const shadow = host.attachShadow({mode: 'closed'});
    shadow.innerHTML = `<style>
      :host{color-scheme:light dark}
      div{font:13px/1.4 "Segoe UI",sans-serif;display:flex;gap:10px;align-items:center;
        padding:8px 8px 8px 12px;border-radius:10px;
        background:var(--glass-color,light-dark(#fff,#2b2c30));backdrop-filter:var(--glass-blur,none);color:light-dark(#1f2024,#e9e9ec);
        box-shadow:0 4px 18px #0004,0 0 0 1px light-dark(#0001,#fff2)}
      button{font:inherit;border:0;border-radius:7px;padding:5px 10px;cursor:pointer;
        background:light-dark(#2457d6,#8fb0ff);color:light-dark(#fff,#10214d)}
      button.x{background:none;color:inherit;padding:5px 7px}
      button:focus-visible{outline:2px solid currentColor;outline-offset:1px}
      </style><div role="status"><span>${$t('Сайт заблокировал вставку')}</span>
      <button class="go">${$t('Вставить принудительно')}</button>
      <button class="x" aria-label="${$t('Закрыть')}">✕</button></div>`;
    $glass(shadow);
    const rect = field.getBoundingClientRect();
    const below = rect.bottom + 56 < innerHeight;
    host.style.top = `${Math.max(8, below ? rect.bottom + 6 : rect.top - 50)}px`;
    host.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - 390))}px`;
    const go = shadow.querySelector('.go');
    // Keep focus and selection in the field.
    shadow.addEventListener('mousedown', e => e.preventDefault());
    go.addEventListener('click', e => {
      if (!e.isTrusted) return;  // The page must not trigger clipboard reads.
      closeNotice();
      forcePaste(field);
    });
    shadow.querySelector('.x').addEventListener('click', closeNotice);
    document.documentElement.append(host);
    notice = {host, timer: setTimeout(closeNotice, 8000)};
  }

  chrome.runtime.onMessage.addListener(message => {
    if (message?.target === 'paste' && message.type === 'force') forcePaste();
  });
})();

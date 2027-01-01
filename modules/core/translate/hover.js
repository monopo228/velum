// Hold Shift over a word: its translation appears next to it. Does nothing
// until then. Typing capitals does not count: any other key cancels.
(() => {
  if (globalThis.velaHover) return;
  globalThis.velaHover = true;
  const HOLD_MS = 280, REST_MS = 120;
  let x = 0, y = 0, held = false, timer, host, box, turn = 0, shown = '';

  const typing = element => element?.isContentEditable || /^(input|textarea|select)$/.test(element?.localName);
  function wordAt() {
    const caret = document.caretPositionFromPoint(x, y);
    const node = caret?.offsetNode;
    if (node?.nodeType !== Node.TEXT_NODE || !node.data.trim()) return null;
    for (const {segment, index, isWordLike} of new Intl.Segmenter(undefined, {granularity: 'word'}).segment(node.data)) {
      if (caret.offset < index || caret.offset > index + segment.length || !isWordLike) continue;
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + segment.length);
      const area = [...range.getClientRects()].find(r => x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1);
      if (area && /\p{L}/u.test(segment)) return {word: segment, area, around: node.parentElement?.textContent.slice(0, 400) ?? segment};
    }
    return null;
  }

  function hide() {
    turn++;
    shown = '';
    host?.remove();
    host = undefined;
  }
  function show(area, text) {
    if (!host) {
      host = document.createElement('vela-hover');
      const root = host.attachShadow({mode: 'closed'});
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(`:host{all:initial!important;color-scheme:light dark!important}
        div{position:fixed;margin:0;padding:6px 11px;max-width:min(360px,calc(100vw - 16px));border:1px solid light-dark(#0001,#fff2);border-radius:9px;
          background:var(--glass-color,light-dark(#fff,#1c2842));backdrop-filter:var(--glass-blur,none);color:light-dark(#121b2c,#e9eef7);box-shadow:0 6px 22px #0004;pointer-events:none;
          font:15px/1.4 "Segoe UI",system-ui,sans-serif;overflow-wrap:anywhere}`);
      root.adoptedStyleSheets = [sheet];
      $glass(root);
      box = root.appendChild(document.createElement('div'));
      box.setAttribute('role', 'status');
      box.lang = document.documentElement.lang;
      box.popover = 'manual';
      document.documentElement.append(host);
      box.showPopover();
    }
    box.textContent = text;
    const {width, height} = box.getBoundingClientRect();
    const top = area.bottom + 6 + height > innerHeight ? area.top - height - 6 : area.bottom + 6;
    box.style.inset = `${top}px auto auto ${Math.max(8, Math.min(area.left, innerWidth - width - 8))}px`;
  }

  async function look() {
    const found = wordAt();
    if (!found) return hide();
    const key = `${found.word}|${found.area.left}|${found.area.top}`;
    if (key === shown) return;
    hide();
    shown = key;
    const mine = turn;
    const reply = await chrome.runtime.sendMessage({target: 'translate', type: 'word', text: found.word, around: found.around}).catch(() => null);
    if (mine === turn && reply?.ok) show(found.area, reply.result.text);
  }
  function release() {
    held = false;
    clearTimeout(timer);
  }

  addEventListener('pointermove', event => {
    x = event.clientX;
    y = event.clientY;
    if (!held || !event.isTrusted) return;
    clearTimeout(timer);
    timer = setTimeout(look, REST_MS);
  }, {capture: true, passive: true});
  addEventListener('keydown', event => {
    if (event.repeat || !event.isTrusted) return;
    if (event.key !== 'Shift' || event.ctrlKey || event.altKey || event.metaKey || typing(event.composedPath()[0])) {
      release();
      return hide();
    }
    timer = setTimeout(() => { held = true; look(); }, HOLD_MS);
  }, true);
  addEventListener('keyup', event => {
    if (event.key !== 'Shift') return;
    release();
    hide();
  }, true);
  for (const type of ['pointerdown', 'blur', 'scroll']) addEventListener(type, () => { release(); hide(); }, {capture: true, passive: true});
})();

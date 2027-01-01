// Looks for videos, sounds and pictures in an open page. Injected on demand, by
// the download window and by content.js. Everything returned is untrusted.
(() => {
  if (globalThis.velaMedia) return;

  // ---------- pictures ----------

  const COPY = 3000;  // As in picture.js.

  /** The address of the original instead of a reduced copy, where it is known. */
  const GOOGLE = /=[\w-]{2,80}$/;
  function original(address) {
    try {
      const url = new URL(address, location.href);
      if (/(^|\.)(googleusercontent|ggpht)\.com$/.test(url.hostname)) return url.href.replace(GOOGLE, '=s0');
      if (url.hostname === 'pbs.twimg.com' && url.searchParams.has('name')) url.searchParams.set('name', 'orig');
      if (url.hostname === 'upload.wikimedia.org') url.pathname = url.pathname.replace(/\/thumb(\/.+)\/[^/]+$/, '$1');
      return url.href;
    } catch {
      return address;
    }
  }

  /** Google Maps paints photos on a canvas. The address of the page has the name
      of the photo and sometimes its own address; else the site is asked for it. */
  const known = new Map();
  async function mapsPhoto() {
    if (!/^(www|maps)\.google\./.test(location.hostname)) return null;
    let text = location.href;
    try { text = decodeURIComponent(text); } catch { /* as it is */ }
    const name = text.match(/!1s([\w-]+)!2e10/)?.[1];
    if (!name) return null;
    let address = text.match(/!6s(https:\/\/[\w-]+\.(?:googleusercontent|ggpht)\.com\/[^!?#\s]+)/)?.[1] ?? known.get(name);
    if (!address) {
      try {
        const query = `!1m4!1smaps_sv.tactile!11m2!2m1!1b1!2m2!1sru!2sus!3m3!1m2!1e10!2s${name}` +
            '!4m61!1e1!1e2!1e3!1e4!1e5!1e6!1e8!1e12!1e17!2m1!1e1!4m1!1i48!5m1!1e1!5m1!1e2!6m1!1e1!6m1!1e2!9m36!1m3!1e2!2b1!3e2!1m3!1e2!2b0!3e3!1m3!1e3!2b1!3e2!1m3!1e3!2b0!3e3' +
            '!1m3!1e8!2b0!3e3!1m3!1e1!2b0!3e3!1m3!1e4!2b0!3e3!1m3!1e10!2b1!3e2!1m3!1e10!2b0!3e3!11m2!3m1!4b1';
        const response = await fetch(`${location.origin}/maps/photometa/v1?authuser=0&hl=ru&gl=us&pb=${query}`, {signal: AbortSignal.timeout(5000)});
        address = (await response.text()).match(/https:\/\/[\w-]+\.googleusercontent\.com\/(?!a-?\/)[\w\/=-]+/)?.[0];
        if (address) known.set(name, address);
      } catch { /* no photo then */ }
    }
    if (!address) return null;
    // The originals can be enormous; for looking and for a message this is enough.
    const sized = pixels => address.replace(GOOGLE, '') + `=s${pixels}`;
    const [w, h] = [text.match(/!7i(\d+)/)?.[1], text.match(/!8i(\d+)/)?.[1]];
    return {url: sized(0), copy: sized(COPY), small: sized(800), w: +w || 0, h: +h || 0};
  }

  const background = node => getComputedStyle(node).backgroundImage.match(/url\("?((?:https?|data|blob):[^")]+)"?\)/)?.[1] ?? null;
  function pictureOf(node) {
    if (node.localName === 'img') {
      const url = node.currentSrc || node.src;
      return url ? {url: original(url), small: url, w: node.naturalWidth, h: node.naturalHeight} : null;
    }
    if (node.localName === 'image') return node.href?.baseVal ? {url: original(node.href.baseVal), small: node.href.baseVal, w: 0, h: 0} : null;
    const url = background(node);
    return url ? {url: original(url), small: url, w: 0, h: 0} : null;
  }
  const shown = (node, rect) => {
    if (rect.width < 1 || rect.height < 1 || rect.bottom < 0 || rect.right < 0 || rect.top > innerHeight || rect.left > innerWidth) return 0;
    const style = getComputedStyle(node);
    if (style.visibility === 'hidden' || +style.opacity < 0.1) return 0;
    return (Math.min(rect.right, innerWidth) - Math.max(rect.left, 0)) * (Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0));
  };

  /** The picture at a point, also under transparent covers. */
  async function at(x, y) {
    const stack = document.elementsFromPoint(x, y);
    for (const node of stack) {
      const own = node.localName !== 'body' && node.localName !== 'html' && pictureOf(node);
      const r = node.getBoundingClientRect();
      if (own && r.width >= 60 && r.height >= 60) return own;
      // A photo as large as its canvas is the one named in the address.
      if (node.localName === 'canvas' && r.width >= 200) {
        const named = await mapsPhoto();
        if (named) return named;
      }
    }
    // Pictures that take no part in hit testing.
    let best = null;
    for (const node of document.images) {
      const r = node.getBoundingClientRect();
      if (r.width < 60 || r.height < 60 || x < r.left || x > r.right || y < r.top || y > r.bottom || !shown(node, r)) continue;
      if (!best || r.width * r.height < best.size) best = {size: r.width * r.height, node};
    }
    return best && pictureOf(best.node);
  }

  /** Pictures of the page, the main one first. */
  async function pictures() {
    const list = [];
    const add = (picture, value) => {
      if (!picture || !/^(https?|data:image|blob):/.test(picture.url) || picture.url.length > 3e6) return;
      const same = list.find(each => each.url === picture.url);
      if (same) same.value = Math.max(same.value, value);
      else list.push({...picture, value});
    };
    const top = document.elementsFromPoint(innerWidth / 2, innerHeight / 2);
    const nodes = [...document.querySelectorAll('img, svg image, [style*="background"], div, a, span, figure, section, picture')].slice(0, 6000);
    for (const node of nodes) {
      const r = node.getBoundingClientRect();
      if (r.width < 90 || r.height < 90) continue;
      const area = shown(node, r);
      if (!area) continue;
      if (node.localName !== 'img' && node.localName !== 'image' && !background(node)) continue;
      const picture = pictureOf(node);
      if (picture?.w && picture.w < 90) continue;
      // What lies in the middle, on top of the rest, was opened to be looked at.
      add(picture, area * (top.includes(node) ? 4 : 1) * (node.localName === 'img' ? 1 : 0.4));
    }
    add(await mapsPhoto(), 1e9);
    if (!list.length && document.images.length === 1) add(pictureOf(document.images[0]), 1);
    if (!list.length) {
      const og = document.querySelector('meta[property="og:image"]')?.content;
      if (og) add({url: original(og), small: original(og), w: 0, h: 0}, 1);
    }
    return list.sort((a, b) => b.value - a.value).slice(0, 30).map(({value, ...picture}) => ({...picture, share: value / (innerWidth * innerHeight)}));
  }

  // ---------- video and sound ----------

  function players() {
    const found = [];
    const walk = root => {
      for (const node of root.querySelectorAll('video, audio')) found.push(node);
      if (found.length < 20) for (const node of root.querySelectorAll('*')) if (node.shadowRoot) walk(node.shadowRoot);
    };
    walk(document);
    return found.map(node => {
      const r = node.getBoundingClientRect();
      const playing = !node.paused && !node.ended;
      const sound = node.localName === 'audio' || (node.readyState > 0 && !node.videoWidth);
      const loop = node.muted && node.loop;  // Moving decoration.
      return {node, sound, value: (shown(node, r) + (sound ? 1000 : 0)) * (playing ? 5 : 1) * (node.currentTime > 0 ? 3 : 1) * (loop ? 0.1 : 1) + (sound && playing ? 1e5 : 0)};
    }).filter(({node, value}) => value > 0 && (node.currentSrc || node.srcObject || node.readyState)).sort((a, b) => b.value - a.value);
  }
  /** What the player shows now. Nothing if the video belongs to another site. */
  function still(node) {
    if (!node.videoWidth) return null;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = Math.round(320 * node.videoHeight / node.videoWidth);
      canvas.getContext('2d').drawImage(node, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.8);
    } catch {
      return null;
    }
  }
  let chosen = null;
  const player = () => chosen?.isConnected ? chosen : chosen = players()[0]?.node ?? null;

  function streams() {
    const found = new Set();
    for (const {name} of performance.getEntriesByType('resource')) {
      if (/^https?:[^?#]+\.(m3u8|mpd)([?#]|$)/i.test(name)) found.add(name);
    }
    return [...found].slice(0, 6);
  }

  /** Addresses of a page mean nothing outside of it. */
  async function portable(list) {
    for (const picture of list.filter(({url}) => url.startsWith('blob:')).slice(0, 6)) {
      try {
        const reader = new FileReader();
        const blob = await (await fetch(picture.url)).blob();
        await new Promise((done, fail) => { reader.onload = done; reader.onerror = fail; reader.readAsDataURL(blob); });
        picture.url = picture.small = reader.result;
      } catch { /* dropped below */ }
    }
    return list.filter(({url}) => !url.startsWith('blob:'));
  }

  globalThis.velaMedia = {
    at, pictures,
    async collect() {
      const best = players()[0];
      chosen = best?.node ?? null;
      const direct = chosen && /^https?:/.test(chosen.currentSrc) ? chosen.currentSrc : null;
      return {
        url: location.href, title: document.title, top: window === window.top,
        player: best ? {value: best.value, sound: best.sound, poster: chosen.poster || still(chosen), direct, ...this.state()} : null,
        streams: streams(), list: await portable(await pictures()),
      };
    },
    state() {
      const node = player();
      return node && {time: node.currentTime, duration: Number.isFinite(node.duration) ? node.duration : 0, live: node.duration === Infinity, paused: node.paused};
    },
    seek(time) {
      const node = player();
      if (node) node.currentTime = time;
    },
    /** Plays from start to end, or goes on as it is. */
    play(on, start, end) {
      const node = player();
      if (!node) return;
      clearInterval(this.timer);
      if (!on) { node.pause(); return; }
      if (start !== undefined) {
        node.currentTime = start;
        this.timer = setInterval(() => {
          if (node.currentTime < end) return;
          clearInterval(this.timer);
          node.pause();
        }, 50);
      }
      node.play().catch(() => {});
    },
    menu,
  };

  // ---------- the menu ----------

  let open = null;
  function close() {
    open?.abort.abort();
    open?.host.remove();
    open = null;
  }

  async function menu(x, y) {
    close();
    const picture = await at(x, y);
    if (!picture) return false;
    const host = document.createElement('div');
    host.style.cssText = 'all:initial;color-scheme:light dark;position:fixed;z-index:2147483647;inset:0 auto auto 0';
    const shadow = host.attachShadow({mode: 'closed'});
    shadow.innerHTML = `<style>
      :host{color-scheme:light dark}
      [role=menu]{font:13px/1.35 "Segoe UI",sans-serif;padding:5px;border-radius:12px;min-width:216px;background:var(--glass-color,light-dark(#fff,#1c2842));backdrop-filter:var(--glass-blur,none);color:light-dark(#121b2c,#e9eef7);
        box-shadow:0 6px 24px #0005,0 0 0 1px light-dark(#0001,#fff2)}
      button{all:unset;box-sizing:border-box;display:block;width:100%;padding:9px 12px;border-radius:8px;cursor:default}
      button:is(:hover,:focus-visible){background:light-dark(#eef4fa,#2a3856)}
      p{margin:0;padding:9px 12px}
      </style><div role="menu" aria-label="${$t('Картинка')}"></div>`;
    $glass(shadow);
    const box = shadow.querySelector('div');
    const say = (text, last = true) => {
      const line = document.createElement('p');
      line.setAttribute('role', 'status');
      line.textContent = text;
      box.replaceChildren(line);
      if (last) setTimeout(() => { if (open?.host === host) close(); }, 1800);
    };
    const add = (text, action) => {
      const button = document.createElement('button');
      button.setAttribute('role', 'menuitem');
      button.textContent = text;
      button.addEventListener('click', event => { if (event.isTrusted) action(); });
      box.append(button);
    };
    add($t('Копировать картинку'), async () => {
      say($t('Копирую…'), false);
      try {
        // The promise keeps the permission that came with the click.
        await navigator.clipboard.write([new ClipboardItem({'image/png': png(picture)})]);
        say($t('Картинка скопирована'));
      } catch (error) {
        console.warn('[vela] copy', error);
        say($t('Не получилось скопировать'));
      }
    });
    add($t('Скачать картинку'), async () => {
      const reply = await chrome.runtime.sendMessage({target: 'media', type: 'save', picture: {url: picture.url, small: picture.small}, title: document.title}).catch(() => null);
      say(reply?.ok ? $t('Скачивается') : $t('Не получилось скачать'));
    });
    if (/^https?:/.test(picture.url)) add($t('Открыть в новой вкладке'), () => { close(); chrome.runtime.sendMessage({target: 'media', type: 'open', url: picture.url}); });
    document.documentElement.append(host);
    const size = box.getBoundingClientRect();
    host.style.left = `${Math.max(4, Math.min(x, innerWidth - size.width - 4))}px`;
    host.style.top = `${Math.max(4, Math.min(y, innerHeight - size.height - 4))}px`;
    const abort = new AbortController();
    open = {host, abort};
    const options = {capture: true, signal: abort.signal};
    addEventListener('pointerdown', event => { if (!event.composedPath().includes(host)) close(); }, options);
    addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopImmediatePropagation(); close(); } }, options);
    // Not those of elements inside the page.
    addEventListener('blur', event => { if (event.target === window) close(); }, options);
    addEventListener('scroll', event => { if (event.target === document) close(); }, options);
    return true;
  }

  async function png(picture) {
    for (const url of new Set([picture.copy, picture.url, picture.small].filter(Boolean))) {
      let own = false;
      try { own = /^(data|blob):/.test(url) || new URL(url).origin === location.origin; } catch { continue; }
      try {
        let blob;
        if (own) {
          const response = await fetch(url);
          if (!response.ok) continue;
          const bitmap = await createImageBitmap(await response.blob());
          const scale = Math.min(1, COPY / Math.max(bitmap.width, bitmap.height));
          const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
          canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          blob = await canvas.convertToBlob({type: 'image/png'});
        } else {
          const reply = await chrome.runtime.sendMessage({target: 'media', type: 'png', url});
          if (!reply?.ok) continue;
          blob = new Blob([Uint8Array.fromBase64(reply.result)], {type: 'image/png'});
        }
        return blob;
      } catch { /* the next one */ }
    }
    throw new Error('no picture');
  }
})();

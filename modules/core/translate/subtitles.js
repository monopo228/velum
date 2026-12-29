// Subtitles in two languages. The captions the site already has are shown by
// us together with their translation; a click on a word pauses the video and
// translates the word. Registered only while the feature is on.
(() => {
  if (globalThis.velaSubtitles) return globalThis.velaSubtitles.on();
  const YOUTUBE = /(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname);
  const AHEAD = 12;
  const known = new Map();   // original line -> promise of its translation
  const tracks = new Map();  // video -> the text track taken over
  let active = false, host, lines, tip, turn = 0, last = '', settle, watcher, styled;

  const ask = async (type, payload) => {
    const reply = await chrome.runtime.sendMessage({target: 'translate', type, ...payload});
    if (!reply?.ok) throw new Error(reply?.error ?? $t('Нет ответа'));
    return reply.result;
  };
  function translate(texts) {
    const fresh = [...new Set(texts)].filter(text => text && !known.has(text));
    if (fresh.length) {
      const task = ask('blocks', {blocks: fresh.map(text => [text])});
      fresh.forEach((text, i) => {
        const one = task.then(result => result[i]?.[0] ?? '');
        one.catch(() => known.delete(text));
        known.set(text, one);
      });
      if (known.size > 2000) for (const key of [...known.keys()].slice(0, 500)) known.delete(key);
    }
    return known.get(texts[0]);
  }

  function build(video) {
    const place = document.fullscreenElement && document.fullscreenElement !== video && document.fullscreenElement.contains(video) ?
      document.fullscreenElement : video.closest('.html5-video-player') ?? video.parentElement;
    if (host?.parentElement === place) return;
    host?.remove();
    host = document.createElement('vela-subtitles');
    host.style.cssText = 'all:initial!important;position:absolute!important;inset:0!important;z-index:60!important;pointer-events:none!important';
    if (getComputedStyle(place).position === 'static') place.style.position = 'relative';
    const root = host.attachShadow({mode: 'closed'});
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`.stage{position:absolute;inset:0;container-type:size}
      .box{position:absolute;left:50%;bottom:max(64px,9cqh);translate:-50%;width:max-content;max-width:88%;padding:.35em .8em .45em;border-radius:.5em;background:#010518c7;
        color:#fff;text-align:center;font:500 clamp(14px,3.1cqw,34px)/1.35 "Segoe UI",system-ui,sans-serif;pointer-events:auto;cursor:default;user-select:none}
      .box:empty{display:none} .own{font-size:.8em;opacity:.82} .word{cursor:pointer;border-radius:.25em} .word:hover{background:#ffffff38}
      .tip{color:#5ff5e6;font-size:.86em}`);
    root.adoptedStyleSheets = [sheet];
    const stage = root.appendChild(document.createElement('div'));
    stage.className = 'stage';
    lines = stage.appendChild(document.createElement('div'));
    lines.className = 'box';
    lines.addEventListener('click', event => {
      event.stopPropagation();
      if (!event.isTrusted || !event.target.classList.contains('word')) return;
      video.pause();
      explain(event.target.textContent);
    });
    for (const type of ['pointerdown', 'mousedown', 'dblclick']) lines.addEventListener(type, event => event.stopPropagation());
    place.append(host);
  }
  async function explain(word) {
    tip.textContent = `${word} …`;
    try {
      const {text} = await ask('word', {text: word, around: last});
      tip.textContent = `${word} → ${text}`;
    } catch (error) { tip.textContent = error.message; }
  }

  async function show(video, text) {
    if (text === last && host?.isConnected) return;
    last = text;
    const mine = ++turn;
    build(video);
    if (!text) return lines.replaceChildren();
    const part = name => Object.assign(document.createElement('div'), {className: name});
    const translated = part('new'), own = part('own');
    tip = part('tip');
    for (const {segment, isWordLike} of new Intl.Segmenter(undefined, {granularity: 'word'}).segment(text)) {
      if (isWordLike) own.append(Object.assign(document.createElement('span'), {className: 'word', textContent: segment}));
      else own.append(segment);
    }
    lines.replaceChildren(translated, own, tip);
    const result = await translate([text])?.catch?.(() => '');
    if (mine === turn && result && result !== text) translated.textContent = result;
  }

  // ---------- captions of <video> itself ----------
  const plain = cue => (cue.getCueAsHTML?.().textContent ?? cue.text).replace(/\s+/g, ' ').trim();
  function take(video) {
    if (!active || YOUTUBE) return;
    const track = [...video.textTracks].find(each => /^(subtitles|captions)$/.test(each.kind) && each.mode === 'showing');
    if (!track || tracks.get(video) === track) return;
    tracks.set(video, track);
    track.mode = 'hidden';  // Still reports its cues, but the site draws nothing.
    track.addEventListener('cuechange', () => cue(video, track));
    cue(video, track);
  }
  function cue(video, track) {
    if (!active || tracks.get(video) !== track) return;
    const now = [...track.activeCues ?? []];
    const all = [...track.cues ?? []];
    const from = all.findIndex(each => each.endTime >= video.currentTime);
    if (from >= 0) translate(all.slice(from, from + AHEAD).map(plain));
    show(video, now.map(plain).join(' '));
  }

  // ---------- YouTube draws captions with its own elements ----------
  function youtube() {
    const player = document.querySelector('#movie_player');
    const video = player?.querySelector('video');
    if (!video) return;
    const text = [...player.querySelectorAll('.ytp-caption-segment')].map(each => each.textContent.trim()).join(' ').trim();
    clearTimeout(settle);
    // Automatic captions grow word by word: wait until the line stands still.
    settle = setTimeout(() => active && show(video, text), text ? 260 : 60);
  }

  function on() {
    if (active) return;
    active = true;
    if (YOUTUBE) {
      styled = document.documentElement.appendChild(document.createElement('style'));
      styled.textContent = '.ytp-caption-window-container{opacity:0!important;pointer-events:none!important}';
      watcher = new MutationObserver(records => {
        if (records.some(({target}) => (target.nodeType === 1 ? target : target.parentElement)?.closest?.('.ytp-caption-window-container'))) youtube();
      });
      watcher.observe(document.documentElement, {subtree: true, childList: true, characterData: true});
      youtube();
    } else {
      document.querySelectorAll('video').forEach(follow);
    }
  }
  function off() {
    active = false;
    turn++;
    last = '';
    watcher?.disconnect();
    styled?.remove();
    host?.remove();
    host = undefined;
    for (const track of tracks.values()) track.mode = 'showing';
    tracks.clear();
  }
  function follow(video) {
    if (video.velaFollowed) return take(video);
    video.velaFollowed = true;
    video.textTracks.addEventListener('change', () => take(video));
    video.textTracks.addEventListener('addtrack', () => take(video));
    take(video);
  }
  for (const type of ['loadedmetadata', 'playing']) {
    addEventListener(type, ({target}) => { if (active && !YOUTUBE && target.localName === 'video') follow(target); }, true);
  }
  document.addEventListener('fullscreenchange', () => {
    const full = document.fullscreenElement;
    // Nothing can be drawn over a bare full-screen video: give the site its captions back.
    for (const [video, track] of tracks) track.mode = full === video ? 'showing' : 'hidden';
    const video = full?.querySelector?.('video') ?? [...tracks.keys()][0];
    if (host && video && full !== video) { const text = last; last = ''; show(video, text); }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    const next = area === 'local' && changes['settings.translate']?.newValue;
    if (next) next.subtitles ? on() : off();
  });
  globalThis.velaSubtitles = {on, off,
    // Turns on the captions of the YouTube player if it has them.
    start() {
      const button = YOUTUBE && document.querySelector('.ytp-subtitles-button');
      if (button?.getAttribute('aria-pressed') === 'false') button.click();
      if (!YOUTUBE) for (const video of document.querySelectorAll('video')) {
        const own = [...video.textTracks].filter(each => /^(subtitles|captions)$/.test(each.kind));
        if (own.length && !own.some(each => each.mode === 'showing') && !tracks.has(video)) own[0].mode = 'showing';
      }
    }};
  on();
})();

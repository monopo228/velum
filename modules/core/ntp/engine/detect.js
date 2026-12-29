// Designs a tile for any URL: collects candidates, rasterises and analyses
// them, picks the best one and stores it locally. Runs in the new tab page.
import '../../shared/t.js';
import {parseColor} from './color.js';
import {analyse, alphaBox, findPlate, knockOut, realScale, toMask} from './image.js';
import {classify, design, paint, score, siteName, logoVotes} from './score.js';
import {absolute, cssVotes, metaCandidates, pageCandidates, parseCss, scanText, standaloneSvg} from './extract.js';
import {putAsset} from '../assets.js';

export const VERSION = 3;
const SAMPLE = 320;      // analysis raster, longest side
const STORED = 640;      // stored raster, longest side
const CHALLENGE = /just a moment|attention required|access denied|captcha|are you (a )?(human|robot)|проверка браузера|доступ ограничен|вы не робот|ddos-guard|firewall/i;

// ---------- network ----------

const isPrivate = host => /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.|\[)|\.(local|lan|internal|home)$/i.test(host);

async function get(url, {limit, signal, accept, home}) {
  // A public page must not make the browser probe the local network.
  if (home && /^http/.test(url) && isPrivate(new URL(url).hostname) && !isPrivate(new URL(home).hostname)) {
    throw new Error('private address');
  }
  const response = await fetch(url, {
    credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'follow', signal,
    headers: accept ? {accept} : {},
  });
  const reader = response.body?.getReader();
  const chunks = [];
  let size = 0;
  while (reader) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { reader.cancel(); throw new Error('too large'); }
    chunks.push(value);
  }
  return {ok: response.ok, status: response.status, url: response.url || url,
          type: response.headers.get('content-type') ?? '', blob: new Blob(chunks)};
}

async function textOf({blob, type}) {
  const bytes = await blob.arrayBuffer();
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 2048));
  const charset = type.match(/charset=["']?([\w-]+)/i)?.[1] ?? head.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ?? 'utf-8';
  try { return new TextDecoder(charset).decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}

// ---------- images ----------

/** Removes everything active from an SVG and gives it an explicit size. */
export function cleanSvg(source) {
  source = source.replace(/<!DOCTYPE[^>[]*(\[[^\]]*\])?[^>]*>/i, '')
      .replace(/\(\s*prefers-color-scheme:\s*dark\s*\)/gi, '(max-width: 0px)')
      .replace(/\(\s*prefers-color-scheme:\s*light\s*\)/gi, '(min-width: 0px)');
  let doc = new DOMParser().parseFromString(source, 'image/svg+xml');
  if (doc.querySelector('parsererror')) {
    // Undeclared prefixes and bare ampersands: the HTML parser is forgiving.
    const svg = new DOMParser().parseFromString(source, 'text/html').querySelector('svg');
    if (!svg) return null;
    doc = new DOMParser().parseFromString(new XMLSerializer().serializeToString(svg), 'image/svg+xml');
  }
  const root = doc.documentElement;
  if (root.localName !== 'svg' || doc.querySelector('parsererror')) return null;
  for (const el of root.querySelectorAll('script, foreignObject, iframe, audio, video, animate, animateTransform, animateMotion, set')) el.remove();
  for (const el of [root, ...root.querySelectorAll('*')]) {
    for (const attribute of [...el.attributes]) {
      const link = /(^|:)href$/i.test(attribute.name);
      if (/^on/i.test(attribute.name) || (link && !/^(#|data:image\/)/.test(attribute.value.trim()))) el.removeAttributeNode(attribute);
    }
  }
  const number = name => /%|em/.test(root.getAttribute(name) ?? '%') ? 0 : parseFloat(root.getAttribute(name)) || 0;
  let box = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  if (box.length !== 4 || !box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0) {
    box = [0, 0, number('width') || 300, number('height') || 150];
  }
  for (const name of ['display', 'width', 'height', 'position', 'opacity', 'visibility', 'transform', 'max-width', 'max-height',
                      'min-width', 'min-height', 'margin', 'padding', 'top', 'left', 'inset', 'filter']) root.style?.removeProperty(name);
  for (const name of ['class', 'x', 'y', 'opacity', 'hidden', 'preserveAspectRatio']) root.removeAttribute(name);
  return {root, box};
}

function svgBlob(root, [x, y, w, h], longest) {
  const k = longest / Math.max(w, h);
  root.setAttribute('viewBox', [x, y, w, h].map(v => +v.toFixed(3)).join(' '));
  root.setAttribute('width', Math.max(1, Math.round(w * k)));
  root.setAttribute('height', Math.max(1, Math.round(h * k)));
  return new Blob([new XMLSerializer().serializeToString(root)], {type: 'image/svg+xml'});
}

async function decode(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    // The decoded image stays valid after revoking.
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
}

function raster(image, longest, crop) {
  const source = crop ?? {x: 0, y: 0, w: image.naturalWidth || 300, h: image.naturalHeight || 150};
  const k = Math.min(1, longest / Math.max(source.w, source.h));
  const w = Math.max(1, Math.round(source.w * k));
  const h = Math.max(1, Math.round(source.h * k));
  const canvas = new OffscreenCanvas(w, h);
  const context = canvas.getContext('2d', {willReadFrequently: true});
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, source.x, source.y, source.w, source.h, 0, 0, w, h);
  return {canvas, context, w, h, k};
}

const pixels = ({context, w, h}) => context.getImageData(0, 0, w, h);

/** Decodes and analyses any image blob. Returns null if it cannot be a logo. */
export async function inspect(blob) {
  const start = new TextDecoder().decode(await blob.slice(0, 1024).arrayBuffer());
  const vector = /<svg[\s>]/i.test(start) || (/^\s*(<\?xml|<!--|<!doctype svg)/i.test(start) && /svg/i.test(blob.type + start));
  let svg = null;
  let image;
  if (vector) {
    svg = cleanSvg(await blob.text());
    if (!svg) return null;
    image = await decode(svgBlob(svg.root, svg.box, SAMPLE));
  } else {
    image = await decode(blob);
  }
  if (image.naturalWidth < 8 || image.naturalHeight < 8) return null;
  const small = raster(image, SAMPLE);
  let data = pixels(small);
  let info = analyse(data.data, small.w, small.h);
  if (!info || info.sheet) return null;
  const real = vector ? 1 : realScale(data.data, small.w, small.h);

  // An app icon exported on a white square: a coloured plate inside a white one.
  let knocked = null;
  if (info.plate && !info.mono && info.box.w * info.box.h > 0.2 * small.w * small.h) {
    const inner = findPlate(data.data, small.w, info.box);
    const outer = info.plate;
    if (inner && Math.max(...inner.map((v, i) => Math.abs(v - outer[i]))) > 40) {
      knocked = outer;
      knockOut(data.data, small.w, small.h, outer);
      const again = analyse(data.data, small.w, small.h);
      if (again) info = again; else knocked = null;
    }
  }
  const {box} = info;
  const crop = {x: box.x / small.k, y: box.y / small.k, w: box.w / small.k, h: box.h / small.k};
  // Sizes count real pixels, not the ones an enlarged picture was given.
  return {image, svg, info, crop, knocked, vector, real, width: crop.w * real, height: crop.h * real, k: small.k,
          sampleWidth: small.w, sampleHeight: small.h};
}

/**
 * Trims the logo and stores it. mono: store it as an alpha mask. px: width up
 * to which a picture made of pixels stays clear.
 */
export async function storeLogo({image, svg, info, crop, knocked, sampleWidth, real = 1}, mono) {
  if (svg && !(mono && info.plate) && !knocked) {
    const [x, y, w] = svg.box;
    const k = w / sampleWidth;
    const pad = 0.6;
    const box = [x + (info.box.x - pad) * k, y + (info.box.y - pad) * k, (info.box.w + 2 * pad) * k, (info.box.h + 2 * pad) * k];
    const blob = svgBlob(svg.root, box, 512);
    // Huge exported SVGs would slow down every new tab: rasterise them.
    if (blob.size < 60000) return {logo: await putAsset(blob), ratio: box[2] / box[3]};
  }
  let source = crop;
  if (svg) {
    const scale = STORED / Math.max(crop.w, crop.h);
    image = await decode(svgBlob(svg.root, svg.box, Math.max(image.naturalWidth, image.naturalHeight) * scale));
    source = {x: crop.x * scale, y: crop.y * scale, w: crop.w * scale, h: crop.h * scale};
  }
  const pad = 1;
  source = {x: Math.max(0, Math.floor(source.x) - pad), y: Math.max(0, Math.floor(source.y) - pad),
            w: Math.ceil(source.w) + 2 * pad, h: Math.ceil(source.h) + 2 * pad};
  source.w = Math.min(source.w, image.naturalWidth - source.x);
  source.h = Math.min(source.h, image.naturalHeight - source.y);
  let picture;
  if (knocked) {
    const whole = raster(image, 1024);
    const all = pixels(whole);
    knockOut(all.data, whole.w, whole.h, knocked);
    whole.context.putImageData(all, 0, 0);
    const k = whole.k;
    const cut = new OffscreenCanvas(Math.max(1, Math.round(source.w * k)), Math.max(1, Math.round(source.h * k)));
    cut.getContext('2d').drawImage(whole.canvas, -Math.round(source.x * k), -Math.round(source.y * k));
    picture = {canvas: cut, context: cut.getContext('2d'), w: cut.width, h: cut.height};
  } else {
    picture = raster(image, STORED, source);
  }
  if (info.plate) {
    // Without its plate the logo survives a change of the tile colour.
    const all = pixels(picture);
    if (mono) toMask(all.data, info.plate, info.mono);
    else knockOut(all.data, picture.w, picture.h, info.plate);
    picture.context.putImageData(all, 0, 0);
  }
  return {logo: await putAsset(await picture.canvas.convertToBlob({type: 'image/png'})), ratio: picture.w / picture.h,
          ...(svg ? {} : {px: Math.round(picture.w * real)})};
}

/**
 * What the engine thinks of a logo stored by an older version: null if it would
 * not accept it, px as in storeLogo, soft if it is too small for a tile.
 */
export async function review(blob) {
  try {
    const seen = blob && await inspect(blob);
    if (!seen) return null;
    if (seen.vector) return {};
    const px = Math.round(seen.image.naturalWidth * seen.real);
    return {px, soft: isSoft({...seen, ratio: seen.width / seen.height})};
  } catch {
    return null;
  }
}
const isSoft = ({width, height, ratio}) => ratio > 1.75 ? height < 34 : Math.min(width, height) < 56;

/** Design from one image: used for uploads and for alternatives in the editor. */
export async function designFromImage(blob, colors = {}) {
  const seen = await inspect(blob);
  if (!seen) throw new Error($t('Не удалось прочитать изображение'));
  const look = paint(seen.info, colors);
  const {logo, ratio, px} = await storeLogo(seen, look.mono);
  const hex = rgb => '#' + rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
  return {logo, ratio, px, mono: look.mono, bg: hex(look.bg), fg: hex(look.fg),
          kind: classify(seen.info, {hinted: true}), votes: logoVotes(seen.info, 40)};
}

/** Any uploaded picture, downscaled, for backgrounds. */
export async function storePicture(blob, longest) {
  const image = await decode(blob);
  const result = raster(image, longest);
  const sample = raster(image, 24);
  const {data} = pixels(sample);
  const mean = [0, 0, 0];
  for (let i = 0; i < data.length; i++) if (i % 4 < 3) mean[i % 4] += data[i] / (data.length / 4);
  return {asset: await putAsset(await result.canvas.convertToBlob({type: 'image/webp', quality: 0.86})), color: mean.map(Math.round)};
}

// ---------- orchestration ----------

async function sprite(external, base, options) {
  const [path, id] = external.split('#');
  const url = absolute(path, base);
  if (!url || !id) return null;
  const doc = new DOMParser().parseFromString(await textOf(await get(url, options)), 'image/svg+xml');
  const symbol = doc.getElementById(id);
  if (!symbol) return null;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(NS, 'svg');
  if (symbol.getAttribute('viewBox')) svg.setAttribute('viewBox', symbol.getAttribute('viewBox'));
  const defs = [...doc.querySelectorAll('defs')].map(each => each.cloneNode(true));
  svg.append(...defs, ...[...symbol.childNodes].map(each => each.cloneNode(true)));
  return new XMLSerializer().serializeToString(svg);
}

/**
 * url: site address. live: optional data collected by live.js from the opened
 * page. variants: how many alternatives to store for the editor.
 */
export async function detect(url, {live = null, variants = 0, debug = false} = {}) {
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 22000);
  const step = ms => AbortSignal.any([controller.signal, AbortSignal.timeout(ms)]);
  const address = new URL(url);
  const root = address.origin;
  let home = url;
  let html = '';
  let error = null;
  try {
    if (/^https?:$/.test(address.protocol)) {
      try {
        const page = await get(url, {limit: 6e6, signal: step(12000), accept: 'text/html,application/xhtml+xml,*/*;q=0.8'});
        const text = await textOf(page);
        const title = text.match(/<title[^>]*>([^<]*)/i)?.[1] ?? '';
        if (/^https?:/.test(page.url)) home = page.url;
        // A script-only stub that reloads itself is a robot check, not the site.
        const stub = text.length < 4000 && !title && /<noscript>\s*<meta[^>]+refresh|servicepipe|challenge/i.test(text);
        if (!page.ok) error = `HTTP ${page.status}`;
        else if (stub || CHALLENGE.test(title)) error = 'challenge';
        else html = text;
      } catch (failure) {
        error = failure.name === 'TimeoutError' || failure.name === 'AbortError' ? 'timeout' : 'network';
      }
    }
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const base = absolute(doc.querySelector('base[href]')?.getAttribute('href') ?? home, home) ?? home;
    const meta = metaCandidates(doc, base);
    const host = address.hostname || address.pathname;
    const options = {limit: 3e6, signal: step(9000), home: url};
    const words = [host.replace(/^(www|m)\./, '').split('.').slice(0, -1).pop(), ...meta.names.slice(0, 2).map(n => n.text)]
        .filter(word => word && word.length > 1 && word.length < 25).map(word => word.toLowerCase());

    const web = /^https?:$/.test(address.protocol) && error !== 'timeout';
    const json = async (link, read) => {
      try { read(JSON.parse(await textOf(await get(link, options))), link); } catch { /* optional source */ }
    };
    const readManifest = (data, link) => {
      for (const key of ['short_name', 'name']) if (typeof data[key] === 'string') meta.names.push({text: data[key], weight: key === 'name' ? 16 : 20});
      meta.votes.push({color: parseColor(data.theme_color), weight: 20}, {color: parseColor(data.background_color), weight: 8});
      for (const icon of [].concat(data.icons ?? []).slice(0, 30)) {
        const src = icon && absolute(icon.src, link);
        if (src && !/monochrome/.test(icon.purpose ?? '')) {
          meta.list.push({source: /maskable/.test(icon.purpose ?? '') ? 'maskable' : 'manifest', url: src, size: Math.max(0, ...String(icon.sizes ?? '').match(/\d+/g)?.map(Number) ?? [0]) || 96});
        }
      }
      if (data.layout?.logo) readTableau(data, link);
    };
    const readTableau = (data, link) => {
      const {logo, color, show_title: titled} = data.layout ?? {};
      const src = typeof logo === 'string' && absolute(logo, link);
      if (!src) return;
      meta.list.push({source: 'tableau', url: src, hinted: true, titled: !titled});
      meta.tileColor = parseColor(color);
      meta.votes.push({color: meta.tileColor, weight: 90});
    };
    const sheets = [...doc.querySelectorAll('link[rel~="stylesheet" i][href]')].filter(link => !/print/.test(link.media)).slice(0, 8);
    const [cssTexts] = await Promise.all([
      Promise.all(sheets.map(link => get(absolute(link.getAttribute('href'), base), options)
          .then(async sheet => sheet.ok ? textOf(sheet) : '').catch(() => ''))),
      meta.manifest ? json(meta.manifest, readManifest)
          : error && web ? Promise.all(['/manifest.json', '/site.webmanifest'].map(path => json(root + path, readManifest))) : null,
      meta.tableau ? json(meta.tableau, readTableau) : null,
    ]);
    const css = parseCss([...[...doc.querySelectorAll('style')].map(style => style.textContent), ...cssTexts]);
    const {votes, header: pageHeader} = cssVotes(doc, css);
    let header = pageHeader;

    const candidates = pageCandidates(doc, home, base, css, words);
    if (web) candidates.push(...scanText(html, base, words));
    // The largest icon of each kind is enough: the others are the same drawing.
    for (const source of ['tableau', 'svgicon', 'mask', 'apple', 'manifest', 'maskable', 'icon', 'tile', 'jsonld', 'og', 'header']) {
      const same = meta.list.filter(each => each.source === source).sort((a, b) => Math.min(b.size ?? 0, 512) - Math.min(a.size ?? 0, 512));
      candidates.push(...same.slice(0, source === 'header' ? 3 : 1));
    }
    if (web && !meta.list.some(each => each.source === 'apple')) candidates.push({source: 'apple', url: `${root}/apple-touch-icon.png`, size: 180});
    if (web && !meta.list.some(each => each.source === 'icon')) candidates.push({source: 'icon', url: `${root}/favicon.ico`, size: 32});
    if (globalThis.chrome?.runtime?.getURL) {
      // The icon the browser itself remembers from visits; no network involved.
      const local = new URL(chrome.runtime.getURL('/_favicon/'));
      local.search = new URLSearchParams({pageUrl: url, size: '128'});
      candidates.push({source: 'browser', url: local.href, local: true});
    }
    if (live) {
      for (const each of live.logos ?? []) candidates.unshift({source: 'live', hint: each.hint, hinted: true, svg: each.svg, url: each.url});
      header = parseColor(live.header)?.slice(0, 3) ?? header;
      if (live.tableau) {
        const logo = absolute(live.tableau.match(/logo=([^,\s]+)/)?.[1] ?? '', home);
        meta.tileColor = parseColor(live.tableau.match(/color=([^,\s]+)/)?.[1]);
        if (logo) candidates.push({source: 'tableau', url: logo, titled: true, hinted: true});
        votes.push({color: meta.tileColor, weight: 90});
      }
      if (live.theme) votes.push({color: parseColor(live.theme), weight: 26});
      if (live.name) meta.names.push({text: live.name, weight: 24});
      if (live.title) meta.names.push({text: live.title, weight: 10});
      votes.push({color: header, weight: 24});
      for (const icon of live.icons ?? []) candidates.push({source: 'icon', url: icon, size: 128});
    }

    const seen = new Set();
    const ranked = (await Promise.all(candidates.filter(({url: link}) => !link || (!seen.has(link) && seen.add(link))).map(async candidate => {
      try {
        let blob;
        if (candidate.element || candidate.svg) {
          let source = candidate.svg;
          if (candidate.element) {
            const own = standaloneSvg(candidate.element, doc, css);
            if (!own) return null;
            source = own.external ? await sprite(own.external, base, options) : own.source;
          }
          if (!source) return null;
          blob = new Blob([source], {type: 'image/svg+xml'});
        } else {
          const response = await get(candidate.url, candidate.local ? {limit: 1e6, signal: step(3000)} : options);
          if (!response.ok || /text\/html/.test(response.type)) return null;
          if (candidate.local && await isDefaultFavicon(response.blob)) return null;
          blob = new Blob([response.blob], {type: response.type.split(';')[0]});
        }
        const image = await inspect(blob);
        if (!image) return null;
        candidate = {...candidate, vector: image.vector, width: image.width, height: image.height};
        return {candidate, image, info: image.info, kind: classify(image.info, candidate), score: score(candidate, image.info)};
      } catch {
        return null;
      }
    }))).filter(Boolean);

    const name = siteName(meta.names, host);
    const context = {votes: [...meta.votes, ...votes], header, tileColor: meta.tileColor?.slice(0, 3) ?? null, name};
    const {pick, ...look} = design(ranked, context);
    const saved = pick ? await storeLogo(pick.image, look.mono) : {logo: null, ratio: 1};
    const auto = {v: VERSION, ...look, ...saved, ratio: +saved.ratio.toFixed(4), name,
                  source: pick?.candidate.source ?? 'none', live: Boolean(live), error};
    const result = {auto, variants: []};
    if (debug) {
      result.debug = ranked.sort((a, b) => b.score - a.score).map(({candidate, image, info, kind, score: value}) => ({
        source: candidate.source, kind, score: Math.round(value), hint: candidate.hint, url: (candidate.url ?? 'inline').slice(0, 110),
        size: `${Math.round(candidate.width)}x${Math.round(candidate.height)}`, runs: info.runs, complexity: info.complexity, real: image?.real,
        plate: info.plate && String(info.plate), mono: info.mono && String(info.mono), colors: info.colors.slice(0, 3).map(c => `${c.color}:${c.share.toFixed(2)}`)}));
    }
    const used = new Set([auto.logo]);
    for (const other of ranked.filter(each => each.score > 0).sort((a, b) => b.score - a.score)) {
      if (result.variants.length >= variants) break;
      const one = design([other], context);
      const file = await storeLogo(other.image, one.mono);
      if (used.has(file.logo)) continue;
      used.add(file.logo);
      result.variants.push({...file, kind: one.kind, mono: one.mono, bg: one.bg, fg: one.fg, showName: one.showName});
    }
    return result;
  } finally {
    clearTimeout(deadline);
  }
}

let fallbackIcon;
/** chrome://favicon returns a globe for unknown sites; that is not a logo. */
async function isDefaultFavicon(blob) {
  fallbackIcon ??= (async () => {
    const url = new URL(chrome.runtime.getURL('/_favicon/'));
    url.search = new URLSearchParams({pageUrl: 'https://unknown.invalid/', size: '128'});
    return bytes(await (await fetch(url)).blob());
  })();
  return await fallbackIcon === await bytes(blob);
}
const bytes = async blob => new Uint8Array(await blob.arrayBuffer()).join();

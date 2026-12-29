// Pure helpers of the download window: what yt-dlp says, times and sizes.

import '../shared/t.js';
/** 3725.4 -> "1:02:05". Tenths only when asked. */
export function clock(seconds, tenths = false) {
  const all = Math.max(0, tenths ? Math.round(seconds * 10) / 10 : Math.floor(seconds + 0.001));
  const h = Math.floor(all / 3600), m = Math.floor(all / 60) % 60, s = all % 60;
  const rest = (tenths && s % 1 ? s.toFixed(1) : String(Math.floor(s))).replace('.', ',');
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${s < 10 ? '0' : ''}${rest}`;
}

/** "1:02:05,5", "62.05", "125" -> seconds, or null. */
export function parseClock(text) {
  const parts = text.trim().replace(',', '.').split(/[:\s]+/);
  if (!parts.length || parts.length > 3 || !parts.every((part, i) => (i === parts.length - 1 ? /^\d+(\.\d+)?$/ : /^\d+$/).test(part))) return null;
  return parts.reduce((sum, part) => sum * 60 + Number(part), 0);
}

export function size(bytes) {
  if (!(bytes > 0)) return '';
  const units = [$t('Б'), $t('КБ'), $t('МБ'), $t('ГБ')];
  const step = Math.min(3, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** step;
  return `${value.toLocaleString($t.language, {maximumFractionDigits: value < 10 && step > 1 ? 1 : 0})} ${units[step]}`;
}

const weigh = (format, duration) => format.filesize || format.filesize_approx || (format.tbr || (format.vbr || 0) + (format.abr || 0)) * 125 * (duration || 0) || 0;

/** What the window needs of a description by yt-dlp. */
export function digest(json) {
  const info = typeof json === 'string' ? JSON.parse(json) : json;
  if (info._type === 'playlist' || info.entries) {
    const entries = (info.entries ?? []).map((entry, i) => ({entry, item: i + 1})).filter(({entry}) => entry).map(({entry, item}) =>
        entry.formats || entry.direct ? {...one(entry), item} : {title: entry.title || $t`Видео ${item}`, url: entry.url, duration: entry.duration || 0, thumbnail: entry.thumbnail || entry.thumbnails?.at(-1)?.url || null});
    // The title of a page with one video is better than the "(1)" made from it.
    return entries.length === 1 && entries[0].qualities ? {...entries[0], title: info.title || entries[0].title} : {title: info.title || '', entries};
  }
  return one(info);
}

function one(info) {
  const duration = info.duration || 0;
  const formats = (info.formats ?? [info]).filter(format => !format.has_drm);
  const sound = formats.filter(f => f.acodec !== 'none' && (f.vcodec === 'none' || f.resolution === 'audio only')).sort((a, b) => (b.abr || b.tbr || 0) - (a.abr || a.tbr || 0));
  const aac = sound.find(f => /^mp4a/.test(f.acodec ?? '')) ?? sound[0];
  const found = new Map();
  for (const format of formats) {
    if (format.vcodec === 'none' || !format.height) continue;
    const res = Math.min(format.height, format.width || format.height);
    if (res < 100) continue;
    const label = Number(/^(\d{3,4})p/.exec(format.format_note ?? '')?.[1]) || res;
    // The same choice as the one in media_service.cc: H.264 first.
    const value = (/^(avc|h264)/.test(format.vcodec ?? '') ? 1e9 : 0) + (format.tbr || 0);
    const old = found.get(label);
    if (!old || value > old.value) {
      found.set(label, {label, height: res, value, bytes: weigh(format, duration) + (format.acodec === 'none' && aac ? weigh(aac, duration) : 0)});
    }
  }
  return {
    title: info.title || '', url: info.webpage_url || info.original_url || info.url || '', duration, live: Boolean(info.is_live), thumbnail: info.thumbnail || null,
    site: info.extractor_key && info.extractor_key !== 'Generic' ? info.extractor_key : '',
    drm: Boolean((info.formats ?? []).length && !formats.length),
    // Media without a picture, such as a podcast.
    sound: formats.length > 0 && formats.every(f => f.vcodec === 'none'),
    qualities: [...found.values()].sort((a, b) => b.label - a.label).map(({value, ...rest}) => rest),
  };
}

/** The chosen height, or the closest lower one that exists. */
export function pick(qualities, wanted) {
  return qualities.find(q => q.label <= wanted) ?? qualities.at(-1) ?? null;
}

/** An error of yt-dlp in plain words. `retry`: a newer yt-dlp may help. */
export function explain(error) {
  const has = pattern => pattern.test(error);
  if (has(/DRM/)) return {text: $t('Видео защищено от копирования (DRM), скачать его нельзя.')};
  if (has(/unsupported url|no video (formats )?found|no media found|there('s| is) no video/i)) return {text: $t('На этой странице не нашлось видео или звука для скачивания.'), none: true};
  if (has(/sign in|log ?in|cookies|private|members[- ]only|age[- ]restrict|confirm your age|premium|subscri|account/i)) return {text: $t('Сайт отдаёт это только после входа, а входы и cookies загрузчику не передаются.')};
  if (has(/(your|this) (country|region|location)|geo[- ]?restrict/i)) return {text: $t('Сайт не отдаёт это видео в вашей стране.')};
  if (has(/unavailable|removed|does not exist|HTTP Error 404/i)) return {text: $t('Сайт отвечает, что видео недоступно.'), retry: true};
  if (has(/getaddrinfo|timed? ?out|connection|resolve|network|SSL/i)) return {text: $t('Нет связи с сайтом.')};
  if (has(/No space left|not enough space/i)) return {text: $t('На диске не хватает места.')};
  return {text: $t('Сайт не отдал видео.'), retry: true};
}

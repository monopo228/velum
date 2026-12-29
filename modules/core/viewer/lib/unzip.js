// ZIP access with hard limits. Declared sizes are checked before inflating and
// fflate never writes past the declared size, so a lying header cannot expand.
import '../../shared/t.js';
import {unzipSync, zipSync} from '../vendor/fflate/fflate.js';

export const LIMITS = {entries: 10000, entry: 256e6, total: 600e6, ratio: 1000};

export function unzip(bytes, limits = LIMITS) {
  let entries = 0, total = 0;
  const raw = unzipSync(bytes, {filter(f) {
    if (++entries > limits.entries) throw new Error($t('В архиве документа слишком много файлов'));
    if (f.name.endsWith('/') || f.name === '__proto__') return false;
    total += f.originalSize;
    if (f.originalSize > limits.entry || total > limits.total ||
        (f.originalSize > 20e6 && f.originalSize > f.size * limits.ratio)) {
      throw new Error($t('Документ распаковывается в слишком большой объём, открытие остановлено'));
    }
    return true;
  }});
  return new Map(Object.entries(raw).map(([k, v]) => [k.replace(/\\/g, '/').replace(/^\//, ''), v]));
}

// Uncompressed copy for third-party parsers: they only ever see verified sizes.
export const repack = files => zipSync(Object.fromEntries(files), {level: 0});

export function zipType(files) {
  const mime = files.has('mimetype') ? new TextDecoder().decode(files.get('mimetype')).trim() : '';
  const odf = /opendocument\.(text|spreadsheet|presentation)/.exec(mime)?.[1];
  if (odf) return {text: 'odt', spreadsheet: 'ods', presentation: 'odp'}[odf];
  for (const k of files.keys()) {
    if (k.startsWith('word/')) return 'docx';
    if (k.startsWith('xl/')) return 'xlsx';
    if (k.startsWith('ppt/')) return 'pptx';
  }
}

// Parses untrusted office files away from the page. One Worker per document;
// the page terminates it on timeout.
import '../shared/t.js';
import {sniff} from './types.js';
import {unzip, repack, zipType} from './lib/unzip.js';
import {readCfb, cfbType} from './lib/cfb.js';
import {decodeText} from './lib/encoding.js';

async function parse(bytes, hint, encoding) {
  let type = sniff(bytes), files, cfb;
  if (type === 'zip') {
    files = unzip(bytes);
    type = zipType(files);
    if (!type) throw new Error($t('Это архив, а не документ известного формата'));
  } else if (type === 'ole') {
    cfb = readCfb(bytes);
    type = cfbType(cfb);
    if (!type) throw new Error($t('Неизвестный тип документа Office'));
  }
  if (type === 'pdf' || type === 'image') return {type};
  if (!type) {
    // Files called .xls or .doc are often HTML or plain text: show their text.
    type = ['csv', 'md'].includes(hint) ? hint : 'txt';
    if (type === 'txt' && bytes.subarray(0, 4096).includes(0) && !/^utf-16/.test(decodeText(bytes).encoding)) {
      throw new Error($t('Содержимое файла не похоже на документ'));
    }
  }
  switch (type) {
    case 'docx': case 'pptx': return {type, zip: repack(files)};
    case 'odt': case 'odp': return {type, model: (await import('./parsers/odf.js')).parseOdf(files, type === 'odp')};
    case 'doc': return {type, model: (await import('./parsers/doc.js')).parseDoc(cfb)};
    case 'ppt': return {type, model: (await import('./parsers/ppt.js')).parsePpt(cfb)};
    case 'rtf': return {type, model: (await import('./parsers/rtf.js')).parseRtf(bytes)};
    case 'xls': case 'xlsx': case 'ods':
      return {type, model: (await import('./parsers/sheet.js')).parseSheet(files ? repack(files) : bytes, files, type)};
    default: {
      const t = decodeText(bytes, encoding ?? undefined);
      if (type === 'csv') return {type, encoding: t.encoding, model: (await import('./parsers/sheet.js')).parseCsv(t.text)};
      return {type, ...t};
    }
  }
}

onmessage = async ({data: {bytes, hint, encoding}}) => {
  try {
    const result = await parse(bytes, hint, encoding), move = [];
    if (result.zip) move.push(result.zip.buffer);
    postMessage({result}, move);
  } catch (e) {
    // Parser internals mean nothing to the user; own messages are in Russian.
    postMessage({error: /[а-я]/i.test(e.message) ? e.message : $t('Документ повреждён или имеет неподдерживаемую структуру'), detail: String(e.stack ?? e)});
  }
};

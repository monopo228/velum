// Document formats known to the viewer: how the background recognises them in
// a response, and how the viewer recognises them in the bytes themselves.
const OOXML = 'application/vnd.openxmlformats-officedocument.';
const ODF = 'application/vnd.oasis.opendocument.';

// `on` is the default of the interception switch. TXT is off: Chromium already
// shows text/plain as ordinary selectable DOM text.
export const FORMATS = {
  pdf: {label: 'PDF', mime: ['application/pdf', 'application/x-pdf'], ext: ['pdf'], on: true},
  docx: {label: 'DOCX', mime: [`${OOXML}wordprocessingml.document`, `${OOXML}wordprocessingml.template`,
    'application/vnd.ms-word.document.macroenabled.12'], ext: ['docx', 'docm', 'dotx'], on: true},
  doc: {label: 'DOC', mime: ['application/msword'], ext: ['doc', 'dot'], on: true},
  odt: {label: 'ODT', mime: [`${ODF}text`], ext: ['odt', 'ott'], on: true},
  rtf: {label: 'RTF', mime: ['application/rtf', 'text/rtf', 'application/x-rtf'], ext: ['rtf'], on: true},
  xlsx: {label: 'XLSX', mime: [`${OOXML}spreadsheetml.sheet`, `${OOXML}spreadsheetml.template`,
    'application/vnd.ms-excel.sheet.macroenabled.12', 'application/vnd.ms-excel.sheet.binary.macroenabled.12'],
    ext: ['xlsx', 'xlsm', 'xltx', 'xlsb'], on: true},
  xls: {label: 'XLS', mime: ['application/vnd.ms-excel', 'application/x-msexcel'], ext: ['xls', 'xlt'], on: true},
  ods: {label: 'ODS', mime: [`${ODF}spreadsheet`], ext: ['ods', 'ots'], on: true},
  csv: {label: 'CSV', mime: ['text/csv', 'text/x-csv', 'application/csv', 'text/tab-separated-values'],
    ext: ['csv', 'tsv'], on: true},
  pptx: {label: 'PPTX', mime: [`${OOXML}presentationml.presentation`, `${OOXML}presentationml.slideshow`,
    `${OOXML}presentationml.template`, 'application/vnd.ms-powerpoint.presentation.macroenabled.12'],
    ext: ['pptx', 'pptm', 'ppsx', 'potx'], on: true},
  ppt: {label: 'PPT', mime: ['application/vnd.ms-powerpoint', 'application/mspowerpoint'], ext: ['ppt', 'pps', 'pot'], on: true},
  odp: {label: 'ODP', mime: [`${ODF}presentation`], ext: ['odp', 'otp'], on: true},
  md: {label: 'Markdown', mime: ['text/markdown', 'text/x-markdown'], ext: ['md', 'markdown'], on: true},
  txt: {label: 'TXT', mime: ['text/plain'], ext: ['txt', 'log'], on: false},
};

export const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'];
const EXT = new Map();
for (const [type, f] of Object.entries(FORMATS)) for (const e of f.ext) EXT.set(e, type);
for (const e of IMAGE_EXT) EXT.set(e, 'image');

export const DEFAULTS = {
  types: Object.fromEntries(Object.entries(FORMATS).map(([k, f]) => [k, f.on])),
  ocrLangs: ['rus', 'eng', 'srp', 'srp_latn'],
};

export const mergeSettings = s => ({...DEFAULTS, ...s, types: {...DEFAULTS.types, ...s?.types}});

export const typeByName = name => EXT.get(/\.([a-z0-9]+)$/i.exec(name ?? '')?.[1].toLowerCase());

export function typeByMime(mime) {
  mime = (mime ?? '').split(';')[0].trim().toLowerCase();
  if (/^image\/(?!svg)/.test(mime)) return 'image';
  for (const [type, f] of Object.entries(FORMATS)) if (f.mime.includes(mime)) return type;
}

const latin = (b, from, to) => String.fromCharCode(...b.subarray(from, to));

// Bytes win over names and headers: servers often mislabel office files.
// Returns 'zip' or 'ole' when the container has to be opened to tell more.
export function sniff(b) {
  const head = latin(b, 0, Math.min(1024, b.length));
  if (head.includes('%PDF-')) return 'pdf';
  if (head.startsWith('PK\x03\x04')) return 'zip';
  if (head.startsWith('\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1')) return 'ole';
  if (/^(\xef\xbb\xbf)?\s*\{\\rtf/.test(head)) return 'rtf';
  if (head.startsWith('\x89PNG') || head.startsWith('\xff\xd8\xff') || head.startsWith('GIF8') ||
      /^RIFF....WEBP/s.test(head) || /^....ftypavi[fs]/s.test(head) || /^BM.{12}[\x0c\x28\x6c\x7c]\0/s.test(head)) return 'image';
}

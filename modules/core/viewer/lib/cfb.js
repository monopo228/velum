// Reader for OLE compound files (MS-CFB), the container of DOC, XLS and PPT.
import '../../shared/t.js';
export function readCfb(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ssz = 1 << v.getUint16(30, true), mini = 1 << v.getUint16(32, true);
  if ((ssz !== 512 && ssz !== 4096) || mini !== 64) throw new Error($t('Повреждённый контейнер OLE'));
  const max = Math.ceil(bytes.length / ssz);
  const at = s => (s + 1) * ssz;
  const u32 = o => o + 4 <= bytes.length ? v.getUint32(o, true) : 0xfffffffe;
  const difat = [];
  for (let i = 0; i < 109; i++) difat.push(u32(76 + i * 4));
  for (let s = u32(68), n = 0; s < 0xfffffffa && n < max; n++) {
    for (let i = 0; i < ssz / 4 - 1; i++) difat.push(u32(at(s) + i * 4));
    s = u32(at(s) + ssz - 4);
  }
  const fat = [];
  for (const s of difat) if (s < max) for (let i = 0; i < ssz / 4; i++) fat.push(u32(at(s) + i * 4));
  const chain = (start, table, limit) => {
    const out = [], seen = new Set();
    for (let s = start; s < 0xfffffffa && s < limit && !seen.has(s); s = table[s] ?? 0xfffffffe) { seen.add(s); out.push(s); }
    return out;
  };
  const read = (start, size) => {
    const c = chain(start, fat, max), out = new Uint8Array(Math.min(size ?? Infinity, c.length * ssz));
    c.forEach((s, i) => { if (i * ssz < out.length) out.set(bytes.subarray(at(s), at(s) + Math.min(ssz, out.length - i * ssz)), i * ssz); });
    return out;
  };
  const dir = read(u32(48)), dv = new DataView(dir.buffer);
  const miniFat = new Uint32Array(read(u32(60)).slice().buffer);
  const cutoff = u32(56);
  let miniStream;
  const streams = new Map();
  for (let o = 0; o + 128 <= dir.length; o += 128) {
    const type = dir[o + 66], len = dv.getUint16(o + 64, true);
    if (!type || len < 2 || len > 64) continue;
    const name = new TextDecoder('utf-16le').decode(dir.subarray(o, o + len - 2));
    const start = dv.getUint32(o + 116, true), size = dv.getUint32(o + 120, true);
    if (type === 5) miniStream = read(start, size);
    else if (type === 2 && !streams.has(name)) streams.set(name, {start, size});
  }
  return {
    names: [...streams.keys()],
    get(name) {
      const e = streams.get(name);
      if (!e) return;
      if (e.size >= cutoff) return read(e.start, e.size);
      const c = chain(e.start, miniFat, miniFat.length), out = new Uint8Array(Math.min(e.size, c.length * 64));
      c.forEach((s, i) => { if (i * 64 < out.length) out.set(miniStream.subarray(s * 64, s * 64 + Math.min(64, out.length - i * 64)), i * 64); });
      return out;
    },
  };
}

export function cfbType(cfb) {
  const has = n => cfb.names.includes(n);
  if (has('EncryptedPackage')) throw new Error($t('Документ защищён паролем. Просмотр зашифрованных файлов Office не поддерживается'));
  if (has('WordDocument')) return 'doc';
  if (has('Workbook') || has('Book')) return 'xls';
  if (has('PowerPoint Document')) return 'ppt';
}

// Finds a PNG or JPEG inside an OfficeArt blip record.
export function blipImage(b) {
  for (let i = 0; i < Math.min(b.length - 4, 120); i++) {
    if (b[i] === 0x89 && b[i + 1] === 0x50 && b[i + 2] === 0x4e && b[i + 3] === 0x47) return {mime: 'image/png', bytes: b.slice(i)};
    if (b[i] === 0xff && b[i + 1] === 0xd8 && b[i + 2] === 0xff) return {mime: 'image/jpeg', bytes: b.slice(i)};
  }
}

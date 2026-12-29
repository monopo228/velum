// Everything that leaves the computer goes through here. WebCrypto only.
//
// One random key of 32 bytes is made for a new vault. It is never stored: the
// keys made from it are, and those cannot be read back by a script. The vault
// file holds it encrypted with the password of the user; written down in
// letters it is the recovery key.
const text = new TextEncoder();
const FORMAT = 1;
// OWASP asks for 600 000 with SHA-256; the work is done once per device.
export const ITERATIONS = 1_000_000;
export const MIN_PASSWORD = 12;

export const toBase64 = bytes => btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
export const fromBase64 = string => Uint8Array.from(atob(string), char => char.charCodeAt(0));
const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
export const random = size => crypto.getRandomValues(new Uint8Array(size));

export class SyncError extends Error {
  constructor(code, message) { super(message ?? code); this.code = code; }
}

// ---------- recovery key ----------

const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';  // No I, L, O, U.

/** 32 bytes and 3 of a checksum: 56 letters in groups of four. */
export async function writeKey(master) {
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', master)).slice(0, 3);
  let bits = 0, value = 0, out = '';
  for (const byte of [...master, ...sum]) {
    value = value << 8 | byte;
    for (bits += 8; bits >= 5; bits -= 5) out += LETTERS[value >> (bits - 5) & 31];
    value &= (1 << bits) - 1;
  }
  return out.match(/.{4}/g).join('-');
}

export async function readKey(written) {
  const letters = written.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (letters.length !== 56 || /U/.test(letters)) throw new SyncError('recovery');
  const bytes = [];
  let bits = 0, value = 0;
  for (const letter of letters) {
    value = value << 5 | LETTERS.indexOf(letter);
    bits += 5;
    if (bits >= 8) { bits -= 8; bytes.push(value >> bits & 255); value &= (1 << bits) - 1; }
  }
  const master = Uint8Array.from(bytes.slice(0, 32));
  if (await writeKey(master) !== letters.match(/.{4}/g).join('-')) throw new SyncError('recovery');
  return master;
}

// ---------- vault file ----------

async function passwordKey(password, salt, iterations) {
  const material = await crypto.subtle.importKey('raw', text.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name: 'PBKDF2', hash: 'SHA-256', salt, iterations}, material,
      {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
}

/** Returns the new master key and the contents of the vault file. */
export async function createVault(password, iterations = ITERATIONS) {
  if (password.length < MIN_PASSWORD) throw new SyncError('weak');
  const master = random(32), salt = random(16), id = hex(random(16));
  const key = await passwordKey(password, salt, iterations);
  const keys = await deriveKeys(master);
  return {master, vault: {
    format: FORMAT, id, iterations, salt: toBase64(salt),
    key: toBase64(await encrypt(key, `vault ${id}`, master)),
    probe: toBase64(await encrypt(keys.data, `probe ${id}`, new Uint8Array(1))),
  }};
}

function check(vault) {
  if (vault?.format > FORMAT) throw new SyncError('newer');
  // The number comes from the storage: a tiny one would help to guess the password.
  if (vault?.format !== FORMAT || typeof vault.id !== 'string' || !(vault.iterations >= 600_000 && vault.iterations <= 20_000_000)) throw new SyncError('damaged');
}

export async function openVault(vault, {password, recovery}) {
  check(vault);
  if (recovery) {
    const master = await readKey(recovery);
    await decrypt((await deriveKeys(master)).data, `probe ${vault.id}`, fromBase64(vault.probe)).catch(() => { throw new SyncError('recovery'); });
    return master;
  }
  const key = await passwordKey(password, fromBase64(vault.salt), vault.iterations);
  return decrypt(key, `vault ${vault.id}`, fromBase64(vault.key)).catch(() => { throw new SyncError('password'); });
}

// ---------- keys and files ----------

const derive = (material, purpose, algorithm, uses) => crypto.subtle.deriveKey(
    {name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: text.encode(`velum sync ${purpose}`)}, material, algorithm, false, uses);
const material = master => crypto.subtle.importKey('raw', master, 'HKDF', false, ['deriveKey', 'deriveBits']);

/** Keys that stay on this device. They can be used, but not read. */
export async function deriveKeys(master) {
  const from = await material(master);
  return {
    data: await derive(from, 'data', {name: 'AES-GCM', length: 256}, ['encrypt', 'decrypt']),
    names: await derive(from, 'names', {name: 'HMAC', hash: 'SHA-256', length: 256}, ['sign']),
  };
}

/** For the browser itself, see velaPrivate.setPasswordKey. */
export const passwordsKey = async master => new Uint8Array(await crypto.subtle.deriveBits(
    {name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: text.encode('velum sync passwords')}, await material(master), 256));

async function encrypt(key, name, bytes) {
  const iv = random(12);
  const body = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv, additionalData: text.encode(name)}, key, bytes));
  const out = new Uint8Array(13 + body.length);
  out[0] = FORMAT;
  out.set(iv, 1);
  out.set(body, 13);
  return out;
}

async function decrypt(key, name, bytes) {
  if (bytes[0] !== FORMAT) throw new SyncError(bytes[0] > FORMAT && bytes[0] < 10 ? 'newer' : 'damaged');
  return new Uint8Array(await crypto.subtle.decrypt(
      {name: 'AES-GCM', iv: bytes.slice(1, 13), additionalData: text.encode(name)}, key, bytes.slice(13)));
}

const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

/** `name` is a part of what is signed: a file cannot be passed off as another. */
export const seal = async (key, name, bytes) => encrypt(key, name, await pipe(bytes, new CompressionStream('gzip')));
export async function open(key, name, bytes) {
  let plain;
  try {
    plain = await decrypt(key, name, bytes);
  } catch (error) {
    throw error instanceof SyncError ? error : new SyncError('damaged');
  }
  return pipe(plain, new DecompressionStream('gzip'));
}
export const sealJson = (key, name, value) => seal(key, name, text.encode(JSON.stringify(value)));
export const openJson = async (key, name, bytes) => JSON.parse(new TextDecoder().decode(await open(key, name, bytes)));

/** File name of a picture: says nothing about which picture it is. */
export const hiddenName = async (key, id) => hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, text.encode(id)))).slice(0, 40);

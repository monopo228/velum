// The sync itself: takes what has changed here, what lies in the storage, puts
// both together and stores the result on both sides. Works in the service
// worker and in the settings alike. See docs/SYNC.md.
import * as bookmarks from './bookmarks.js';
import {createVault, deriveKeys, hiddenName, open, openJson, openVault, passwordsKey, seal, sealJson, SyncError, toBase64, writeKey} from './crypto.js';
import * as engine from './engine.js';
import {connect} from './providers.js';
import * as tablo from './tablo.js';

export const CATEGORIES = ['tablo', 'bookmarks', 'passwords'];
export const STATUS = 'sync.status';
const VAULT = 'velum.json';
const LOCK = 'velum-sync';

// ---------- what this device remembers ----------
// {config, 'state.<category>', files: {[name]: version}, sent: {[category]: text}, ids}
// Keys and the folder can only be kept in IndexedDB.

let opening;
const database = () => opening ??= new Promise((resolve, reject) => {
  const request = indexedDB.open('sync', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('all');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => { opening = undefined; reject(request.error); };
});
async function run(mode, action) {
  const transaction = (await database()).transaction('all', mode);
  const request = action(transaction.objectStore('all'));
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}
const get = key => run('readonly', store => store.get(key));
/** Everything in one transaction: a half of a state is worse than an old one. */
const put = values => run('readwrite', store => { for (const [key, value] of Object.entries(values)) store.put(value, key); });
const clear = () => run('readwrite', store => store.clear());

const report = status => chrome.storage.local.set({[STATUS]: status});
export const status = async () => (await chrome.storage.local.get(STATUS))[STATUS] ?? {state: 'off'};

// ---------- connecting ----------

const readVault = async storage => {
  const bytes = await storage.read(VAULT);
  if (!bytes) return null;
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new SyncError('damaged'); }
};

/** Whether other devices already use this storage. */
export const inspect = async settings => Boolean(await readVault(connect(settings)));

/**
 * settings: of the storage, see providers.js. With a new storage `password` is
 * made the password, otherwise it or `recovery` opens it. Returns the recovery
 * key of a new vault: it is shown once.
 */
export const join = (settings, {password, recovery, categories, device, iterations}) => navigator.locks.request(LOCK, async () => {
  const storage = connect(settings);
  let vault = await readVault(storage), master, created;
  if (vault) {
    master = await openVault(vault, {password, recovery});
  } else {
    if (recovery) throw new SyncError('empty');
    ({vault, master} = await createVault(password, iterations));
    created = await writeKey(master);
    await storage.write(VAULT, new TextEncoder().encode(JSON.stringify(vault)));
  }
  await clear();
  await put({config: {settings, vault: vault.id, keys: await deriveKeys(master), categories, device: {id: crypto.randomUUID(), name: device}}});
  await chrome.velaPrivate?.setPasswordKey?.(toBase64(await passwordsKey(master)));
  await report({state: 'waiting'});
  return created;
});

/** Forgets the storage and the keys. The data stay here and there. */
export const leave = () => navigator.locks.request(LOCK, async () => {
  await clear();
  await chrome.velaPrivate?.setPasswordKey?.('');
  await report({state: 'off'});
});

export async function settings() {
  const config = await get('config');
  return config && {type: config.settings.type, categories: config.categories, device: config.device, devices: await get('devices') ?? {}};
}

export const choose = categories => navigator.locks.request(LOCK, async () => {
  const config = await get('config');
  if (config) await put({config: {...config, categories}});
});

// ---------- one run ----------

/** Records of the bookmarks or of the passwords. */
const plain = {
  bookmarks: {
    tagOf: bookmarks.tagOf,
    async read(records, memory, seen) {
      memory.ids ??= await get('ids') ?? {};
      memory.found = bookmarks.read(await chrome.bookmarks.getTree(), memory.ids, records, seen);
      return memory.found.local;
    },
    apply: (records, changes, memory) => bookmarks.apply(records, changes, memory.found, memory.ids),
    kept: memory => ({ids: memory.ids}),
  },
  // Read and written by the browser: only sealed records come here.
  passwords: {
    tagOf: value => value.tag,
    timeOf: value => value.time || 1,
    async read() {
      const records = await chrome.velaPrivate.exportPasswords();
      return Object.fromEntries(records.map(({id, ...value}) => [id, value]));
    },
    apply: (records, changes) => chrome.velaPrivate.importPasswords(
        Object.entries(changes).map(([id, value]) => value ? {id, sealed: value.sealed} : {id})),
    kept: () => ({}),
  },
};

async function mergePlain(category, remote, config, options) {
  const adapter = plain[category], memory = {};
  const stored = await get(`state.${category}`) ?? {records: {}, seen: {}};
  const all = remote.reduce(engine.mergeRecords, stored.records);
  const local = await adapter.read(all, memory, stored.seen);
  let state = engine.noteLocal({records: all, seen: stored.seen}, local, {...adapter, device: config.device.id, allowMassDelete: options.allowMassDelete});
  state.records = engine.dropOld(state.records);
  const changes = engine.wanted(state.records, local, adapter.tagOf);
  if (Object.keys(changes).length) {
    await adapter.apply(state.records, changes, memory);
    state = engine.noteApplied(state, changes, await adapter.read(state.records, memory, {}), adapter.tagOf);
  }
  return {payload: state.records, kept: {[`state.${category}`]: state, ...adapter.kept(memory)}};
}

async function mergeTablo(remote, config) {
  if (!await get('state.tablo')) {
    await tablo.apply(tablo.join(await tablo.read(), remote.reduce(tablo.merge, {})));
  }
  if (remote.length) await tablo.apply(remote.reduce(tablo.merge, {}));
  return {payload: await tablo.read(), kept: {'state.tablo': true}};
}

async function copyPictures(storage, files, keys, items) {
  let missing = 0;
  for (const id of tablo.pictures(items)) {
    const name = `a-${await hiddenName(keys.names, id)}.bin`;
    const here = await tablo.readPicture(id);
    if (here && !files.has(name)) {
      await storage.write(name, await seal(keys.data, name, here));
    } else if (!here && files.has(name)) {
      await tablo.writePicture(id, await open(keys.data, name, await storage.read(name))).catch(() => { missing++; });
    } else if (!here) {
      missing++;
    }
  }
  return missing;
}

async function runOnce(options) {
  const config = await get('config');
  if (!config) return;
  const {keys, device} = config;
  const storage = connect(config.settings);
  const files = new Map((await storage.list()).map(({name, version}) => [name, version]));
  // An unplugged disk or another folder looks like an empty storage.
  const vault = files.has(VAULT) ? await readVault(storage) : null;
  if (!vault) throw new SyncError('empty');
  if (vault.id !== config.vault) throw new SyncError('other');

  const devices = {...await get('devices')};
  const sent = {...await get('sent')};
  const versions = {...await get('files')};
  const problems = [];
  for (const category of CATEGORIES.filter(each => config.categories.includes(each))) {
    try {
      const remote = [];
      const fresh = {};
      for (const [name, version] of files) {
        const [, id, kind] = name.match(/^d-([\w-]{36})-(\w+)\.bin$/) ?? [];
        if (kind !== category || id === device.id || versions[name] === version) continue;
        const bytes = await storage.read(name);
        if (!bytes) continue;
        let content;
        try {
          content = await openJson(keys.data, name, bytes);
        } catch (error) {
          // The others go on; its owner sends the file again, see below.
          problems.push({category, code: error.code ?? 'damaged', text: name});
          continue;
        }
        remote.push(content.records);
        devices[id] = {name: content.device, at: Math.max(content.at, devices[id]?.at ?? 0)};
        fresh[name] = version;
      }
      const {payload, kept} = category === 'tablo' ? await mergeTablo(remote, config) : await mergePlain(category, remote, config, options);
      Object.assign(versions, fresh);
      // First here, then there: if the storage fails, the next run sends it.
      await put({...kept, files: versions, devices});
      const own = `d-${device.id}-${category}.bin`;
      const text = JSON.stringify(payload);
      // Somebody else has touched our file: what lies there is not what was sent.
      const spoiled = versions[own] && versions[own] !== files.get(own);
      if (sent[category] !== text || spoiled) {
        await storage.write(own, await sealJson(keys.data, own, {device: device.name, at: Date.now(), records: payload}));
        sent[category] = text;
        delete versions[own];
        await put({sent, files: versions});
      } else if (!versions[own]) {
        // The version of what was written is known only from the next list.
        if (files.has(own)) versions[own] = files.get(own); else delete sent[category];
        await put({sent, files: versions});
      }
      if (category === 'tablo') await copyPictures(storage, files, keys, payload);
    } catch (error) {
      // Passwords that cannot be read must not stop the bookmarks.
      if (['network', 'login', 'access', 'missing', 'full'].includes(error.code)) throw error;
      console.error(`[vela] sync of ${category}`, error);
      problems.push({category, code: error.code ?? 'unknown', count: error.count, text: String(error.message ?? error)});
    }
  }
  return problems;
}

/** options.allowMassDelete: the user has confirmed that so much was deleted. */
export const sync = (options = {}) => navigator.locks.request(LOCK, async () => {
  const before = await status();
  if (!await get('config')) return before;
  await report({...before, state: 'running'});
  let after;
  try {
    const problems = await runOnce(options);
    after = problems.length ? {state: 'error', at: before.at, code: problems[0].code, problems} : {state: 'ok', at: Date.now()};
  } catch (error) {
    console.error('[vela] sync', error);
    after = {state: 'error', at: before.at, code: error.code ?? 'unknown', text: String(error.message ?? error)};
  }
  await report(after);
  return after;
});

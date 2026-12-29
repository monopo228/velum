// Google Drive, the hidden folder of the application (appDataFolder). Velum can
// see only its own files there and nothing else on the disk.
//
// The client is registered once for the whole browser, see docs/SYNC.md. Until
// then the settings do not offer this storage. Google itself says that the
// "secret" of a desktop client is not one: PKCE protects the sign-in.
import {SyncError, random, toBase64} from './crypto.js';

export const CLIENT = {id: '', secret: ''};

const SERVICE = {
  sign: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  api: 'https://www.googleapis.com',
};
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
// Nothing listens there: the address is read from the tab and the tab is closed.
const RETURN = 'http://127.0.0.1:47813/velum';

const urlSafe = bytes => toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function token(service, client, fields) {
  let response;
  try {
    response = await fetch(service.token, {method: 'POST', credentials: 'omit',
      body: new URLSearchParams({client_id: client.id, client_secret: client.secret, ...fields})});
  } catch {
    throw new SyncError('network');
  }
  if (response.status === 400 || response.status === 401) throw new SyncError('login');
  if (!response.ok) throw new SyncError('server', `token: ${response.status}`);
  return response.json();
}

/** Opens the page of Google in a tab. Returns the settings of the storage. */
export async function signIn({client = CLIENT, service = SERVICE} = {}) {
  const verifier = urlSafe(random(48)), state = urlSafe(random(16));
  const challenge = urlSafe(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const page = new URL(service.sign);
  page.search = new URLSearchParams({client_id: client.id, redirect_uri: RETURN, response_type: 'code', scope: SCOPE, state,
    code_challenge: challenge, code_challenge_method: 'S256', access_type: 'offline', prompt: 'consent'});
  const tab = await chrome.tabs.create({url: page.href});
  const answer = await new Promise((resolve, reject) => {
    const stop = () => { chrome.tabs.onUpdated.removeListener(updated); chrome.tabs.onRemoved.removeListener(removed); };
    const updated = (id, {url}) => {
      if (id !== tab.id || !url?.startsWith(`${RETURN}?`)) return;
      stop();
      resolve(new URL(url).searchParams);
      chrome.tabs.remove(id).catch(() => {});
    };
    const removed = id => { if (id === tab.id) { stop(); reject(new SyncError('cancelled')); } };
    chrome.tabs.onUpdated.addListener(updated);
    chrome.tabs.onRemoved.addListener(removed);
  });
  if (answer.get('state') !== state || !answer.get('code')) throw new SyncError('cancelled');
  const {refresh_token: refresh} = await token(service, client,
      {grant_type: 'authorization_code', code: answer.get('code'), code_verifier: verifier, redirect_uri: RETURN});
  if (!refresh) throw new SyncError('login');
  return {type: 'google', refresh, client, service};
}

export function google({refresh, client = CLIENT, service = SERVICE}) {
  let access, ids;
  async function ask(path, {method = 'GET', headers, body, allow = []} = {}) {
    for (let attempt = 0; ; attempt++) {
      access ??= (await token(service, client, {grant_type: 'refresh_token', refresh_token: refresh})).access_token;
      let response;
      try {
        response = await fetch(`${service.api}${path}`, {method, body, credentials: 'omit', cache: 'no-store', headers: {...headers, authorization: `Bearer ${access}`}});
      } catch {
        throw new SyncError('network');
      }
      if (response.ok || allow.includes(response.status)) return response;
      if (response.status === 401 && !attempt) { access = undefined; continue; }
      if (response.status === 401) throw new SyncError('login');
      throw new SyncError('server', `drive: ${response.status}`);
    }
  }
  async function list() {
    const found = new Map();
    let page = '';
    do {
      const query = new URLSearchParams({spaces: 'appDataFolder', pageSize: '1000', orderBy: 'createdTime', fields: 'nextPageToken,files(id,name,md5Checksum)', ...(page && {pageToken: page})});
      const answer = await (await ask(`/drive/v3/files?${query}`)).json();
      // Two files may have one name. The first one stays the real one.
      for (const file of answer.files) if (!found.has(file.name)) found.set(file.name, file);
      page = answer.nextPageToken;
    } while (page);
    ids = new Map([...found].map(([name, {id}]) => [name, id]));
    return [...found.values()].map(({name, md5Checksum}) => ({name, version: md5Checksum}));
  }
  const idOf = async name => { if (!ids) await list(); return ids.get(name); };
  return {
    list,
    async read(name) {
      const id = await idOf(name);
      if (!id) return null;
      const response = await ask(`/drive/v3/files/${id}?alt=media`, {allow: [404]});
      return response.status === 404 ? null : new Uint8Array(await response.arrayBuffer());
    },
    async write(name, bytes) {
      let id = await idOf(name);
      if (!id) {
        id = (await (await ask('/drive/v3/files?fields=id', {method: 'POST', headers: {'content-type': 'application/json'},
          body: JSON.stringify({name, parents: ['appDataFolder']})})).json()).id;
        ids.set(name, id);
      }
      await ask(`/upload/drive/v3/files/${id}?uploadType=media`, {method: 'PATCH', headers: {'content-type': 'application/octet-stream'}, body: bytes});
    },
    async remove(name) {
      const id = await idOf(name);
      if (id) await ask(`/drive/v3/files/${id}`, {method: 'DELETE', allow: [404]});
      ids.delete(name);
    },
  };
}

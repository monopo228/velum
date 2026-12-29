// A storage for the tests: WebDAV and the small part of Google Drive that Velum uses.
import {createHash, randomUUID} from 'node:crypto';
import {createServer} from 'node:http';

export async function storage() {
  const files = new Map(), drive = new Map();  // name -> bytes; id -> {name, bytes}
  const self = {files, drive, password: 'app', folder: false, down: false, writes: []};
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks), url = new URL(request.url, 'http://x');
    const end = (status, text = '', headers = {}) => response.writeHead(status, {'access-control-allow-origin': '*', ...headers}).end(text);
    const json = value => end(200, JSON.stringify(value), {'content-type': 'application/json'});
    if (self.down) return end(503);
    if (url.pathname === '/sign') return end(302, '', {location: `${url.searchParams.get('redirect_uri')}?code=c-${url.searchParams.get('code_challenge')}&state=${url.searchParams.get('state')}`});
    if (url.pathname === '/token') {
      const form = new URLSearchParams(body.toString());
      if (form.get('grant_type') === 'refresh_token') return form.get('refresh_token') === 'refresh' ? json({access_token: 'access'}) : end(400);
      const challenge = createHash('sha256').update(form.get('code_verifier')).digest('base64url');
      return form.get('code') === `c-${challenge}` ? json({access_token: 'access', refresh_token: 'refresh'}) : end(400);
    }
    if (url.pathname.includes('/drive/v3/files')) {
      if (request.headers.authorization !== 'Bearer access') return end(401);
      const id = url.pathname.split('/files/')[1];
      if (request.method === 'POST') { const made = randomUUID(); drive.set(made, {...JSON.parse(body), bytes: Buffer.alloc(0)}); return json({id: made}); }
      if (request.method === 'PATCH') { drive.get(id).bytes = body; return json({}); }
      if (request.method === 'DELETE') { drive.delete(id); return end(204); }
      if (id) return drive.has(id) ? end(200, drive.get(id).bytes) : end(404);
      return json({files: [...drive].map(([key, {name, bytes}]) => ({id: key, name, md5Checksum: createHash('md5').update(bytes).digest('hex')}))});
    }
    if (request.headers.authorization !== `Basic ${Buffer.from(`я:${self.password}`).toString('base64')}`) return end(401);
    const name = decodeURIComponent(url.pathname.split('/').pop());
    if (!url.pathname.startsWith('/dav/Velum%20Sync/')) return end(409);
    switch (request.method) {
      case 'MKCOL': self.folder = true; return end(201);
      case 'PROPFIND': return !self.folder ? end(404) : end(207, `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"><d:response><d:href>/dav/Velum%20Sync/</d:href></d:response>${
        [...files].map(([each, bytes]) => `<d:response><d:href>/dav/Velum%20Sync/${encodeURIComponent(each)}</d:href><d:propstat><d:prop><d:getetag>"${createHash('md5').update(bytes).digest('hex')}"</d:getetag></d:prop></d:propstat></d:response>`).join('')}</d:multistatus>`);
      case 'GET': return files.has(name) ? end(200, files.get(name)) : end(404);
      case 'PUT': files.set(name, body); self.writes.push(name); return end(201);
      case 'DELETE': files.delete(name); return end(204);
      default: return end(405);
    }
  }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  self.origin = `http://127.0.0.1:${server.address().port}`;
  self.close = () => server.close();
  return self;
}

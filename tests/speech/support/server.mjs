// Local pages for the end-to-end checks. Two hosts (127.0.0.1 and localhost)
// give two origins.
import http from 'node:http';

export async function serve(routes) {
  const server = http.createServer((request, response) => {
    const {pathname} = new URL(request.url, 'http://x');
    const route = routes[pathname];
    const result = typeof route === 'function' ? route(request, response) : route;
    if (result === undefined) {
      if (!response.headersSent && typeof route !== 'function') response.writeHead(404).end();
      return;
    }
    const {type = 'text/html; charset=utf-8', body = result} = result;
    response.writeHead(200, {'content-type': type}).end(body);
  });
  await new Promise(resolve => server.listen(0, resolve));
  const {port} = server.address();
  return {url: `http://127.0.0.1:${port}`, other: `http://localhost:${port}`,
    close: () => { server.closeAllConnections(); server.close(); }};
}

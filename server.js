import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createStore, UserError } from './store.js';

const port = Number(process.env.PORT ?? 3000);
// Private to this computer unless asked: --lan (or HOST) lets other devices open shared links.
const host = process.env.HOST || (process.argv.includes('--lan') ? '0.0.0.0' : '127.0.0.1');
const store = createStore(process.env.DATA_DIR || fileURLToPath(new URL('data', import.meta.url)));

// Only these files are served.
const files = {
  '/': ['index.html', 'text/html'],
  '/style.css': ['style.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'],
  '/split.js': ['split.js', 'text/javascript'],
};

async function readJson(req) {
  // Other websites cannot send this type without permission, so they cannot edit splits.
  if (!req.headers['content-type']?.startsWith('application/json')) throw new UserError('Send JSON.', 415);
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 500_000) throw new UserError('That is too much data.', 413);
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (body && typeof body === 'object') return body;
  } catch {
    // Reported below.
  }
  throw new UserError('That request could not be read.');
}

async function api(req, path) {
  if (path === '/api/splits' && req.method === 'POST') return store.create(await readJson(req));
  const [, id, action] = path.match(/^\/api\/splits\/([^/]+)(\/actions)?$/) ?? [];
  if (id && !action && req.method === 'GET') return store.get(id);
  if (id && action && req.method === 'POST') return store.act(id, await readJson(req));
  throw new UserError('Not found', 404);
}

const server = createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer'); // Split links are secret.

  if (path.startsWith('/api/')) {
    const send = (status, body) =>
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
        .end(JSON.stringify(body));
    try {
      send(200, await api(req, path));
    } catch (error) {
      if (!(error instanceof UserError)) console.error(error);
      send(error.status ?? 500, { error: error instanceof UserError ? error.message : 'Something went wrong. Try again.' });
    }
    return;
  }

  const file = files[/^\/s\/[^/]+$/.test(path) ? '/' : path];
  if (!file) {
    res.writeHead(404).end('Not found');
    return;
  }
  try {
    const body = await readFile(new URL(file[0], import.meta.url));
    res.writeHead(200, { 'Content-Type': `${file[1]}; charset=utf-8`, 'Cache-Control': 'no-cache' }).end(body);
  } catch {
    res.writeHead(500).end('Could not read file');
  }
});

server.listen(port, host, () => {
  const actual = server.address().port;
  console.log(`Split the bill: http://localhost:${actual}`);
  if (host === '0.0.0.0') {
    for (const { address, family, internal } of Object.values(networkInterfaces()).flat()) {
      if (family === 'IPv4' && !internal) console.log(`On your network: http://${address}:${actual}`);
    }
  }
});

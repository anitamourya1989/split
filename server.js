import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const port = Number(process.env.PORT) || 3000;

// Only these files are served.
const files = {
  '/': ['index.html', 'text/html'],
  '/index.html': ['index.html', 'text/html'],
  '/style.css': ['style.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'],
  '/split.js': ['split.js', 'text/javascript'],
};

createServer(async (req, res) => {
  const file = files[req.url.split('?')[0]];
  if (!file) {
    res.writeHead(404).end('Not found');
    return;
  }
  try {
    const body = await readFile(new URL(file[0], import.meta.url));
    res.writeHead(200, { 'Content-Type': `${file[1]}; charset=utf-8` }).end(body);
  } catch {
    res.writeHead(500).end('Could not read file');
  }
}).listen(port, '127.0.0.1', () => console.log(`Split the bill: http://localhost:${port}`));

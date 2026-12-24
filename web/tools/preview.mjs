// node tools/preview.mjs [port]   serves the finished build as a web host would: http://localhost:8791
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { site } from './bundle.mjs';
const T = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const port = Number(process.argv[2] ?? 8791);
createServer((q, r) => {
  const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)), name = p === '\\' || p === '/' ? 'index.html' : p, f = [site, process.env.AYAH_TEST_MEDIA].filter(Boolean).map(d => join(d, name)).find((x, i) => x.startsWith(i ? process.env.AYAH_TEST_MEDIA : site) && statSync(x, { throwIfNoEntry: false })?.isFile()), s = f && statSync(f);
  if (!s || !s.isFile()) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'Content-Type': T[extname(f)] ?? 'application/octet-stream', 'Content-Length': s.size });
  createReadStream(f).pipe(r);
}).listen(port, '127.0.0.1', () => console.log('http://localhost:' + port));

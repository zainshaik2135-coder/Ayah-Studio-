// node tools/dev.mjs [port]   the website on this computer, rebuilt on every change: http://localhost:8790
// --lan also lets a phone on the same Wi-Fi open it (export and some features need https there: test those on the published site).
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { context } from 'esbuild';
import { assets, dist, options, web } from './bundle.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.mp3': 'audio/mpeg', '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json' };
const port = Number(process.argv.find(a => /^\d+$/.test(a)) ?? 8790), roots = [dist, join(web, 'public'), assets, join(assets, '../footage/site'), /* stock clips: tools/footage.py */ ...(process.env.AYAH_TEST_MEDIA ? [process.env.AYAH_TEST_MEDIA] : [])];
const ctx = await context({ ...options, sourcemap: true });
await ctx.rebuild();
await ctx.watch();
createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '') || 'index.html';
  if (path.split(sep).includes('..')) { res.writeHead(403).end(); return; }
  for (const root of roots) {
    const file = join(root, path), s = statSync(file, { throwIfNoEntry: false });
    if (!s?.isFile()) continue;
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Content-Length': s.size, 'Cache-Control': 'no-cache' });
    if (req.method === 'HEAD') res.end(); else createReadStream(file).pipe(res);
    return;
  }
  res.writeHead(404).end('Not found');
}).listen(port, process.argv.includes('--lan') ? '0.0.0.0' : '127.0.0.1', () => console.log('Ayah Studio: http://localhost:' + port));

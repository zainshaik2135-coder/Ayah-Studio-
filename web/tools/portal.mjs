// The client portal. node tools/portal.mjs = the finished site -> %LOCALAPPDATA%/AyahStudio/portal-dist
// node tools/portal.mjs dev = http://localhost:8792, rebuilt on every change (sign-in and files: `npm run emulators` in firebase/)
import { cpSync, createReadStream, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { build, context } from 'esbuild';
import { assets, options, web } from './bundle.mjs';

const out = process.env.PORTAL_DIST ?? join(dirname(assets), 'portal-dist'), dev = process.argv.includes('dev');
mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) if (/^(portal\.|part-)/.test(f)) rmSync(join(out, f));
const o = { ...options, outdir: out, entryPoints: [{ in: join(web, 'portal/main.ts'), out: 'portal' }, { in: join(web, 'portal/portal.css'), out: 'portal' }] };
for (const f of ['fonts/inter-regular.woff2', 'fonts/inter-semibold.woff2', 'fonts/hafs.woff2', 'brand/mark.svg']) cpSync(join(assets, f), join(out, f));
const pages = () => { for (const f of ['index.html', 'terms.html']) cpSync(join(web, 'portal', f), join(out, f)); };
pages();
if (!dev) { await build({ ...o, minify: true }); console.log('Ready: ' + out); } else {
  const c = await context({ ...o, sourcemap: true }), port = 8792;
  await c.rebuild(); await c.watch();
  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.map': 'application/json' };
  createServer((q, r) => {
    const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)).replace(/^([/\\])+/, '') || 'index.html', f = join(out, p);
    if (/\.html$/.test(p)) pages();
    if (p.split(sep).includes('..') || !statSync(f, { throwIfNoEntry: false })?.isFile()) { r.writeHead(404).end('Not found'); return; }
    r.writeHead(200, { 'Content-Type': TYPES[extname(f)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' }); createReadStream(f).pipe(r);
  }).listen(port, '127.0.0.1', () => console.log('Portal: http://localhost:' + port));
}

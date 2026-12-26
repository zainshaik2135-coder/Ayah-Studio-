// node tools/build.mjs   the finished website, ready for any static host: %LOCALAPPDATA%/AyahStudio/web-dist
import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';
import { assets, dist, options, web } from './bundle.mjs';
const pages = ['qpc-v1', 'qpc-v2'].map(v => { const d = join(assets, 'fonts/pages', v); return existsSync(d) ? readdirSync(d).filter(f => f.endsWith('.woff2')).length : 0; });
if (pages.some(n => n !== 604)) { console.error(`Fonts are not all there (${pages}). Run: python web/tools/assets.py`); process.exit(1); }
for (const f of existsSync(dist) ? readdirSync(dist) : []) if (/^(app|finder\.|cutter\.|nano\.|part-)/.test(f)) rmSync(join(dist, f));
await build({ ...options, minify: true });
cpSync(assets, dist, { recursive: true, force: false, filter: s => !s.endsWith('.tmp') });
cpSync(join(web, 'public'), dist, { recursive: true });
console.log('Ready: ' + dist);

import { join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
export const web = fileURLToPath(new URL('..', import.meta.url));
const local = join(process.env.LOCALAPPDATA ?? homedir(), 'AyahStudio'); // big and rebuilt: kept out of OneDrive
export const assets = join(local, 'web-assets'), site = join(local, 'web-dist'), dist = process.env.AYAH_DIST ?? site;
export const options = {
  entryPoints: { app: join(web, 'src/main.ts'), 'app.css': join(web, 'src/style.css') }, bundle: true, format: 'esm', splitting: true, target: ['es2023', 'chrome111', 'safari17', 'firefox130'],
  external: ['fonts/*'], outdir: dist, chunkNames: 'part-[hash]', logLevel: 'info', legalComments: 'linked',
  define: { PUBLISHED: String(!!process.env.AYAH_PUBLISH) },
};
options.entryPoints = [{ in: join(web, 'src/main.ts'), out: 'app' }, { in: join(web, 'src/style.css'), out: 'app' }, { in: join(web, 'src/finder/worker.ts'), out: 'finder' }, { in: join(web, 'src/finder/cutter.ts'), out: 'cutter' }];

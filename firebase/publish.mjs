// node firebase/publish.mjs            builds both sites as they would be published and checks them; nothing is sent
// node firebase/publish.mjs --live     the same, then publishes sites and rules to the Firebase project in web/src/cloud/config.ts
//                                     --account <email> = the Google account that owns the project (firebase login:add first)
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('.', import.meta.url)), web = join(here, '../web'), local = join(process.env.LOCALAPPDATA ?? homedir(), 'AyahStudio'), out = join(local, 'publish'), live = process.argv.includes('--live');
const stop = t => { console.error('STOPPED: ' + t); process.exit(1); };
const run = (cmd, args, o = {}) => { if (spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' && cmd !== process.execPath, ...o }).status) stop(cmd + ' failed'); };
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const env = { ...process.env, AYAH_DIST: join(out, 'studio'), PORTAL_DIST: join(out, 'portal') };
mkdirSync(env.AYAH_DIST);
run(process.execPath, [join(web, 'tools/build.mjs')], { env }); run(process.execPath, [join(web, 'tools/portal.mjs')], { env });
for (const f of ['words.bin', 'tokens.txt']) rmSync(join(out, 'studio/finder', f), { force: true });

// Nothing that may not be public, whatever was built.
const all = d => readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? all(join(d, e.name)) : [join(d, e.name)]));
for (const f of all(out)) if (/\.map$/.test(f)) rmSync(f);
const list = all(out), rel = f => relative(out, f).replaceAll('\\', '/'), marks = ['AYV4', 'PRIVATE KEY', 'firebase-adminsdk'];
for (const f of list) {
  if (/(words\.bin|tokens\.txt|asr2|v3_ref|ayahstudio[-_]v3|service-account|(key|storage)\.json|\.env|\/indopak\.)/i.test(rel(f))) stop('must not be published: ' + rel(f));
  const b = readFileSync(f); if (marks.some(m => (m === 'AYV4' ? b.subarray(0, 4).toString('latin1') === m : /\.(js|html|css|json|txt)$/.test(f) && b.includes(m)))) stop('something secret or not ours in ' + rel(f));
}
if (!list.some(f => rel(f) === 'studio/nano.js')) stop('AI captions have no worker in the build');
// nano.js names a tokens.txt too: one made-up line in memory (nanoWorker.ts), because the phone's Quran.kt asks for it.
if (list.filter(f => /\.js$/.test(f)).some(f => (rel(f) === 'studio/nano.js' ? /words\.bin/ : /words\.bin|tokens\.txt/).test(readFileSync(f, 'utf8')))) stop('something still asks for the word sounds of ASR-2.0');
console.log(`Checked ${list.length} files, ${Math.round(list.reduce((n, f) => n + statSync(f).size, 0) / 1e6)} MB. Nothing from ASR-2.0, no key.`);

const id = readFileSync(join(web, 'src/cloud/config.ts'), 'utf8').match(/projectId: '([^']*)'/)[1];
const long = { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }, safe = [{ key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'X-Frame-Options', value: 'DENY' }, { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' }];
const site = (target, dir) => ({ target, public: dir, ignore: ['**/.*'], headers: [{ source: '**', headers: safe }, { source: '**/part-*.js', headers: [long] }, { source: 'fonts/**', headers: [long] }] });
const rules = JSON.parse(readFileSync(join(here, 'firebase.json'), 'utf8')); delete rules.emulators;
writeFileSync(join(out, 'firebase.json'), JSON.stringify({ ...rules, hosting: [site('studio', 'studio'), site('portal', 'portal')] }, null, 1));
for (const f of ['firestore.rules', 'firestore.indexes.json']) copyFileSync(join(here, f), join(out, f));
if (!live) { console.log('Nothing was published. Ready in ' + out); process.exit(0); }
if (!id) stop('web/src/cloud/config.ts has no project yet');
writeFileSync(join(out, '.firebaserc'), JSON.stringify({ projects: { default: id }, targets: { [id]: { hosting: { studio: [id], portal: [id + '-portal'] } } } }));
const who = process.argv.indexOf('--account');
run('firebase', ['deploy', '--project', id, ...(who > 0 ? ['--account', process.argv[who + 1]] : [])], { cwd: out });

#!/usr/bin/env node
// Builds the bundled offline Quran dataset from the staged QPC Hafs word-by-word export.
//
// Source : AssetSources/qpc-hafs-word-by-word.json.zip
// Names  : Tools/surah-table.tsv  (114 surahs - public reference data, not Quranic text)
// Output : Assets/AyahStudio/Quran/Resources/quran-uthmani.json
//
// The export ends every ayah with a numeric marker word (e.g. "1"). The app draws its own
// ayah marker, so those trailing marker words are removed. Nothing else is altered.
//
// Validation is strict: any mismatch aborts and writes nothing.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const srcZip = path.join(root, 'AssetSources', 'qpc-hafs-word-by-word.json.zip');
const tablePath = path.join(__dirname, 'surah-table.tsv');
const outPath = path.join(root, 'Assets', 'AyahStudio', 'Quran', 'Resources', 'quran-uthmani.json');

function fail(msg) { console.error('FAILED: ' + msg); process.exit(1); }

// --- surah table -------------------------------------------------------------
const rows = fs.readFileSync(tablePath, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean).slice(1);
const names = new Map();
for (const line of rows) {
  const c = line.split('\t');
  if (c.length < 5) fail('bad surah table row: ' + line);
  const n = parseInt(c[0], 10);
  if (names.has(n)) fail('duplicate surah ' + n);
  names.set(n, { arabic: c[1], transliteration: c[2], english: c[3], ayahCount: parseInt(c[4], 10) });
}
if (names.size !== 114) fail(`surah table has ${names.size} entries, expected 114`);

// Expected total derived from the table itself - the table is the authority.
let expectedTotal = 0;
for (const v of names.values()) expectedTotal += v.ayahCount;

// --- unzip -------------------------------------------------------------------
const tmpDir = path.join(require('os').tmpdir(), 'ayah-quran-' + Date.now());
fs.mkdirSync(tmpDir, { recursive: true });
execFileSync('powershell', ['-NoProfile', '-Command',
  `Expand-Archive -LiteralPath '${srcZip}' -DestinationPath '${tmpDir}' -Force`], { stdio: 'inherit' });
const jsonFile = fs.readdirSync(tmpDir).find(f => f.endsWith('.json'));
if (!jsonFile) fail('no json in archive');
const words = JSON.parse(fs.readFileSync(path.join(tmpDir, jsonFile), 'utf8'));

// --- group by ayah -----------------------------------------------------------
const byAyah = new Map();
for (const key of Object.keys(words)) {
  const v = words[key];
  const k = `${v.surah}:${v.ayah}`;
  let list = byAyah.get(k);
  if (!list) { list = []; byAyah.set(k, list); }
  list.push({ word: parseInt(v.word, 10), text: String(v.text) });
}
console.log(`  ${Object.keys(words).length} word records, ${byAyah.size} ayahs`);

const ARABIC_DIGITS = new Set(['\u0660', '\u0661', '\u0662', '\u0663', '\u0664', '\u0665', '\u0666', '\u0667', '\u0668', '\u0669']);
const isMarker = t => t.length > 0 && [...t].every(ch => ARABIC_DIGITS.has(ch));

// --- build -------------------------------------------------------------------
const surahs = [];
let total = 0;
for (let sn = 1; sn <= 114; sn++) {
  const meta = names.get(sn);
  if (!meta) fail('missing surah name for ' + sn);
  const ayahs = [];
  for (let an = 1; an <= meta.ayahCount; an++) {
    const k = `${sn}:${an}`;
    const list = byAyah.get(k);
    if (!list) fail('missing ayah ' + k);
    list.sort((a, b) => a.word - b.word);
    for (let i = 0; i < list.length; i++) {
      if (list[i].word !== i + 1) fail(`ayah ${k} has non-contiguous word numbering at ${i}`);
    }
    let kept = list;
    if (list.length > 1 && isMarker(list[list.length - 1].text)) kept = list.slice(0, -1);
    const text = kept.map(w => w.text).join(' ');
    if (!text.trim()) fail('ayah ' + k + ' is empty after marker removal');
    ayahs.push({ ayah: an, text, wordCount: kept.length });
  }
  total += ayahs.length;
  surahs.push({
    number: sn,
    nameArabic: meta.arabic,
    transliteration: meta.transliteration,
    nameEnglish: meta.english,
    ayahCount: ayahs.length,
    ayahs,
  });
}

// --- gates -------------------------------------------------------------------
if (surahs.length !== 114) fail(`produced ${surahs.length} surahs`);
if (total !== expectedTotal) fail(`produced ${total} ayahs, table implies ${expectedTotal}`);
if (total !== 6236) fail(`produced ${total} ayahs, expected the canonical 6236`);

const payload = {
  edition: 'QPC Hafs (word-by-word export, grouped by ayah)',
  source: 'AssetSources/qpc-hafs-word-by-word.json.zip',
  generatedBy: 'Tools/build-quran-dataset.js',
  generatedUtc: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
  surahCount: surahs.length,
  ayahCount: total,
  surahs,
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(payload), 'utf8');
fs.rmSync(tmpDir, { recursive: true, force: true });

const buf = fs.readFileSync(outPath);
const sha = require('crypto').createHash('sha256').update(buf).digest('hex');
console.log('');
console.log('Saved : ' + outPath);
console.log('Size  : ' + (buf.length / 1024).toFixed(1) + ' KB');
console.log('SHA256: ' + sha);
console.log(`Total : ${surahs.length} surahs / ${total} ayahs`);

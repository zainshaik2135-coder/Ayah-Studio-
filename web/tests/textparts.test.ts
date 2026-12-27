// Ayah numbers, brackets and Bismillah: their settings (rules/style.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newProject } from '../src/model/document.ts';
import { BRACKETS, FIELDS, GROUPS, fieldOf, fieldsIn, matters, resolveStyle, trNumber, ayahNumber, writeStyle } from '../src/rules/style.ts';

const shown = (d: ReturnType<typeof newProject>, group: string, t: 'arabic' | 'translation') => fieldsIn(group, t).filter(f => matters(f, resolveStyle(d, null, t))).map(f => f.key);
test('every setting is in a group, once; every pair has a name', () => {
  assert.ok(FIELDS.every(f => (GROUPS as readonly string[]).includes(f.group)));
  assert.equal(new Set(FIELDS.map(f => f.key)).size, FIELDS.length);
  assert.equal(new Set(BRACKETS).size, 12);
});
test('only settings that mean something are shown', () => {
  const d = newProject('x'), set = (k: string, v: string, t: 'arabic' | 'translation' = 'arabic') => writeStyle(d, null, t, k, v);
  let s = shown(d, 'Ayah number', 'arabic');
  assert.ok(s.includes('numSize') && s.includes('numRaise') && !s.includes('numBracket') && !s.includes('digits') && !s.includes('numX'));
  set('ayahSign', 'Brackets'); s = shown(d, 'Ayah number', 'arabic'); assert.ok(s.includes('numBracket') && s.includes('digits') && s.includes('numBracketGap'));
  set('numPlace', 'Free'); s = shown(d, 'Ayah number', 'arabic'); assert.ok(s.includes('numX') && s.includes('numY') && !s.includes('numRaise'));
  set('ayahSign', 'Hidden'); s = shown(d, 'Ayah number', 'arabic'); assert.ok(!s.some(k => k.startsWith('num') && !k.startsWith('number')), s.join());
  assert.ok(!shown(d, 'Ayah number', 'translation').includes('numSize')); set('trNumber', 'Brackets', 'translation'); assert.ok(shown(d, 'Ayah number', 'translation').includes('numBracket'));
  assert.deepEqual(shown(d, 'Ayah brackets', 'arabic'), ['ayBrackets']); set('ayBrackets', '1'); assert.ok(shown(d, 'Ayah brackets', 'arabic').length > 7); assert.ok(!shown(d, 'Ayah brackets', 'arabic').includes('ayColor'));
  assert.equal(shown(d, 'Ayah brackets', 'translation').length, 0);
  assert.deepEqual(shown(d, 'Bismillah', 'arabic'), ['basmalaStyle', 'basmalaSize', 'basmalaFree', 'basmalaColorOn']);
});
test('numbers as text; older projects keep their choices', () => {
  assert.deepEqual([trNumber('(5)', 'Western', 2, 255), trNumber('5.', 'Western', 2, 5), trNumber('s:5', 'Western', 2, 5), trNumber('Off', 'Western', 2, 5), trNumber('Brackets', 'Arabic', 2, 5)], ['(255)', '5.', '2:5', '', '٥']);
  assert.deepEqual([ayahNumber("Script's sign", 'Arabic', 5), ayahNumber('Brackets', 'Arabic', 15), ayahNumber('Hidden', 'Arabic', 5)], [null, '١٥', '']);
  for (const k of ['ayahSign', 'trNumber', 'digits', 'basmalaStyle', 'basmalaSize', 'numberColorOn', 'numberColor']) assert.ok(fieldOf(k), k);
});

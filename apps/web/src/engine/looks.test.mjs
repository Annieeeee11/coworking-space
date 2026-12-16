import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLook, decodeLook, encodeLook, RANGES, TYPES, SKIN, FUR, HAIR, STYLES, TOP, BOTTOM, DEFAULT_LOOK } from './looks.js';

test('palettes match the ranges', () => {
  assert.deepEqual([TYPES, SKIN, HAIR, STYLES, TOP, BOTTOM].map((a) => a.length), RANGES);
  assert.equal(FUR.length, SKIN.length);
});

test('the server checks the same ranges', () => {
  const go = readFileSync(new URL('../../../server/looks.go', import.meta.url), 'utf8');
  const m = /customLookRanges = \[6\]int\{([^}]*)\}/.exec(go);
  assert.ok(m, 'customLookRanges not found in looks.go');
  assert.deepEqual(m[1].split(',').map((x) => Number(x.trim())), RANGES);
});

test('codes round-trip and bad codes are refused', () => {
  assert.deepEqual(parseLook('c1-3-5-7-3-9-5'), [3, 5, 7, 3, 9, 5]);
  assert.equal(encodeLook([1, 2, 3, 0, 4, 5]), 'c1-1-2-3-0-4-5');
  for (const bad of ['', 'hoodie', 'c1-4-0-0-0-0-0', 'c1-0-0-0-0-0', 'c1-0-0-0-0-0-0-0', 'c2-0-0-0-0-0-0', 'c1-0-0-0-0-10-0', ' c1-0-0-0-0-0-0', 'c1-0-0-0-0-0-0<x>']) {
    assert.equal(parseLook(bad), null, bad);
  }
  assert.ok(parseLook(DEFAULT_LOOK));
});

test('decoded looks have everything the sprite drawing needs', () => {
  const l = decodeLook('c1-1-2-3-2-0-1');
  assert.equal(l.type, 'hoodie');
  assert.match(l.hood, /^#[0-9a-f]{6}$/);
  for (const k of ['key', 'skin', 'fur', 'light', 'hair', 'shirt', 'pants', 'shoes']) assert.ok(l[k], k);
  assert.equal(decodeLook('nope'), null);
});

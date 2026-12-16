import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KINDS, boundsOf, footOf, hitObject } from './objects.js';

test('the server accepts exactly these kinds', () => {
  const go = readFileSync(new URL('../../../server/mapedit.go', import.meta.url), 'utf8');
  const block = /var mapKinds = map\[string\]bool\{([\s\S]*?)\n\}/.exec(go)[1];
  const server = [...block.matchAll(/"(\w+)": true/g)].map((m) => m[1]).sort();
  assert.deepEqual(Object.keys(KINDS).sort(), server);
});

test('every kind can be drawn', () => {
  for (const [name, k] of Object.entries(KINDS)) {
    const calls = [];
    k.draw((x, y, w, h, c) => calls.push([x, y, w, h, c]));
    assert.ok(calls.length > 0, name);
    for (const [x, y, w, h] of calls) assert.ok(x >= 0 && y >= 0 && x + w <= k.w + 0.5 && y + h <= k.h, `${name} draws outside its box`);
    assert.ok(k.foot <= k.h, name);
  }
});

test('bounds, footprints and picking', () => {
  assert.deepEqual(boundsOf({ kind: 'crate', x: 100, y: 50 }), { x: 94, y: 38, w: 12, h: 12 });
  assert.deepEqual(footOf({ kind: 'crate', x: 100, y: 50 }), { x: 94, y: 44, w: 12, h: 6 });
  assert.equal(footOf({ kind: 'rug', x: 0, y: 0 }), null);
  assert.equal(boundsOf({ kind: 'nope', x: 0, y: 0 }), null);
  const rug = { id: 'r', kind: 'rug', x: 100, y: 60 }, plant = { id: 'p', kind: 'plant', x: 100, y: 55 };
  assert.equal(hitObject([plant, rug], 100, 50).id, 'p', 'something standing on a rug wins over the rug');
  assert.equal(hitObject([rug], 85, 58).id, 'r');
  assert.equal(hitObject([rug, plant], 300, 300), null);
});

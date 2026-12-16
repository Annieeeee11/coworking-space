import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hearing, falloff, focusBlocks, NEAR, SLACK } from './hearing.js';

const townhall = { id: 'townhall', x: 12, y: 306, w: 270, h: 138, stage: { x: 24, y: 312, w: 246, h: 40 } };
const lounge = { id: 'lounge', x: 198, y: 168, w: 138, h: 96 };
const me = (o = {}) => ({ x: 100, y: 100, room: '', status: 'active', ...o });
const p = (id, x, y, o = {}) => ({ id, x, y, room: '', status: 'active', ...o });

test('volume falls off smoothly with distance', () => {
  assert.equal(falloff(0), 1);
  assert.equal(falloff(24), 1);
  assert.equal(falloff(NEAR + SLACK), 0);
  let last = 1;
  for (let d = 24; d <= NEAR + SLACK; d += 4) { assert.ok(falloff(d) <= last); last = falloff(d); }
  assert.ok(falloff(NEAR) > 0.2 && falloff(NEAR) < 0.5, 'still clearly audible where calls start');
});

test('open office: close people are heard, far ones are not', () => {
  const h = hearing(me(), [p('near', 110, 100), p('mid', 150, 100), p('far', 200, 100)], null);
  assert.deepEqual(h.ids, ['mid', 'near']);
  assert.equal(h.gains.near, 1);
  assert.ok(h.gains.mid > 0 && h.gains.mid < 1);
});

test('a call already going lasts a little further', () => {
  const ana = p('ana', 100 + NEAR + 10, 100);
  assert.deepEqual(hearing(me(), [ana], null).ids, []);
  assert.deepEqual(hearing(me(), [ana], null, new Set(['ana'])).ids, ['ana']);
});

test('focus blocks open-office calls both ways, and says who', () => {
  assert.deepEqual(hearing(me({ status: 'focus' }), [p('ben', 110, 100)], null), { ids: [], gains: {}, blocked: ['ben'], spotlight: [], audience: [], onStage: false });
  const h = hearing(me(), [p('ben', 110, 100, { status: 'focus' }), p('cara', 112, 100)], null);
  assert.deepEqual(h.ids, ['cara']);
  assert.deepEqual(h.blocked, ['ben']);
  // focus never shows up for people out of range
  assert.deepEqual(hearing(me({ status: 'focus' }), [p('far', 400, 100)], null).blocked, []);
});

test('focus does not block inside a room', () => {
  const inRoom = { room: 'lounge' };
  assert.equal(focusBlocks(me({ ...inRoom, status: 'focus' }), p('ben', 0, 0, inRoom)), false);
  const h = hearing(me({ ...inRoom, status: 'focus', x: 210, y: 180 }), [p('ben', 320, 250, inRoom)], lounge);
  assert.deepEqual(h.ids, ['ben']);
  assert.equal(h.gains.ben, 1, 'meeting rooms are full volume wall to wall');
});

test('rooms are private', () => {
  const h = hearing(me({ room: 'lounge' }), [p('outside', 101, 100), p('other', 101, 100, { room: 'game' })], lounge);
  assert.deepEqual(h.ids, []);
  assert.deepEqual(hearing(me(), [p('inside', 101, 100, { room: 'lounge' })], null).ids, []);
});

test('town hall: the stage reaches the whole room, the audience fades', () => {
  const th = { room: 'townhall' };
  const listener = me({ ...th, x: 150, y: 430 }); // back row
  const h = hearing(listener, [p('speaker', 140, 330, th), p('whisper', 160, 430, th), p('farSeat', 40, 380, th)], townhall);
  assert.deepEqual(h.ids, ['farSeat', 'speaker', 'whisper']);
  assert.equal(h.gains.speaker, 1);
  assert.equal(h.gains.whisper, 1);
  assert.equal(h.gains.farSeat, 0);
  assert.deepEqual(h.spotlight, ['speaker']);
  assert.equal(h.onStage, false);
  assert.equal(hearing(me({ ...th, x: 140, y: 330 }), [], townhall).onStage, true);
});

test('a spotlighted person is heard everywhere; they hear the office at volume 0', () => {
  const star = { id: 'star', x: 900, y: 900, room: 'town', status: 'active', spot: true };
  const far = { id: 'far', x: 600, y: 600, room: '', status: 'focus' };
  // me in another room, in Focus: I still hear the spotlight, at full volume
  const h = hearing({ x: 40, y: 150, room: 'huddle', status: 'focus' }, [star, far], null);
  assert.deepEqual(h.ids, ['star']);
  assert.equal(h.gains.star, 1);
  assert.deepEqual(h.spotlight, ['star']);
  assert.deepEqual(h.audience, []);
  // the spotlighted person connects to everyone, but at volume 0 unless nearby anyway
  const near = { id: 'near', x: 905, y: 900, room: 'town', status: 'active' };
  const s = hearing({ x: 900, y: 900, room: 'town', status: 'active', spot: true }, [near, far], null);
  assert.deepEqual(s.ids, ['far', 'near']);
  assert.equal(s.gains.far, 0);
  assert.equal(s.gains.near, 1);
  assert.deepEqual(s.audience, ['far']);
  assert.deepEqual(s.blocked, []);
});

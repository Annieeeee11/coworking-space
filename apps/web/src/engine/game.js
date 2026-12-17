// The pixel office: a 480x270 canvas world, drawn in code and upscaled with
// nearest-neighbour. This module owns the world (agents, people, rooms,
// movement, sound, the websocket); React owns every panel around it and hears
// about changes through the `ui` callbacks.
/* eslint-disable */
import { hearing as hearingRules, focusBlocks } from './hearing.js';
import { decodeLook } from './looks.js';
import { KINDS, boundsOf, footOf, hitObject } from './objects.js';

export function createGame(cv, { backend = '', ui }) {
const cleanups = [];
const listen = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); cleanups.push(() => t.removeEventListener(ev, fn, o)); };

const W = 960, H = 620, BW = 900, BH = 540; // world, and the building inside it
const ctx = cv.getContext('2d');
// camera: the canvas is a window onto the world, sized to its box in world pixels
const ZOOMS = [1, 1.5, 2, 2.5, 3, 4];
let zoomIdx = -1, camX = 0, camY = 0, camReady = false, viewW = 480, viewH = 270;
function fitCanvas() {
  const r = cv.getBoundingClientRect();
  if (!r.width || !r.height) return;
  if (zoomIdx < 0) { zoomIdx = ZOOMS.length - 1; while (zoomIdx > 0 && r.width / ZOOMS[zoomIdx] < 480) zoomIdx--; ui.setZoom && ui.setZoom(ZOOMS[zoomIdx]); }
  const z = ZOOMS[zoomIdx];
  viewW = Math.min(W, Math.ceil(r.width / z)); viewH = Math.min(H, Math.ceil(r.height / z));
  if (cv.width !== viewW || cv.height !== viewH) { cv.width = viewW; cv.height = viewH; }
}
function setZoom(d) { if (zoomIdx < 0) return; zoomIdx = Math.max(0, Math.min(ZOOMS.length - 1, zoomIdx + d)); fitCanvas(); ui.setZoom && ui.setZoom(ZOOMS[zoomIdx]); }
let follow = true, panTarget = null;
function updateCamera(dt) {
  fitCanvas();
  let tx, ty;
  if (panTarget) { tx = panTarget.x; ty = panTarget.y; }
  else if (me && follow) { tx = me.x; ty = me.y - 8; }
  else { tx = 240; ty = 150; }
  const gx = Math.max(0, Math.min(W - viewW, tx - viewW / 2)), gy = Math.max(0, Math.min(H - viewH, ty - viewH / 2));
  if (!camReady) { camX = gx; camY = gy; camReady = true; }
  else { const k = 1 - Math.exp(-dt * 6); camX += (gx - camX) * k; camY += (gy - camY) * k; }
}
const toWorld = (e) => { const r = cv.getBoundingClientRect(); return { x: Math.round(camX) + (e.clientX - r.left) * cv.width / r.width, y: Math.round(camY) + (e.clientY - r.top) * cv.height / r.height }; };

// Trackpad and wheel: pinch (or ctrl + wheel) zooms around the pointer, two-finger
// scroll (or the wheel) looks around the map. Your character stays put; walking,
// clicking the floor or Find me brings the camera back to you.
function lookAt(cx, cy) { // move the camera's centre there, at once
  const x = Math.max(viewW / 2, Math.min(W - viewW / 2, cx)), y = Math.max(viewH / 2, Math.min(H - viewH / 2, cy));
  panTarget = { x, y }; camX = x - viewW / 2; camY = y - viewH / 2; camReady = true;
}
function zoomAt(d, e) { // zoom one step, keeping the spot under the pointer still
  const r = cv.getBoundingClientRect(), at = toWorld(e), old = zoomIdx;
  const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
  setZoom(d);
  if (zoomIdx !== old) lookAt(at.x + (0.5 - fx) * viewW, at.y + (0.5 - fy) * viewH);
}
let pinch = 0, gesture = 1;
listen(cv, 'wheel', (e) => {
  e.preventDefault(); // no page zoom or scroll over the map
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? viewH : 1; // lines or pages, from some mice
  if (e.ctrlKey) { // macOS sends a trackpad pinch as ctrl + wheel
    if (Math.sign(e.deltaY) !== Math.sign(pinch)) pinch = 0;
    pinch += e.deltaY * unit;
    if (Math.abs(pinch) >= 24) { zoomAt(pinch < 0 ? 1 : -1, e); pinch = 0; }
    return;
  }
  const r = cv.getBoundingClientRect(), s = cv.width / r.width;
  let dx = e.deltaX * unit * s, dy = e.deltaY * unit * s;
  if (e.shiftKey && !dx) { dx = dy; dy = 0; } // shift + wheel scrolls sideways
  lookAt(camX + viewW / 2 + dx, camY + viewH / 2 + dy);
}, { passive: false });
// Safari sends a pinch as gesture events instead
listen(cv, 'gesturestart', (e) => { e.preventDefault(); gesture = 1; });
listen(cv, 'gesturechange', (e) => {
  e.preventDefault();
  if (e.scale / gesture > 1.2) { zoomAt(1, e); gesture = e.scale; }
  else if (e.scale / gesture < 0.83) { zoomAt(-1, e); gesture = e.scale; }
});
const INK = '#2a2233';
const SLEEP_MS = 15 * 60 * 1000;
const DOOR = { x: 266, y: 36 };
const PLAYER_SPEED = 62;

// ---------- small utils ----------
function hash(s) { let h = 2166136261 >>> 0; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h; }
function rng(seed) { let x = seed || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }
const rand = Math.random;
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function mk(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function clipText(s, n = 22) { const line = (s.split('\n').find((l) => l.trim()) || '').trim().replace(/\s+/g, ' '); const r = [...line]; return r.length <= n ? line : r.slice(0, n - 1).join('').trimEnd() + '…'; }
function rrect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r); g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h); g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r); g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath(); }
function shade(hex, f) { const n = parseInt(hex.slice(1), 16); const c = (v) => Math.max(0, Math.min(255, Math.round(v * f))); return '#' + ((c(n >> 16) << 16) | (c((n >> 8) & 255) << 8) | c(n & 255)).toString(16).padStart(6, '0'); }

const params = new URLSearchParams(location.search);
const fixedHour = params.has('hour') ? Math.max(0, Math.min(23.99, parseFloat(params.get('hour')) || 0)) : null;
function hourNow() { if (fixedHour !== null) return fixedHour; const d = new Date(); return d.getHours() + d.getMinutes() / 60; }

// ---------- sound (synthesized, starts on first click) ----------
let ac = null, muted = localStorage.getItem('cw.mute') === '1', lastClack = 0, lastStep = 0;
function audio() { if (!ac) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return null; ac = new A(); } if (ac.state === 'suspended') ac.resume(); return ac; }
listen(window, 'pointerdown', () => audio(), true);
listen(window, 'keydown', () => { if (ac) audio(); }, true);
function tone(freq, dur, { type = 'square', vol = 0.04, when = 0, slide = 0 } = {}) {
  if (muted || !ac) return;
  const t = ac.currentTime + when, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.03, hp = 3000) {
  if (muted || !ac) return;
  const n = Math.floor(ac.sampleRate * dur), b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  f.type = 'highpass'; f.frequency.value = hp; g.gain.value = vol; s.buffer = b;
  s.connect(f).connect(g).connect(ac.destination); s.start();
}
const sfx = {
  ding() { tone(988, 0.12, { type: 'triangle', vol: 0.07 }); tone(1319, 0.22, { type: 'triangle', vol: 0.06, when: 0.1 }); },
  blip() { tone(660, 0.06, { vol: 0.03 }); tone(880, 0.06, { vol: 0.03, when: 0.05 }); },
  clack() { const t = performance.now(); if (t - lastClack < 140) return; lastClack = t; noise(0.025, 0.025, 2500 + Math.random() * 2000); },
  step() { const t = performance.now(); if (t - lastStep < 260) return; lastStep = t; noise(0.02, 0.012, 600); },
  chime() { [523, 659, 784].forEach((f, i) => tone(f, 0.15, { type: 'triangle', vol: 0.04, when: i * 0.08 })); },
  bye() { tone(523, 0.12, { type: 'triangle', vol: 0.04 }); tone(392, 0.2, { type: 'triangle', vol: 0.04, when: 0.1 }); },
  talk() { for (let i = 0; i < 4; i++) tone(500 + Math.random() * 300, 0.04, { type: 'square', vol: 0.02, when: i * 0.06 }); },
  beep() { for (let i = 0; i < 3; i++) tone(1200 + i * 200, 0.03, { type: 'sine', vol: 0.03, when: i * 0.05 }); },
  pop() { tone(700, 0.08, { type: 'triangle', vol: 0.04, slide: 400 }); },
};
function setMuted(m) { muted = m; localStorage.setItem('cw.mute', m ? '1' : '0'); ui.setMuted(m); }

// ---------- office layout ----------
const CELL = 6, GW = Math.ceil(W / CELL), GH = Math.ceil(H / CELL);
const blocked = new Uint8Array(GW * GH);
function block(x, y, w, h) {
  for (let cy = Math.floor(y / CELL); cy <= Math.floor((y + h - 1) / CELL); cy++)
    for (let cx = Math.floor(x / CELL); cx <= Math.floor((x + w - 1) / CELL); cx++)
      if (cx >= 0 && cy >= 0 && cx < GW && cy < GH) blocked[cy * GW + cx] = 1;
}
function isBlocked(x, y) { const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL); return cx < 0 || cy < 0 || cx >= GW || cy >= GH || !!blocked[cy * GW + cx]; }
// isBlocked plus doors locked against me
function meBlocked(x, y) { return isBlocked(x, y) || !!shut[Math.floor(y / CELL) * GW + Math.floor(x / CELL)]; }

const desks = [];
function addPod(x0, deskY, pod) { for (let i = 0; i < 6; i++) { const x = x0 + i * 28; desks.push({ x, y: deskY, pod, seat: { x: x + 12, y: deskY + 22 }, owner: null, prop: hash(pod + i + 'd' + deskY) % 6 }); } }
addPod(18, 46, 'A'); addPod(18, 86, 'A'); addPod(298, 46, 'B'); addPod(298, 86, 'B');

const boardSeats = [];
for (let i = 0; i < 5; i++) { boardSeats.push({ x: 52 + i * 24, y: 210, dir: 'down' }); boardSeats.push({ x: 52 + i * 24, y: 246, dir: 'up' }); }

const spots = [
  ...[204, 218, 232].map((x) => ({ x, y: 52, dir: 'up', pose: 'stand', word: 'coffee', prop: 'mug' })),
  { x: 286, y: 54, dir: 'up', pose: 'stand', word: 'chatting', prop: 'mug' },
  ...[224, 238, 252, 266].map((x) => ({ x, y: 189, dir: 'down', pose: 'sit', word: 'lounging' })),
  ...[224, 238, 252, 266].map((x) => ({ x, y: 243, dir: 'up', pose: 'sit', word: 'lounging' })),
  { x: 308, y: 206, dir: 'left', pose: 'sit', word: 'reading' },
  { x: 352, y: 213, dir: 'right', pose: 'stand', word: 'ping pong', pong: 'L' },
  { x: 428, y: 213, dir: 'left', pose: 'stand', word: 'ping pong', pong: 'R' },
  { x: 450, y: 150, dir: 'up', pose: 'stand', word: 'reading' },
  { x: 442, y: 177, dir: 'down', pose: 'sit', word: 'chilling' },
  { x: 462, y: 183, dir: 'down', pose: 'sit', word: 'chilling' },
  { x: 450, y: 244, dir: 'up', pose: 'stand', word: 'arcade' },
].map((s) => ({ ...s, owner: null }));

const labels = [
  { x: 100, y: 40, t: 'workers' }, { x: 380, y: 40, t: 'orchestrators & bots' },
];

// ---------- meeting rooms (geometry comes from the server in hello) ----------
let ROOMS = [];
let myRoom = '';
function roomAt(x, y) { for (const r of ROOMS) if (x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h) return r; return null; }
function roomById(id) { return ROOMS.find((r) => r.id === id) || null; }
function doorSpans(r, side) { return r.doors.filter((d) => d.side === side).map((d) => [d.at, d.at + d.w]); }
function inDoor(spans, off) { return spans.some(([a, b]) => off >= a && off < b); }
// doorPoint: just outside a room's first door, for walking in
function doorPoint(r) {
  const d = r.doors[0];
  if (d.side === 'top') return { x: r.x + d.at + d.w / 2, y: r.y - 4 };
  if (d.side === 'bottom') return { x: r.x + d.at + d.w / 2, y: r.y + r.h + 4 };
  if (d.side === 'left') return { x: r.x - 4, y: r.y + d.at + d.w / 2 };
  return { x: r.x + r.w + 4, y: r.y + d.at + d.w / 2 };
}
function applyRooms(list) {
  if (ROOMS.length || !list || !list.length) return;
  ROOMS = list;
  for (const r of ROOMS) {
    const c0 = Math.floor(r.x / CELL), c1 = Math.floor((r.x + r.w - 1) / CELL);
    const r0 = Math.floor(r.y / CELL), r1 = Math.floor((r.y + r.h - 1) / CELL);
    const top = doorSpans(r, 'top'), bot = doorSpans(r, 'bottom'), lef = doorSpans(r, 'left'), rig = doorSpans(r, 'right');
    r.doorCells = []; // the gaps, which a lock closes
    const wall = (i, door) => { if (door) r.doorCells.push(i); else blocked[i] = 1; };
    for (let cx = c0; cx <= c1; cx++) {
      const off = cx * CELL - r.x;
      wall(r0 * GW + cx, inDoor(top, off));
      if (r1 < GH) wall(r1 * GW + cx, inDoor(bot, off));
    }
    for (let cy = r0; cy <= r1; cy++) {
      const off = cy * CELL - r.y;
      wall(cy * GW + c0, inDoor(lef, off));
      wall(cy * GW + c1, inDoor(rig, off));
    }
  }
  bakedBucket = -1; // rebake with walls
  refreshShut();
}

// ---------- private rooms ----------
// locks: room id -> ids of the people allowed in. A locked room's doors are
// walls for me (only me: bots and others walk as before) unless I was let in,
// or I'm already inside and need to get out.
let locks = {}, myGeoRoom = '';
let heldTarget = null; // where I was walking when a locked door stopped me
const shut = new Uint8Array(GW * GH);
const lockedOut = (r) => !!r && !!locks[r.id] && !locks[r.id].includes(selfId);
function refreshShut() {
  shut.fill(0);
  for (const r of ROOMS) if (r.doorCells && lockedOut(r) && r.id !== myGeoRoom) for (const i of r.doorCells) shut[i] = 1;
}
function applyLocks(next) {
  const before = JSON.stringify(locks);
  locks = next || {};
  if (JSON.stringify(locks) === before) return;
  refreshShut();
  if (me && heldTarget && !lockedOut(heldTarget.r)) { // let in: carry on to where I was going
    const t = heldTarget; heldTarget = null;
    goTo(me, t.x, t.y);
  } else if (me && !heldTarget && me.final && !me.arrived) goTo(me, me.final.x, me.final.y); // a door shut on my way: go round, or stop at it
  ui.setLocks && ui.setLocks(locks);
}
// ---------- placed objects (map editor) ----------
// Admins place furniture on top of the built-in office. Solid ones block
// walking along their footprint, for everyone.
let mapObjs = [], baseBlocked = null;
function applyMap(list) {
  mapObjs = (list || []).filter((o) => KINDS[o.kind]);
  if (!baseBlocked) baseBlocked = blocked.slice(); // the office without objects
  blocked.set(baseBlocked);
  for (const o of mapObjs) { const f = footOf(o); if (f) block(f.x, f.y, f.w, f.h); }
  if (edit.sel && !mapObjs.some((o) => o.id === edit.sel)) editSelect(null);
  else if (edit.sel) editSelect(edit.sel); // refresh what the panel shows
  if (me && me.final && !me.arrived) goTo(me, me.final.x, me.final.y); // walk round anything new
  ui.setMapCount && ui.setMapCount(mapObjs.length);
}
function drawObject(o, alpha = 1) {
  const k = KINDS[o.kind], b = boundsOf(o); if (!k) return;
  const x0 = Math.round(b.x), y0 = Math.round(b.y);
  if (alpha !== 1) ctx.globalAlpha = alpha;
  if (!k.flat) { ctx.fillStyle = '#00000022'; ctx.beginPath(); ctx.ellipse(Math.round(o.x), Math.round(o.y), k.w / 2, 2, 0, 0, 7); ctx.fill(); }
  k.draw((px, py, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(x0 + Math.round(px), y0 + Math.round(py), Math.round(w), Math.round(h)); });
  if (k.text) drawTag(Math.round(o.x), y0 + 4, (o.text || 'sign'), { bg: '#fff8e0f0', fg: INK });
  ctx.globalAlpha = 1;
}

// editor: on, the kind to place (or null), the selected object, a drag in progress
const edit = { on: false, kind: null, sel: null, drag: null, hover: null };
// a small picture of a kind, for the editor's palette
const previews = {};
function objectPreview(kind) {
  if (previews[kind]) return previews[kind];
  const k = KINDS[kind], c = document.createElement('canvas'); c.width = k.w; c.height = k.h;
  const g = c.getContext('2d');
  k.draw((px, py, w, h, col) => { g.fillStyle = col; g.fillRect(Math.round(px), Math.round(py), Math.round(w), Math.round(h)); });
  if (k.text) { g.fillStyle = '#fff8e0'; g.fillRect(0, 0, k.w, 7); g.fillStyle = INK; g.fillRect(1, 3, k.w - 2, 1); }
  return (previews[kind] = c.toDataURL());
}
function editSelect(id) {
  edit.sel = id;
  const o = id && mapObjs.find((q) => q.id === id);
  ui.editorSelected && ui.editorSelected(o ? { ...o, label: KINDS[o.kind].label, text: o.text || '' } : null);
}
function setEditor(on) {
  edit.on = !!on; edit.drag = null; edit.hover = null;
  if (!on) { edit.kind = null; editSelect(null); }
  cv.style.cursor = on ? 'crosshair' : '';
}
function mapSend(op, fields) { return send({ type: 'map', op, ...fields }); }
function editDelete() { if (edit.sel) { mapSend('del', { id: edit.sel }); editSelect(null); } }
const snap = (v) => Math.round(v);
// pointer: press on an object to select and drag it; press on empty floor to
// place the chosen kind there.
function editDown(e) {
  if (!edit.on || e.button !== 0) return;
  const p = toWorld(e);
  const hit = hitObject(mapObjs, p.x, p.y);
  if (hit) {
    editSelect(hit.id);
    edit.drag = { id: hit.id, dx: hit.x - p.x, dy: hit.y - p.y, x: hit.x, y: hit.y, moved: false };
    cv.setPointerCapture(e.pointerId);
  } else if (edit.kind && p.y > 31) {
    mapSend('add', { kind: edit.kind, x: snap(p.x), y: snap(p.y), text: KINDS[edit.kind].text ? 'Hello!' : '' });
    sfx.blip();
  } else editSelect(null);
}
function editMove(e) {
  if (!edit.on) return;
  const p = toWorld(e);
  edit.hover = p;
  const d = edit.drag; if (!d) return;
  d.x = snap(p.x + d.dx); d.y = snap(Math.max(32, p.y + d.dy)); d.moved = true;
}
function editUp() {
  const d = edit.drag; edit.drag = null;
  if (!d || !d.moved) return;
  const o = mapObjs.find((q) => q.id === d.id); if (o) { o.x = d.x; o.y = d.y; } // show it there until the server echoes
  mapSend('move', { id: d.id, x: d.x, y: d.y });
}
function editKey(e) {
  if (!edit.on) return false;
  if (e.key === 'Escape') { if (edit.sel || edit.kind) { edit.kind = null; editSelect(null); ui.editorKind && ui.editorKind(null); } else ui.editorExit && ui.editorExit(); return true; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && edit.sel) { editDelete(); return true; }
  const nudge = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[e.key.toLowerCase()];
  if (nudge && edit.sel) {
    const o = mapObjs.find((q) => q.id === edit.sel); if (!o) return true;
    const step = e.shiftKey ? 8 : 1;
    o.x += nudge[0] * step; o.y = Math.max(32, o.y + nudge[1] * step);
    mapSend('move', { id: o.id, x: o.x, y: o.y });
    return true;
  }
  return false;
}
function drawEditor(now) {
  // footprints of everything, so you can see what blocks walking
  ctx.fillStyle = 'rgba(224,72,78,0.18)';
  for (const o of mapObjs) { const f = footOf(o); if (f) ctx.fillRect(Math.round(f.x), Math.round(f.y), Math.round(f.w), Math.round(f.h)); }
  const d = edit.drag;
  if (d) { const o = mapObjs.find((q) => q.id === d.id); if (o) drawObject({ ...o, x: d.x, y: d.y }, 0.85); }
  const sel = edit.sel && mapObjs.find((q) => q.id === edit.sel);
  if (sel) {
    const b = boundsOf(d && d.id === sel.id ? { ...sel, x: d.x, y: d.y } : sel);
    ctx.strokeStyle = '#f2b544'; ctx.lineWidth = 1; ctx.setLineDash([2, 2]); ctx.lineDashOffset = -Math.floor(now / 120) % 4;
    ctx.strokeRect(Math.round(b.x) - 1.5, Math.round(b.y) - 1.5, Math.round(b.w) + 3, Math.round(b.h) + 3);
    ctx.setLineDash([]);
  }
  if (edit.kind && edit.hover && !d && !hitObject(mapObjs, edit.hover.x, edit.hover.y)) drawObject({ kind: edit.kind, x: snap(edit.hover.x), y: snap(edit.hover.y), text: 'Hello!' }, 0.5);
}
listen(cv, 'pointerdown', editDown);
listen(cv, 'pointermove', editMove);
listen(cv, 'pointerup', editUp);
listen(cv, 'pointercancel', () => { edit.drag = null; });
listen(cv, 'pointerleave', () => { edit.hover = null; });

// For my walks: a spot in a room I'm locked out of becomes its door.
function entryFor(x, y) {
  const r = roomAt(x, y);
  if (!lockedOut(r) || r.id === myGeoRoom) return { x, y, r: null };
  const d = doorPoint(r);
  return { x: d.x, y: d.y, r };
}
const lamps = [[100, 80], [380, 80], [100, 150], [241, 104], [262, 214], [390, 212], [100, 222], [450, 160], [207, 176]];

// obstacles (walls + furniture)
block(0, 0, BW, 32);
block(BW - 4, 0, W - BW + 4, H); block(0, BH - 4, W, H - BH + 4); // outer walls and outside
for (let x = 256; x < 276; x++) blocked[Math.floor(31 / CELL) * GW + Math.floor(x / CELL)] = 0; // doorway
for (const d of desks) block(d.x, d.y, 24, 12);
block(196, 30, 56, 14); block(280, 30, 12, 14);            // counter, cooler
block(40, 212, 120, 18); block(166, 206, 8, 28);           // boardroom table, screen
block(213, 176, 62, 11); block(213, 233, 62, 11);          // couches
block(222, 200, 40, 14);                                   // coffee table
block(360, 200, 60, 24);                                   // ping pong
block(434, 128, 32, 14);                                   // bookshelf
block(442, 226, 16, 14);                                   // arcade
const plants = [[192, 44, 0], [292, 128, 1], [464, 256, 2], [356, 256, 0], [6, 120, 1], [192, 120, 2], [470, 124, 0], [24, 256, 2], [176, 256, 1], [324, 186, 1]];
// east wing, south wing, garden
plants.push([492, 128, 0], [892, 128, 2], [702, 140, 1], [892, 260, 0], [290, 296, 2], [586, 296, 1], [292, 528, 0], [580, 528, 2], [892, 300, 1], [8, 296, 0]);
for (const [x, y] of plants) block(x - 4, y - 8, 8, 8);
block(540, 188, 120, 24); block(570, 150, 60, 10);                  // media room table, screen
for (const bx of [714, 774, 834]) block(bx + 8, 162, 38, 10);       // booth desks
block(100, 312, 90, 10);                                            // town hall screen
for (const ry of [372, 396, 420]) { block(30, ry, 96, 8); block(162, ry, 104, 8); } // seat rows
block(20, 464, 104, 12); block(170, 464, 104, 12);                  // library shelves
block(40, 498, 40, 14); block(214, 498, 40, 14);                    // reading tables
block(392, 398, 64, 20);                                            // coffee table
block(320, 330, 40, 14); block(512, 330, 40, 14);                   // shelves
block(380, 356, 92, 11); block(380, 446, 92, 11);                   // couches
block(612, 312, 160, 14); block(800, 308, 22, 18);                  // cafe counter, fridge
for (const tx of [650, 720, 790, 860]) block(tx - 9, 363, 18, 10);  // cafe tables
block(664, 462, 76, 36);                                            // pond
block(796, 448, 40, 8); block(796, 500, 40, 8);                     // benches
for (const [tx, ty] of [[612, 432], [872, 432], [612, 520], [872, 520]]) block(tx - 5, ty - 6, 10, 6); // garden trees
spots.push(
  ...[632, 652, 672, 692].map((x) => ({ x, y: 334, dir: 'up', pose: 'stand', word: 'coffee', prop: 'mug', owner: null })),
  ...[650, 720, 790].flatMap((x) => [{ x: x - 14, y: 370, dir: 'right', pose: 'sit', word: 'chatting', owner: null }, { x: x + 14, y: 370, dir: 'left', pose: 'sit', word: 'chatting', owner: null }]),
  ...[396, 414, 432, 450].map((x) => ({ x, y: 369, dir: 'down', pose: 'sit', word: 'lounging', owner: null })),
  ...[396, 414, 432, 450].map((x) => ({ x, y: 443, dir: 'up', pose: 'sit', word: 'lounging', owner: null })),
  { x: 360, y: 412, dir: 'right', pose: 'sit', word: 'chilling', owner: null }, { x: 492, y: 412, dir: 'left', pose: 'sit', word: 'chilling', owner: null },
  { x: 340, y: 348, dir: 'up', pose: 'stand', word: 'reading', owner: null }, { x: 532, y: 348, dir: 'up', pose: 'stand', word: 'reading', owner: null },
);
labels.push({ x: 694, y: 40, t: 'team desks' }, { x: 436, y: 316, t: 'central couches' }, { x: 692, y: 302, t: 'café' }, { x: 147, y: 350, t: 'stage · spotlight' });
lamps.push([600, 80], [800, 80], [600, 200], [800, 230], [147, 380], [147, 495], [436, 420], [740, 360], [740, 470], [240, 285], [700, 285]);
// named areas, for "where am I" and search
const AREAS = [
  { id: 'agent-floor', name: 'Agent floor', x: 0, y: 30, w: 480, h: 240 },
  { id: 'team-desks', name: 'Team desks', x: 480, y: 30, w: 420, h: 112 },
  { id: 'couches', name: 'Central couches', x: 290, y: 300, w: 296, h: 236 },
  { id: 'cafe', name: 'Café', x: 590, y: 296, w: 306, h: 114 },
  { id: 'hall', name: 'Hallway', x: 0, y: 264, w: 900, h: 40 },
];
const areaAt = (x, y) => AREAS.find((a) => x >= a.x && x < a.x + a.w && y >= a.y && y < a.y + a.h) || null;

// personal desks for people (geometry from the server)
let PDESKS = [];
function applyDesks(list) {
  if (PDESKS.length || !list || !list.length) return;
  PDESKS = list.map((d, i) => ({ x: d.x, y: d.y, seat: { x: d.x + 12, y: d.y + 22 }, prop: hash('desk' + i) % 6, i }));
  for (const d of PDESKS) block(d.x, d.y, 24, 12);
  bakedBucket = -1;
}

// ---------- pathfinding (A* on a 6px grid) ----------
function cellOf(x, y) { return [Math.max(0, Math.min(GW - 1, Math.floor(x / CELL))), Math.max(0, Math.min(GH - 1, Math.floor(y / CELL)))]; }
function nearestFree(cx, cy) {
  if (!blocked[cy * GW + cx]) return [cx, cy];
  for (let r = 1; r < 12; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const x = cx + dx, y = cy + dy;
    if (x >= 0 && y >= 0 && x < GW && y < GH && !blocked[y * GW + x]) return [x, y];
  }
  return [cx, cy];
}
function findPath(x0, y0, x1, y1, extra = null) {
  const [sx, sy] = nearestFree(...cellOf(x0, y0)), [tx, ty] = nearestFree(...cellOf(x1, y1));
  const N = GW * GH, start = sy * GW + sx, goal = ty * GW + tx;
  if (start === goal) return [];
  const g = new Float32Array(N).fill(Infinity), came = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
  const hf = (i) => { const dx = Math.abs((i % GW) - tx), dy = Math.abs(((i / GW) | 0) - ty); return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy); };
  const f = new Float32Array(N).fill(Infinity); g[start] = 0; f[start] = hf(start);
  // binary min-heap of cell indexes keyed by f
  const heap = [start];
  const push = (v) => { heap.push(v); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (f[heap[p]] <= f[heap[i]]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && f[heap[l]] < f[heap[m]]) m = l; if (r < heap.length && f[heap[r]] < f[heap[m]]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  let guard = 0;
  while (heap.length && guard++ < N) {
    const cur = pop();
    if (closed[cur]) continue;
    if (cur === goal) break;
    closed[cur] = 1;
    const cx = cur % GW, cy = (cur / GW) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
      const ni = ny * GW + nx;
      if (blocked[ni] || closed[ni] || (extra && extra[ni])) continue;
      if (dx && dy && (blocked[cy * GW + nx] || blocked[ny * GW + cx])) continue;
      const ng = g[cur] + (dx && dy ? Math.SQRT2 : 1);
      if (ng < g[ni]) { g[ni] = ng; f[ni] = ng + hf(ni); came[ni] = cur; push(ni); }
    }
  }
  if (came[goal] === -1) return [];
  const path = []; for (let i = goal; i !== start; i = came[i]) path.push({ x: (i % GW) * CELL + CELL / 2, y: ((i / GW) | 0) * CELL + CELL / 2 });
  return path.reverse();
}

// ---------- looks ----------
// Agents: helmet-bots, body colour = harness.
const HARNESS = { 'claude-code': '#e8875b', codex: '#5b8def', opencode: '#4fb38a', 'opencode-v2': '#4fb38a', gemini: '#9a72d8', aider: '#e7b73f', cursor: '#6b7280', grok: '#4a4a58', amp: '#e0697a', goose: '#7fb5e6', copilot: '#58a6ff' };
const GLOW = ['#5ef0ff', '#7dff9b', '#ffd25e', '#ff8bd0', '#b59bff'];
function agentLook(bot) {
  const r = rng(hash(bot.id) || 7);
  const body = HARNESS[bot.harness] || ['#7b8494', '#c9725a', '#4fb6c9', '#a77bd8'][Math.floor(r() * 4)];
  return { key: 'a' + hash(bot.id) + bot.harness, type: 'agent', body, glow: GLOW[Math.floor(r() * GLOW.length)], ant: Math.floor(r() * 3), visor: Math.floor(r() * 2), orch: bot.kind !== 'worker' };
}
const PLAYER_LOOKS = {
  hoodie: { key: 'p-hoodie', type: 'hoodie', label: 'hoodie', skin: '#e8b48f', hair: '#2b2233', style: 0, shirt: '#ff7a59', hood: '#e2603f', pants: '#2f3a52', shoes: '#f4f4f4' },
  simple: { key: 'p-simple', type: 'human', label: 'simple', skin: '#f6d3b3', hair: '#5a3a28', style: 2, shirt: '#3fbf6a', pants: '#3b4256', shoes: '#5a3a28' },
  cat: { key: 'p-cat', type: 'cat', label: 'cat', fur: '#f0a04b', light: '#fbe3c4', shirt: '#8a7cf0', pants: '#4a4060', shoes: '#2b2233' },
  robot: { key: 'p-robot', type: 'robot', label: 'robot', shirt: '#9aa4b4', pants: '#7a8494', shoes: '#4b5366' },
};
// a preset name or a custom look code (looks.js)
const lookOf = (name) => PLAYER_LOOKS[name] || decodeLook(name) || PLAYER_LOOKS.simple;

// ---------- sprites ----------
const spriteCache = new Map();
function sprite(look, dir, pose, frame) {
  const key = `${look.key}|${dir}|${pose}|${frame}`;
  let c = spriteCache.get(key);
  if (!c) { c = buildSprite(look, dir, pose, frame); spriteCache.set(key, c); }
  return c;
}
function buildSprite(look, dir, pose, frame) {
  const flip = dir === 'left';
  if (flip) dir = 'right';
  const c = mk(16, 20), g = c.getContext('2d');
  let dy = 0;
  if (pose === 'walk' && frame % 2) dy = -1;
  if (pose === 'sit' || pose === 'type' || pose === 'sleep') dy = 2;
  const P = (x, y, w, h, col) => { if (!col || w <= 0 || h <= 0) return; g.fillStyle = col; g.fillRect(x + 2, y + 3 + dy, w, h); };
  const L = look, side = dir === 'right';
  const headDy = pose === 'sleep' ? 2 : 0;
  const PH = (x, y, w, h, col) => P(x, y + headDy, w, h, col);

  if (L.type === 'agent') {
    const body = L.body, dark = shade(body, 0.72), light = shade(body, 1.22);
    const shell = '#eef1f6', shellD = '#c5ccd8';
    // legs: little hover-feet
    if (pose === 'walk') { const a = frame % 2 === 0; P(3, 13, 2, a ? 2 : 1, '#4b5366'); P(7, 13, 2, a ? 1 : 2, '#4b5366'); }
    else if (pose === 'stand') { P(3, 13, 2, 2, '#4b5366'); P(7, 13, 2, 2, '#4b5366'); }
    // body
    if (side) { P(3, 8, 6, 5, body); P(3, 12, 6, 1, dark); P(4, 8, 2, 1, light); P(6, 9, 2, 3, dark); P(7, 12, 1, 1, shellD); }
    else {
      P(2, 8, 8, 5, body); P(2, 12, 8, 1, dark); P(3, 8, 3, 1, light);
      if (dir === 'down') { P(5, 9, 2, 2, shell); P(5, 9, 2, 1, L.glow); }
      else { P(4, 9, 4, 2, dark); }
      if (pose === 'type') { const up = frame % 2; P(1, 9, 1, 2, body); P(10, 9, 1, 2, body); P(2, 8 + up, 1, 1, shell); P(9, 9 - up, 1, 1, shell); }
      else { P(1, 9, 1, 3, body); P(10, 9, 1, 3, body); P(1, 12, 1, 1, shell); P(10, 12, 1, 1, shell); }
    }
    // helmet head
    PH(3, 1, 6, 7, shell); PH(2, 2, 8, 5, shell); PH(2, 6, 8, 1, shellD); PH(3, 7, 6, 1, shellD); PH(3, 1, 3, 1, '#ffffff');
    if (dir === 'down') {
      PH(3, 3, 6, 3, '#1d2333'); if (L.visor) PH(3, 3, 6, 1, '#2c3550');
      if (pose === 'sleep') { PH(4, 5, 1, 1, '#6c7aa8'); PH(7, 5, 1, 1, '#6c7aa8'); }
      else if (pose === 'type') { PH(4, 4, 1, 1, L.glow); PH(7, 4, 1, 1, L.glow); PH(5, 5, 2, 1, shade(L.glow, 0.7)); }
      else { PH(4, 4, 1, 1, L.glow); PH(7, 4, 1, 1, L.glow); }
      PH(1, 4, 1, 2, body); PH(10, 4, 1, 2, body);
    } else if (side) {
      PH(6, 3, 4, 3, '#1d2333'); PH(8, 4, 1, 1, pose === 'sleep' ? '#6c7aa8' : L.glow); PH(3, 4, 2, 2, body);
    } else { PH(4, 3, 4, 3, shellD); PH(5, 4, 2, 1, body); PH(1, 4, 1, 2, body); PH(10, 4, 1, 2, body); }
    // antenna
    if (L.ant === 0) { PH(5, -1, 1, 2, '#8a93a3'); PH(5, -2, 1, 1, L.glow); }
    if (L.ant === 1) { PH(3, 0, 1, 1, '#8a93a3'); PH(8, 0, 1, 1, '#8a93a3'); PH(2, -1, 1, 1, body); PH(9, -1, 1, 1, body); }
    if (L.ant === 2) { PH(6, -1, 1, 2, '#8a93a3'); PH(6, -2, 2, 1, body); }
    if (L.orch) { PH(4, 0, 4, 1, '#f2b544'); PH(5, -1, 2, 1, '#f2b544'); } // little crown band for orchestrators/bots
  } else {
    const skin = L.type === 'cat' ? L.fur : L.type === 'robot' ? '#b8c0cc' : L.skin;
    const shirt = L.shirt, shirtD = shade(shirt, 0.78);
    // legs + shoes
    const legY = 13;
    if (pose === 'walk') {
      const a = frame % 2 === 0;
      if (side) { P(4, legY, 2, a ? 2 : 1, L.pants); P(7, legY, 2, a ? 1 : 2, L.pants); P(a ? 4 : 7, legY + (a ? 2 : 2), 3, 1, L.shoes); }
      else { P(3, legY, 2, a ? 2 : 1, L.pants); P(7, legY, 2, a ? 1 : 2, L.pants); P(3, legY + (a ? 2 : 1), 2, 1, L.shoes); P(7, legY + (a ? 1 : 2), 2, 1, L.shoes); }
    } else if (pose === 'stand') {
      if (side) { P(5, legY, 3, 2, L.pants); P(5, legY + 2, 4, 1, L.shoes); } else { P(3, legY, 2, 2, L.pants); P(7, legY, 2, 2, L.pants); P(3, legY + 2, 2, 1, L.shoes); P(7, legY + 2, 2, 1, L.shoes); }
    } else if (dir === 'down') { P(3, legY, 6, 1, L.pants); P(3, legY + 1, 2, 1, L.shoes); P(7, legY + 1, 2, 1, L.shoes); }
    else if (side) { P(6, legY - 1, 4, 2, L.pants); P(9, legY, 2, 1, L.shoes); }
    // body
    if (side) { P(3, 8, 6, 5, shirt); P(3, 12, 6, 1, shirtD); P(5, 9, 2, 3, shirtD); P(6, 12, 1, 1, skin); }
    else {
      P(2, 8, 8, 5, shirt); P(2, 12, 8, 1, shirtD);
      if (pose === 'type') { const up = frame % 2; P(1, 9, 1, 2, shirt); P(10, 9, 1, 2, shirt); P(2, 8 + up, 1, 1, skin); P(9, 9 - up, 1, 1, skin); }
      else { P(1, 9, 1, 3, shirtD); P(10, 9, 1, 3, shirtD); P(1, 12, 1, 1, skin); P(10, 12, 1, 1, skin); }
    }
    if (L.type === 'robot') {
      PH(1, 1, 10, 7, '#b8c0cc'); PH(1, 7, 10, 1, '#8a93a3'); PH(1, 1, 10, 1, '#d4dae3'); PH(5, -2, 1, 3, '#8a93a3'); PH(5, -3, 1, 1, '#ff5a5a');
      if (dir === 'down') { PH(2, 3, 8, 3, '#4b5366'); PH(3, 4, 2, 1, '#5ef0ff'); PH(7, 4, 2, 1, '#5ef0ff'); }
      else if (side) { PH(6, 3, 4, 3, '#4b5366'); PH(8, 4, 2, 1, '#5ef0ff'); PH(1, 3, 1, 3, '#8a93a3'); }
      else { PH(3, 3, 6, 3, '#9aa4b4'); PH(4, 4, 4, 1, '#8a93a3'); }
      if (pose !== 'type' && pose !== 'sleep') { const mx = side ? 7 : 10; P(mx, 10, 2, 2, '#ffffff'); P(mx, 10, 2, 1, '#7a4a2a'); }
    } else if (L.type === 'cat') {
      PH(2, -1, 2, 2, L.fur); PH(8, -1, 2, 2, L.fur); PH(2, 1, 8, 7, L.fur); PH(2, 1, 8, 1, shade(L.fur, 1.15));
      if (dir === 'down') { PH(3, 0, 1, 1, '#f3a0a0'); PH(8, 0, 1, 1, '#f3a0a0'); PH(4, 5, 4, 2, L.light); PH(4, 3, 1, 2, INK); PH(7, 3, 1, 2, INK); PH(5, 5, 2, 1, '#e0697a'); PH(2, 2, 1, 1, shade(L.fur, 0.8)); PH(9, 2, 1, 1, shade(L.fur, 0.8)); }
      else if (side) { PH(7, 5, 3, 2, L.light); PH(8, 3, 1, 2, INK); }
      else { PH(3, 2, 6, 4, shade(L.fur, 0.85)); PH(4, 3, 1, 2, shade(L.fur, 0.7)); PH(7, 3, 1, 2, shade(L.fur, 0.7)); }
      if (side) { P(1, 10, 2, 1, L.fur); P(0, 8, 1, 2, L.fur); } else if (dir === 'up') { P(5, 13, 2, 1, L.fur); P(6, 14, 1, 2, L.fur); } else { P(10, 12, 2, 1, L.fur); P(11, 10, 1, 2, L.fur); }
    } else {
      if (dir === 'down') {
        PH(2, 1, 8, 7, skin); PH(2, 7, 8, 1, shade(skin, 0.9));
        hairDown(PH, L);
        if (pose === 'sleep') { PH(4, 5, 2, 1, INK); PH(7, 5, 2, 1, INK); }
        else { PH(4, 4, 1, 2, INK); PH(7, 4, 1, 2, INK); PH(4, 4, 1, 1, '#ffffff'); }
        PH(3, 6, 1, 1, '#f3a0a0'); PH(8, 6, 1, 1, '#f3a0a0'); PH(5, 6, 2, 1, shade(skin, 0.8));
      } else if (side) {
        PH(3, 1, 7, 7, skin); PH(3, 0, 7, 2, L.hair); PH(3, 2, 3, 4, L.hair); PH(4, 0, 3, 1, shade(L.hair, 1.3));
        if (L.style === 1) PH(2, 2, 3, 6, L.hair);
        if (L.style === 3) PH(4, -2, 2, 2, L.hair);
        PH(8, 4, 1, 2, INK); PH(9, 6, 1, 1, shade(skin, 0.8));
      } else {
        PH(2, 1, 8, 7, L.hair); PH(2, 0, 8, 1, L.hair); PH(4, 1, 3, 1, shade(L.hair, 1.3));
        if (L.style === 1) PH(1, 2, 10, 7, L.hair);
        if (L.style === 3) PH(5, -2, 2, 2, L.hair);
      }
      if (L.type === 'hoodie') {
        if (dir === 'down') { P(1, 2, 1, 6, L.hood); P(10, 2, 1, 6, L.hood); P(5, 9, 1, 2, '#ffffff'); P(6, 9, 1, 2, '#ffffff'); P(3, 11, 6, 1, shade(shirt, 0.85)); }
        if (dir === 'up') P(3, 7, 6, 2, L.hood);
        PH(2, 0, 8, 1, '#2b2b33');
        if (side) PH(5, 3, 2, 3, '#e04848'); else { PH(0, 3, 2, 3, '#e04848'); PH(10, 3, 2, 3, '#e04848'); }
      }
    }
  }
  outline(c);
  if (flip) { const f = mk(16, 20), fg = f.getContext('2d'); fg.translate(16, 0); fg.scale(-1, 1); fg.drawImage(c, 0, 0); return f; }
  return c;
}
function hairDown(P, L) {
  P(2, 0, 8, 2, L.hair); P(4, 0, 3, 1, shade(L.hair, 1.3));
  switch (L.style) {
    case 0: P(2, 2, 1, 2, L.hair); P(9, 2, 1, 2, L.hair); break;
    case 1: P(1, 1, 2, 7, L.hair); P(9, 1, 2, 7, L.hair); break;
    case 2: P(3, -1, 1, 1, L.hair); P(5, -1, 1, 1, L.hair); P(8, -1, 1, 1, L.hair); P(2, 2, 2, 1, L.hair); break;
    case 3: P(5, -2, 2, 2, L.hair); P(2, 2, 1, 1, L.hair); P(9, 2, 1, 1, L.hair); break;
  }
}
function outline(c) {
  const g = c.getContext('2d'), im = g.getImageData(0, 0, c.width, c.height), d = im.data, w = c.width, h = c.height;
  const solid = (x, y) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 3] > 200;
  const marks = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!solid(x, y) && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) marks.push(y * w + x);
  for (const i of marks) { d[i * 4] = 42; d[i * 4 + 1] = 34; d[i * 4 + 2] = 51; d[i * 4 + 3] = 210; }
  g.putImageData(im, 0, 0);
}

// ---------- baked map ----------
const mapCanvas = mk(W, H);
let bakedBucket = -1;
function skyColor(h) {
  if (h < 5 || h >= 21) return ['#141b36', '#1f2a50'];
  if (h < 7) return ['#f2a76b', '#f7c99a'];
  if (h < 17) return ['#86cdf2', '#b6e3f8'];
  if (h < 19) return ['#f0a06a', '#f7cf9a'];
  return ['#c86a76', '#e09a7a'];
}
function bakeMap(hour) {
  const g = mapCanvas.getContext('2d');
  const R = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  const noiseR = rng(42);
  const shadow = (x, y, w, h) => R(x + 1, y + h, w, 2, '#0000001f');

  // outside: grass with tufts
  const grassR = rng(7);
  for (let y = 0; y < H; y += 8) for (let x = 0; x < W; x += 8) R(x, y, 8, 8, ((x + y) / 8) % 2 ? '#7cb465' : '#78af61');
  for (let i = 0; i < 900; i++) R(Math.floor(grassR() * W), Math.floor(grassR() * H), 1, 2, grassR() < 0.5 ? '#6a9f55' : '#93c77a');
  // floor: warm tiles with speckle and grout
  for (let y = 30; y < BH; y += 16) for (let x = 0; x < BW; x += 16) {
    R(x, y, 16, 16, ((x + y) / 16) % 2 ? '#efe4d0' : '#ebdfc8');
    R(x, y + 15, 16, 1, '#ddcfb6'); R(x + 15, y, 1, 16, '#ddcfb6'); R(x, y, 15, 1, '#f5ecdc');
    for (let k = 0; k < 3; k++) R(x + Math.floor(noiseR() * 14), y + 1 + Math.floor(noiseR() * 13), 1, 1, '#e2d5bd');
  }
  // rugs
  const checker = (x, y, w, h, a, b, border, trim) => {
    for (let j = 0; j < h; j += 8) for (let i = 0; i < w; i += 8) R(x + i, y + j, Math.min(8, w - i), Math.min(8, h - j), ((i + j) / 8) % 2 ? a : b);
    R(x, y, w, 1, border); R(x, y + h - 1, w, 1, border); R(x, y, 1, h, border); R(x + w - 1, y, 1, h, border);
    if (trim) { for (let i = 3; i < w - 3; i += 4) { R(x + i, y + 2, 2, 1, trim); R(x + i, y + h - 3, 2, 1, trim); } }
  };
  checker(10, 38, 180, 80, '#9aa1ad', '#939ba7', '#7d8491', '#b4bac4');
  checker(290, 38, 180, 80, '#9aa1ad', '#939ba7', '#7d8491', '#b4bac4');
  checker(18, 132, 72, 36, '#b9c7d8', '#b1bfd0', '#97a6b9', '#d3deea');   // huddle A
  checker(108, 132, 72, 36, '#d8c3b1', '#d0bba9', '#b9a28f', '#ecdccd'); // huddle B
  checker(10, 182, 180, 80, '#a9b5c4', '#a1adbc', '#8693a3', '#c3cdd9');
  for (let i = 0; i < 128; i += 8) R(204 + i, 174, 8, 84, (i / 8) % 2 ? '#8d88cc' : '#9792d6');
  R(204, 174, 128, 1, '#6f6ab0'); R(204, 257, 128, 1, '#6f6ab0'); R(204, 174, 1, 84, '#6f6ab0'); R(331, 174, 1, 84, '#6f6ab0');
  for (let i = 208; i < 328; i += 6) { R(i, 176, 3, 1, '#b4b0e6'); R(i, 255, 3, 1, '#b4b0e6'); }
  // game corner mat
  checker(348, 198, 120, 60, '#c4d9c9', '#bcd2c1', '#9fb9a6');
  // welcome rug
  g.fillStyle = '#d99a52'; g.beginPath(); g.ellipse(241, 104, 31, 19, 0, 0, 7); g.fill();
  g.fillStyle = '#e7b56a'; g.beginPath(); g.ellipse(241, 104, 29, 17, 0, 0, 7); g.fill();
  g.fillStyle = '#f2c983'; g.beginPath(); g.ellipse(241, 104, 22, 12, 0, 0, 7); g.fill();
  g.fillStyle = '#e7b56a'; g.beginPath(); g.ellipse(241, 104, 10, 5, 0, 0, 7); g.fill();
  for (let a = 0; a < 16; a++) R(Math.round(241 + Math.cos(a / 16 * 6.283) * 26), Math.round(104 + Math.sin(a / 16 * 6.283) * 14.5), 1, 1, '#fff1d0');

  // wall: ceiling band, upper wall, wainscot, baseboard
  R(0, 0, BW, 4, '#26283a'); R(0, 4, BW, 16, '#5c6188'); R(0, 20, BW, 8, '#4d527a');
  for (let x = 0; x < BW; x += 12) R(x, 20, 1, 8, '#43476c');
  R(0, 19, BW, 1, '#6d73a0'); R(0, 28, BW, 3, '#3a3c56'); R(0, 30, BW, 1, '#2e3046');
  // outer walls: east and south
  R(BW - 4, 0, 4, BH, '#4d527a'); R(BW - 4, 0, 1, BH, '#6d73a0'); R(BW, 0, 2, BH + 2, '#00000033');
  R(0, BH - 4, BW, 4, '#4d527a'); R(0, BH - 4, BW, 1, '#6d73a0'); R(0, BH, BW + 2, 2, '#00000033');
  for (let x = 40; x < BW - 40; x += 70) { R(x, BH - 3, 26, 2, '#a9c9ea'); }
  const [skyA, skyB] = skyColor(hour), stars = rng(99);
  for (const wx of [14, 50, 86, 122, 158, 300, 336, 372, 408, 444, 504, 540, 576, 612, 648, 720, 756, 792, 828, 864]) {
    R(wx - 1, 6, 28, 15, '#c8a46a'); R(wx, 7, 26, 6, skyA); R(wx, 13, 26, 6, skyB);
    if (hour < 5 || hour >= 21) { for (let s = 0; s < 3; s++) R(wx + 1 + Math.floor(stars() * 24), 8 + Math.floor(stars() * 9), 1, 1, '#fff'); if (wx === 372) { R(wx + 18, 9, 4, 4, '#f4efd0'); R(wx + 19, 9, 3, 3, skyA); } }
    else if (hour >= 7 && hour < 17) { R(wx + 2, 9, 6, 2, '#ffffffaa'); R(wx + 16, 14, 7, 2, '#ffffff88'); }
    R(wx + 12, 7, 2, 12, '#c8a46a'); R(wx, 12, 26, 1, '#c8a46a88'); R(wx - 2, 20, 30, 2, '#d9b77a'); R(wx - 2, 22, 30, 1, '#b8955c');
    if (wx === 86 || wx === 408) { R(wx + 3, 17, 4, 3, '#c97b4a'); R(wx + 2, 14, 6, 3, '#4caf50'); } // windowsill plant
  }
  // wall sconces between windows
  for (const sx of [44, 116, 330, 438]) { R(sx, 10, 3, 4, '#c8a46a'); R(sx - 1, 9, 5, 2, '#f6dd9a'); }
  // whiteboard over the counter
  R(197, 6, 46, 16, '#8a93a5'); R(198, 7, 44, 14, '#fbfbfb');
  R(201, 9, 14, 1, '#e0697a'); R(201, 12, 20, 1, '#6b8ff0'); R(201, 15, 10, 1, '#58b38a'); R(201, 18, 16, 1, '#9a72d8');
  R(226, 9, 8, 7, '#f2e27a'); R(235, 11, 5, 5, '#ff9fb2'); R(222, 17, 6, 1, '#555'); R(198, 21, 44, 1, '#c5ccd8'); R(206, 21, 3, 1, '#e0697a'); R(212, 21, 3, 1, '#6b8ff0');
  // neon "ship it" sign by the door
  g.font = 'bold 7px monospace'; g.textBaseline = 'top';
  // door
  R(254, 4, 24, 2, '#c8a46a'); R(254, 4, 2, 27, '#c8a46a'); R(276, 4, 2, 27, '#c8a46a'); R(256, 6, 20, 25, '#2a2b3a'); R(257, 7, 9, 23, '#34364a'); R(267, 7, 8, 23, '#34364a'); R(265, 17, 1, 3, '#c8a46a'); R(268, 17, 1, 3, '#c8a46a');
  R(256, 31, 20, 4, '#a0614a'); R(258, 32, 16, 2, '#b8735a');
  // exit sign
  R(261, 0, 10, 4, '#2f9e63'); R(263, 1, 6, 2, '#bff5cf');
  // clock (hands drawn live)
  g.fillStyle = '#f8f8f8'; g.beginPath(); g.arc(286.5, 12.5, 4.5, 0, 7); g.fill(); g.strokeStyle = '#8a93a5'; g.lineWidth = 1; g.stroke();
  // posters over the pods
  const poster = (x, y, a, b, c) => { R(x, y, 14, 10, '#f5f0e6'); R(x + 1, y + 1, 12, 8, a); R(x + 3, y + 3, 5, 4, b); R(x + 8, y + 2, 3, 3, c); R(x, y + 10, 14, 1, '#00000033'); };
  poster(186, 8, '#6b8ff0', '#f2b544', '#ffffff');
  poster(470 - 14, 24 - 18, '#e0697a', '#ffd7a0', '#2a2233');

  // kitchen: counter, coffee machine, mugs, sink, fridge, microwave
  shadow(196, 30, 56, 14);
  R(196, 30, 56, 14, '#d8d2c6'); R(196, 30, 56, 3, '#efe9de'); R(196, 42, 56, 2, '#b9b2a4'); for (let x = 200; x < 244; x += 11) R(x, 35, 1, 7, '#c4bdb0');
  R(200, 23, 11, 13, '#3a3a44'); R(201, 24, 9, 4, '#4b4b58'); R(206, 26, 2, 1, '#ff6b6b'); R(203, 30, 5, 1, '#9aa'); R(203, 33, 5, 2, '#7a4a2a'); R(202, 35, 7, 1, '#555');
  R(213, 32, 3, 4, '#ffffff'); R(216, 33, 1, 2, '#ffffff'); R(218, 32, 3, 4, '#f2b544'); R(223, 32, 3, 4, '#6b8ff0');
  R(212, 24, 12, 7, '#e6e6ea'); R(213, 25, 7, 5, '#2b2f3a'); R(221, 25, 2, 5, '#9aa5b1'); // microwave
  R(229, 32, 12, 7, '#b9c2cc'); R(230, 33, 10, 5, '#9aa5b1'); R(234, 30, 1, 3, '#cfd8e0'); R(233, 30, 3, 1, '#cfd8e0');
  R(243, 16, 10, 28, '#dfe6ec'); R(243, 16, 10, 1, '#f4f8fb'); R(243, 29, 10, 1, '#9aa5b1'); R(251, 20, 1, 6, '#9aa5b1'); R(251, 31, 1, 8, '#9aa5b1');
  R(245, 19, 2, 2, '#e0697a'); R(248, 22, 2, 2, '#f2b544'); R(245, 33, 3, 2, '#58b38a'); // magnets
  // water cooler
  R(282, 19, 8, 12, '#8fd3f5'); R(283, 20, 3, 7, '#c4ecff'); R(282, 19, 8, 1, '#6fb9e0'); R(281, 31, 10, 13, '#e8eef4'); R(281, 31, 10, 1, '#ffffff'); R(283, 35, 2, 2, '#6b8ff0'); R(287, 35, 2, 2, '#e0697a'); shadow(281, 31, 10, 13);

  // team floor rug under the people desks
  checker(494, 38, 396, 80, '#a7b3c9', '#9fabc1', '#8592ab', '#c0cadb');
  // desks + chairs
  for (const d of [...desks, ...PDESKS]) {
    const { x, y } = d, s = d.seat;
    // chair: star base, seat, back, armrests
    R(s.x - 4, s.y + 1, 8, 1, '#22252e'); R(s.x - 5, s.y + 1, 1, 1, '#555b6a'); R(s.x + 4, s.y + 1, 1, 1, '#555b6a'); R(s.x, s.y + 2, 1, 1, '#555b6a');
    R(s.x - 4, s.y - 8, 8, 8, '#3b4252'); R(s.x - 3, s.y - 7, 6, 3, '#4b5366'); R(s.x - 3, s.y - 3, 6, 2, '#333948'); R(s.x - 5, s.y - 5, 1, 4, '#2c313d'); R(s.x + 4, s.y - 5, 1, 4, '#2c313d');
    // desk top + legs + shadow
    shadow(x, y, 24, 12);
    R(x, y, 24, 10, '#f5f4f8'); R(x, y, 24, 1, '#ffffff'); R(x, y + 10, 24, 2, '#c9cad6'); R(x + 1, y + 12, 2, 1, '#9fa1b0'); R(x + 21, y + 12, 2, 1, '#9fa1b0');
    // monitor(s)
    const dual = d.prop === 4;
    if (dual) { R(x + 3, y, 8, 6, '#2d3140'); R(x + 4, y + 1, 6, 4, '#3b4763'); R(x + 13, y, 8, 6, '#2d3140'); R(x + 14, y + 1, 6, 4, '#3b4763'); R(x + 6, y + 6, 2, 1, '#2d3140'); R(x + 16, y + 6, 2, 1, '#2d3140'); }
    else { R(x + 8, y, 9, 7, '#2d3140'); R(x + 9, y + 1, 7, 4, '#3b4763'); R(x + 12, y + 7, 1, 1, '#2d3140'); R(x + 10, y + 7, 5, 1, '#3b4252'); }
    R(x + 8, y + 8, 8, 1, '#a9adbb'); R(x + 9, y + 8, 6, 1, '#c3c7d3'); R(x + 18, y + 8, 2, 1, '#a9adbb'); // keyboard + mouse
    if (d.prop === 0) { R(x + 2, y + 2, 3, 3, '#4caf50'); R(x + 1, y + 3, 1, 1, '#4caf50'); R(x + 2, y + 5, 3, 3, '#c97b4a'); }
    if (d.prop === 1) { R(x + 19, y + 4, 3, 3, '#ffffff'); R(x + 19, y + 4, 3, 1, '#7a4a2a'); R(x + 22, y + 5, 1, 1, '#ffffff'); }
    if (d.prop === 2) { R(x + 1, y + 5, 5, 4, '#f2e27a'); R(x + 3, y + 3, 5, 4, '#9fd3f5'); }
    if (d.prop === 3) { R(x + 20, y + 1, 1, 6, '#555'); R(x + 18, y + 1, 5, 2, '#f2d27a'); R(x + 1, y + 6, 4, 2, '#e0697a'); }
    if (d.prop === 5) { R(x + 1, y + 2, 5, 1, '#2b2b33'); R(x + 1, y + 2, 1, 3, '#e04848'); R(x + 5, y + 2, 1, 3, '#e04848'); R(x + 19, y + 5, 2, 3, '#58b38a'); }
    R(x + 2, y + 1, 2, 2, ['#f2e27a', '#ff9fb2', '#9fd3f5'][d.prop % 3]); // sticky note
  }
  // trash bins at pod ends
  for (const [bx, by] of [[184, 62], [464, 62], [184, 102], [464, 102]]) { R(bx, by, 5, 6, '#7b8494'); R(bx, by, 5, 1, '#9aa4b4'); R(bx + 1, by + 1, 3, 1, '#555b6a'); }

  // boardroom
  for (const s of boardSeats) { const cy = s.dir === 'down' ? 202 : 240; R(s.x - 4, cy, 8, 6, '#3b4252'); R(s.x - 3, cy + 1, 6, 2, '#4b5366'); }
  shadow(40, 212, 120, 18);
  R(40, 212, 120, 18, '#b07a4a'); R(41, 213, 118, 3, '#c48c59'); R(40, 229, 120, 1, '#8d5f39'); for (let x = 50; x < 160; x += 20) R(x, 216, 1, 12, '#a6703f');
  R(60, 216, 9, 6, '#cfd3dc'); R(61, 217, 7, 4, '#6b8ff0'); R(126, 216, 9, 6, '#cfd3dc'); R(127, 217, 7, 4, '#58b38a'); R(95, 219, 10, 6, '#f8f8f8'); R(96, 220, 6, 1, '#999'); R(96, 222, 4, 1, '#999');
  R(82, 218, 2, 3, '#bfe8ff'); R(114, 220, 2, 3, '#bfe8ff'); R(146, 218, 3, 3, '#4caf50');
  // presentation screen on a stand
  R(166, 206, 8, 28, '#2d3140'); R(167, 207, 6, 26, '#3b5a8f'); R(168, 210, 4, 1, '#9fd3f5'); R(168, 213, 3, 1, '#f2b544'); R(168, 216, 4, 6, '#58b38a'); R(165, 234, 10, 2, '#22252e');

  // lounge
  const couch = (x, y, w, down) => {
    shadow(x - 3, y, w + 6, 11);
    R(x, y, w, 11, '#f4ac80'); R(x, down ? y : y + 6, w, 5, '#e8956a'); R(x - 3, y, 3, 11, '#d9845a'); R(x + w, y, 3, 11, '#d9845a');
    for (let i = 1; i < 4; i++) R(x + i * w / 4, down ? y + 5 : y, 1, 6, '#e8956a');
    R(x + 2, down ? y + 1 : y + 6, 6, 4, '#8a7cf0'); R(x + w - 8, down ? y + 1 : y + 6, 6, 4, '#58b38a'); // pillows
  };
  couch(216, 176, 56, true); couch(216, 233, 56, false);
  shadow(222, 200, 40, 14);
  R(222, 200, 40, 14, '#c98d58'); R(223, 201, 38, 3, '#dba26c'); R(222, 213, 40, 1, '#a8703f');
  R(228, 205, 3, 3, '#ffffff'); R(231, 206, 1, 1, '#ffffff'); R(244, 204, 8, 5, '#9fd3f5'); R(245, 205, 6, 3, '#6b8ff0'); R(255, 206, 4, 4, '#e0697a'); R(256, 205, 2, 1, '#4caf50');
  R(300, 198, 16, 16, '#7fb5e6'); R(300, 198, 16, 5, '#6a9fd0'); R(300, 198, 3, 16, '#6a9fd0'); R(313, 198, 3, 16, '#6a9fd0'); shadow(300, 198, 16, 16);
  R(286, 200, 8, 8, '#c98d58'); R(288, 199, 3, 3, '#f2d27a'); // side table + lamp
  R(206, 180, 2, 14, '#555'); R(203, 175, 8, 5, '#f2d27a'); R(204, 176, 6, 1, '#fff2c0'); R(204, 194, 6, 2, '#444');
  // game corner: ping pong, arcade
  shadow(360, 200, 60, 24);
  R(360, 200, 60, 24, '#2f9e63'); R(360, 200, 60, 1, '#ffffff'); R(360, 223, 60, 1, '#ffffff'); R(360, 200, 1, 24, '#ffffff'); R(419, 200, 1, 24, '#ffffff'); R(360, 211, 60, 1, '#ffffffaa');
  R(389, 197, 2, 30, '#dddddd'); R(389, 197, 2, 1, '#9aa');
  R(364, 226, 3, 3, '#e04848'); R(412, 197, 3, 3, '#e04848');
  shadow(442, 226, 16, 14);
  R(442, 226, 16, 14, '#4a3a8a'); R(443, 227, 14, 5, '#1d2333'); R(444, 228, 12, 3, '#5ef0ff'); R(446, 233, 2, 2, '#e04848'); R(451, 233, 2, 2, '#f2b544'); R(454, 233, 2, 2, '#58b38a'); R(442, 226, 16, 1, '#ff8bd0');
  // shelf + beanbags
  shadow(434, 128, 32, 14);
  R(434, 128, 32, 14, '#8a5a3a'); R(434, 128, 32, 1, '#a8704a'); R(434, 135, 32, 1, '#6e4630');
  for (let i = 0; i < 7; i++) R(436 + i * 4, 129, 3, 6, ['#e0697a', '#6b8ff0', '#58b38a', '#f2b544', '#9a72d8', '#4fb6c9', '#ef8a4a'][i]);
  for (let i = 0; i < 5; i++) R(437 + i * 5, 136, 3, 5, ['#d9d2c3', '#3f7a5a', '#7b8494', '#e0697a', '#6b8ff0'][i]);
  R(462, 136, 2, 5, '#4caf50');
  g.fillStyle = '#4a86c8'; g.beginPath(); g.ellipse(442, 177, 7, 5, 0, 0, 7); g.fill(); g.fillStyle = '#5aa0e6'; g.beginPath(); g.ellipse(442, 176, 6, 4, 0, 0, 7); g.fill(); R(439, 174, 3, 1, '#8cc4f5');
  g.fillStyle = '#c85584'; g.beginPath(); g.ellipse(462, 183, 7, 5, 0, 0, 7); g.fill(); g.fillStyle = '#e66a9a'; g.beginPath(); g.ellipse(462, 182, 6, 4, 0, 0, 7); g.fill(); R(459, 180, 3, 1, '#f59cc0');

  // huddle rooms: a table, chairs and a wall screen each
  for (const hx of [12, 102]) {
    const tx = hx + 24, ty = 144;
    for (const cx of [tx + 8, tx + 28]) { R(cx - 4, 136, 8, 6, '#3b4252'); R(cx - 3, 137, 6, 2, '#4b5366'); R(cx - 4, 160, 8, 6, '#3b4252'); R(cx - 3, 163, 6, 2, '#4b5366'); }
    shadow(tx, ty, 36, 12);
    R(tx, ty, 36, 12, '#efe9de'); R(tx, ty, 36, 2, '#ffffff'); R(tx, ty + 11, 36, 1, '#c9c0b0');
    R(tx + 4, ty + 4, 6, 4, '#cfd3dc'); R(tx + 5, ty + 5, 4, 2, hx === 12 ? '#6b8ff0' : '#e0697a'); R(tx + 24, ty + 3, 5, 5, '#f8f8f8'); R(tx + 25, ty + 4, 3, 1, '#999'); R(tx + 16, ty + 5, 2, 3, '#bfe8ff');
    R(hx + 66, 134, 14, 10, '#2d3140'); R(hx + 67, 135, 12, 7, hx === 12 ? '#3b5a8f' : '#5a3b6f'); R(hx + 68, 136, 6, 1, '#9fd3f5'); R(hx + 68, 138, 9, 1, '#f2b544'); R(hx + 72, 144, 2, 2, '#22252e');
  }
  bakeWings(g, R, shadow, checker, couch);

  // room walls with door gaps and mats
  for (const r of ROOMS) {
    const wallC = '#6b7099', hi = '#9aa0c8', lo = '#474b6e';
    const seg = (side, a, b) => {
      if (side === 'top') { R(r.x + a, r.y, b - a, 6, wallC); R(r.x + a, r.y, b - a, 1, hi); R(r.x + a, r.y + 2, b - a, 2, '#a9c9ea'); R(r.x + a, r.y + 5, b - a, 1, lo); R(r.x + a, r.y + 6, b - a, 1, '#00000022'); }
      if (side === 'bottom') { R(r.x + a, r.y + r.h - 4, b - a, 4, wallC); R(r.x + a, r.y + r.h - 4, b - a, 1, hi); }
      if (side === 'left') { R(r.x, r.y + a, 4, b - a, wallC); R(r.x + 3, r.y + a, 1, b - a, lo); R(r.x, r.y + a, 1, b - a, hi); }
      if (side === 'right') { R(r.x + r.w - 4, r.y + a, 4, b - a, wallC); R(r.x + r.w - 4, r.y + a, 1, b - a, hi); R(r.x + r.w - 1, r.y + a, 1, b - a, lo); }
    };
    for (const side of ['left', 'right', 'bottom', 'top']) {
      const len = side === 'top' || side === 'bottom' ? r.w : r.h;
      const gaps = doorSpans(r, side).sort((p, q) => p[0] - q[0]);
      let at = 0;
      for (const [a, b] of gaps) { if (a > at) seg(side, at, a); at = b; }
      if (at < len) seg(side, at, len);
      for (const [a, b] of gaps) {
        if (side === 'top') { R(r.x + a, r.y + 1, b - a, 4, '#c8a46a'); R(r.x + a + 1, r.y + 2, b - a - 2, 2, '#d9b77a'); R(r.x + a - 1, r.y - 3, 1, 9, '#3a3c56'); R(r.x + b, r.y - 3, 1, 9, '#3a3c56'); }
      }
    }
  }

  // plants: bush, snake plant, monstera
  for (const [x, y, kind] of plants) {
    R(x - 3, y - 4, 6, 4, '#c97b4a'); R(x - 3, y - 4, 6, 1, '#dd9363'); R(x - 2, y, 4, 1, '#0000002a');
    if (kind === 0) { R(x - 5, y - 12, 10, 8, '#3fa34d'); R(x - 3, y - 14, 6, 3, '#5cc56a'); R(x - 4, y - 8, 3, 2, '#2e7d32'); R(x + 1, y - 10, 3, 2, '#2e7d32'); R(x - 2, y - 13, 2, 1, '#8fe09a'); }
    if (kind === 1) { for (let i = -3; i <= 3; i += 2) { R(x + i, y - 14 + Math.abs(i), 1, 10 - Math.abs(i), '#3f8f4a'); R(x + i, y - 14 + Math.abs(i), 1, 2, '#9bd36a'); } }
    if (kind === 2) { R(x - 6, y - 11, 5, 5, '#2f9e4f'); R(x + 1, y - 13, 5, 6, '#3fa34d'); R(x - 2, y - 15, 4, 5, '#4cb85c'); R(x - 4, y - 9, 1, 1, '#eef'); R(x + 3, y - 11, 1, 1, '#eef'); R(x - 1, y - 7, 1, 3, '#2e7d32'); }
  }
}

// The east and south wings, the garden and the trees outside. Drawn in code
// like everything else; coordinates match rooms.go on the server.
function bakeWings(g, R, shadow, checker, couch) {
  const ellipse = (x, y, rx, ry, c) => { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill(); };
  const chair = (x, y, c = '#3b4252') => { R(x - 4, y, 8, 6, c); R(x - 3, y + 1, 6, 2, '#ffffff22'); };
  const shelf = (x, y, w) => {
    shadow(x, y, w, 12); R(x, y, w, 12, '#8a5a3a'); R(x, y, w, 1, '#a8704a'); R(x, y + 6, w, 1, '#6e4630');
    const cols = ['#e0697a', '#6b8ff0', '#58b38a', '#f2b544', '#9a72d8', '#4fb6c9', '#ef8a4a', '#d9d2c3'];
    for (let i = 0; i * 4 + 3 < w; i++) { R(x + 2 + i * 4, y + 1, 3, 5, cols[(i * 3 + x) % cols.length]); R(x + 2 + i * 4, y + 7, 3, 4, cols[(i * 5 + x + 1) % cols.length]); }
  };
  const tree = (x, y, big) => {
    const r = big ? 12 : 8;
    ellipse(x, y + 2, r, r * 0.4, '#00000026');
    R(x - 2, y - 6, 4, 8, '#7a5236');
    ellipse(x, y - r - 4, r, r, '#3f8f4a'); ellipse(x - r * 0.4, y - r - 7, r * 0.6, r * 0.6, '#4fa75a'); ellipse(x + r * 0.35, y - r - 2, r * 0.5, r * 0.5, '#357d40');
    R(x - 3, y - r * 2 - 1, 3, 2, '#7cc786');
  };
  const pine = (x, y) => { ellipse(x, y + 1, 7, 2.5, '#00000026'); R(x - 1, y - 4, 3, 5, '#6b4630'); for (let i = 0; i < 3; i++) { g.fillStyle = ['#2f6f3a', '#3a8045', '#46924f'][i]; g.beginPath(); g.moveTo(x, y - 22 + i * 5); g.lineTo(x - 8 + i, y - 6 + i * 2 - 4); g.lineTo(x + 8 - i, y - 6 + i * 2 - 4); g.fill(); } };
  const bench = (x, y, w) => { shadow(x, y, w, 6); R(x, y, w, 6, '#a8703f'); R(x, y, w, 2, '#c48c59'); R(x + 2, y + 6, 2, 2, '#5a3a22'); R(x + w - 4, y + 6, 2, 2, '#5a3a22'); };
  const flowers = (x, y, n, seed) => { const fr = rng(seed); for (let i = 0; i < n; i++) { const fx = x + Math.floor(fr() * 24), fy = y + Math.floor(fr() * 10); R(fx, fy + 1, 1, 2, '#3f8f4a'); R(fx, fy, 1, 1, ['#ff8bd0', '#ffd25e', '#ffffff', '#b59bff'][i % 4]); } };

  // --- east wing: media room
  checker(510, 156, 180, 102, '#c9b8d8', '#c1b0d0', '#a593b8', '#ddd0ea');
  R(570, 150, 60, 10, '#2d3140'); R(571, 151, 58, 7, '#3b5a8f'); R(574, 153, 20, 1, '#9fd3f5'); R(574, 155, 30, 1, '#f2b544'); R(610, 153, 14, 4, '#58b38a');
  for (let i = 0; i < 6; i++) { chair(550 + i * 20, 180); chair(550 + i * 20, 214); }
  shadow(540, 188, 120, 24); R(540, 188, 120, 24, '#efe9de'); R(540, 188, 120, 3, '#ffffff'); R(540, 210, 120, 2, '#c9c0b0');
  for (let i = 0; i < 4; i++) { R(552 + i * 28, 194, 9, 6, '#cfd3dc'); R(553 + i * 28, 195, 7, 4, ['#6b8ff0', '#58b38a', '#e0697a', '#9a72d8'][i]); }
  R(598, 201, 4, 4, '#4caf50'); R(616, 202, 3, 3, '#bfe8ff');
  // focus booths: a small desk, chair and lamp each
  for (const bx of [714, 774, 834]) {
    checker(bx + 4, 156, 46, 50, '#c7d6cf', '#bfcec7', '#a3b8ae');
    shadow(bx + 8, 162, 38, 10); R(bx + 8, 162, 38, 10, '#f5f4f8'); R(bx + 8, 170, 38, 2, '#c9cad6');
    R(bx + 20, 162, 9, 6, '#2d3140'); R(bx + 21, 163, 7, 4, '#3b4763'); R(bx + 38, 160, 1, 6, '#555'); R(bx + 36, 159, 5, 2, '#f2d27a');
    chair(bx + 25, 176);
  }
  // printer corner
  R(716, 226, 18, 12, '#d8dde5'); R(716, 226, 18, 3, '#eef1f5'); R(719, 230, 12, 2, '#3b4252'); R(720, 222, 10, 4, '#ffffff'); shadow(716, 226, 18, 12);

  // --- south wing: town hall
  checker(18, 318, 258, 120, '#b65f63', '#ad575b', '#8c4146', '#cf7a7e');
  R(24, 318, 246, 26, '#a8703f'); R(24, 318, 246, 3, '#c48c59'); R(24, 343, 246, 2, '#7a4f2c'); // stage
  R(100, 312, 90, 10, '#2d3140'); R(101, 313, 88, 8, '#3b5a8f'); R(106, 315, 34, 1, '#9fd3f5'); R(106, 317, 50, 1, '#f2b544'); R(160, 315, 22, 4, '#58b38a');
  R(140, 330, 10, 10, '#5a3a22'); R(141, 330, 8, 2, '#7a5236'); R(144, 326, 2, 4, '#888'); // podium + mic
  for (const ry of [372, 396, 420]) for (let i = 0; i < 5; i++) { chair(38 + i * 20, ry, '#4a3a6a'); chair(170 + i * 21, ry, '#4a3a6a'); }
  // library
  checker(18, 462, 258, 68, '#c9b99a', '#c1b192', '#a39274', '#ddd0b5');
  shelf(20, 464, 104); shelf(170, 464, 104);
  for (const tx of [40, 214]) { shadow(tx, 498, 40, 14); R(tx, 498, 40, 14, '#b07a4a'); R(tx, 498, 40, 3, '#c48c59'); R(tx + 6, 502, 8, 5, '#f8f8f8'); R(tx + 26, 501, 6, 6, '#e0697a'); chair(tx + 10, 514, '#6b4f3a'); chair(tx + 30, 514, '#6b4f3a'); }
  R(140, 494, 14, 12, '#8a5a6a'); R(141, 495, 12, 5, '#a8708a'); // armchair
  // central couches
  checker(310, 340, 252, 176, '#8fb3c9', '#87abc1', '#6f93ab', '#a9c9dc');
  shelf(320, 330, 40); shelf(512, 330, 40);
  couch(380, 356, 92, true); couch(380, 446, 92, false);
  shadow(392, 398, 64, 20); R(392, 398, 64, 20, '#c98d58'); R(393, 399, 62, 4, '#dba26c'); R(392, 417, 64, 1, '#a8703f');
  R(400, 404, 4, 4, '#ffffff'); R(420, 403, 12, 8, '#9fd3f5'); R(421, 404, 10, 6, '#6b8ff0'); R(440, 405, 5, 5, '#e0697a'); R(441, 404, 3, 1, '#4caf50');
  ellipse(360, 412, 8, 6, '#4a86c8'); ellipse(360, 411, 7, 5, '#5aa0e6'); ellipse(492, 412, 8, 6, '#c85584'); ellipse(492, 411, 7, 5, '#e66a9a');
  ellipse(436, 486, 10, 6, '#e6c34a'); ellipse(436, 485, 9, 5, '#f2d76a'); // pouf
  // café: counter, coffee machine, fridge, round tables
  shadow(612, 312, 160, 14); R(612, 312, 160, 14, '#d8d2c6'); R(612, 312, 160, 3, '#efe9de'); R(612, 324, 160, 2, '#b9b2a4');
  R(620, 302, 12, 12, '#3a3a44'); R(621, 303, 10, 4, '#4b4b58'); R(626, 305, 2, 1, '#ff6b6b'); R(623, 310, 5, 2, '#7a4a2a');
  for (let i = 0; i < 6; i++) R(640 + i * 6, 314, 3, 4, ['#ffffff', '#f2b544', '#6b8ff0'][i % 3]);
  R(700, 306, 30, 8, '#e8d9b8'); for (let i = 0; i < 5; i++) ellipse(706 + i * 5, 309, 2, 2, ['#c98d58', '#e0697a', '#f2d27a'][i % 3]); // pastries
  R(800, 308, 22, 18, '#dfe6ec'); R(800, 308, 22, 1, '#f4f8fb'); R(819, 312, 1, 10, '#9aa5b1');
  for (const tx of [650, 720, 790, 860]) { chair(tx - 14, 366, '#6b4f3a'); chair(tx + 14, 366, '#6b4f3a'); ellipse(tx, 368, 9, 5, '#c98d58'); ellipse(tx, 367, 8, 4, '#dba26c'); R(tx - 1, 365, 3, 3, '#ffffff'); }
  // garden: grass, stone path, pond with fish, benches, trees and flowers
  for (let y = 420; y < 530; y += 8) for (let x = 598; x < 884; x += 8) R(x, y, 8, 8, ((x + y) / 8) % 2 ? '#86bd6c' : '#82b868');
  for (let y = 420; y < 456; y += 9) { R(728, y, 10, 7, '#c9c2b3'); R(742, y + 3, 9, 6, '#d6cfc0'); }
  ellipse(702, 480, 40, 21, '#8a8a8a'); ellipse(702, 480, 37, 19, '#4fa3c8'); ellipse(702, 479, 32, 15, '#5fb8dc');
  for (const [fx, fy, c] of [[690, 476, '#ff8a3d'], [712, 484, '#ffffff'], [706, 472, '#ff8a3d']]) { R(fx, fy, 4, 2, c); R(fx + 4, fy - 1, 1, 4, c); }
  for (let a = 0; a < 18; a++) R(Math.round(702 + Math.cos(a / 18 * 6.283) * 39), Math.round(480 + Math.sin(a / 18 * 6.283) * 20), 3, 2, a % 2 ? '#9b9b9b' : '#b3b3b3');
  ellipse(684, 488, 5, 3, '#3f8f4a'); ellipse(722, 474, 4, 2, '#3f8f4a'); // lily pads
  bench(796, 448, 40); bench(796, 500, 40);
  for (const [tx, ty] of [[612, 432], [872, 432], [612, 520], [872, 520]]) tree(tx, ty, false);
  flowers(630, 450, 10, 3); flowers(640, 500, 10, 4); flowers(760, 470, 8, 5); flowers(850, 470, 8, 6);
  // outside: trees all round the building
  const tr = rng(11);
  for (let y = 40; y < H; y += 46) { tree(918 + Math.floor(tr() * 12), y + Math.floor(tr() * 10), tr() < 0.4); if (tr() < 0.6) pine(944, y + 24); }
  for (let x = 20; x < BW; x += 54) { if (tr() < 0.7) tree(x + Math.floor(tr() * 20), 580 + Math.floor(tr() * 16), tr() < 0.4); if (tr() < 0.5) pine(x + 30, 608); }
}

// ---------- world state ----------
const agents = new Map();
const people = new Map(); // other humans in the office
let me = null;            // the local player
let selfId = null, selectedId = null, mode = '', policy = 'owner', myOwner = null;
let owners = [];               // [{id, name}], host first
const visitors = new Map();    // repo corner: 'gh:<login>' -> visitor
let repoName = '';
const OWNER_COLORS = ['#3b2f6b', '#14606b', '#7a2f55', '#7a5a14', '#2f4f8a', '#4a6b2f', '#6b3b2f'];
function ownerColor(id) { const i = owners.findIndex((o) => o.id === id); return OWNER_COLORS[(i < 0 ? 0 : i) % OWNER_COLORS.length]; }
function canMessage(a) { return policy === 'anyone' || (myOwner && a.bot.ownerId === myOwner.id); }
// A personal link (?key=…) marks this browser as the owner of that person's agents.
if (params.get('key')) {
  // A link carrying someone else's key would make this browser send your
  // prompts to their agents, so never swap a key you have without asking.
  const had = localStorage.getItem('cw.key'), next = params.get('key').trim();
  if (!had || had === next || window.confirm('This link has a different personal key from the one this browser already uses.\n\nOnly use a link printed in your own terminal: a link someone else sends you could make your messages go to their agents.\n\nReplace your key with the one in this link?')) {
    localStorage.setItem('cw.key', next);
  }
  const q = new URLSearchParams(location.search); q.delete('key');
  history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : ''));
}
const myKey = () => localStorage.getItem('cw.key') || '';
// An invite link (?invite=…) lets this browser into a members-only office.
if (params.get('invite')) {
  localStorage.setItem('cw.invite', params.get('invite'));
  const q = new URLSearchParams(location.search); q.delete('invite');
  history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : ''));
}
const particles = [];

function makeMover(x, y, speed) { return { x, y, path: [], final: null, arrived: true, dir: 'down', walkT: 0, speed }; }
function goTo(m, x, y) {
  if (m === me) {
    const e = entryFor(x, y);
    if (e.r) { heldTarget = { x, y, r: e.r }; x = e.x; y = e.y; ui.lockedOut && ui.lockedOut(e.r.id, e.r.name); }
    m.path = findPath(m.x, m.y, x, y, shut);
  } else m.path = findPath(m.x, m.y, x, y);
  m.final = { x, y }; m.arrived = false;
}
function step(m, dt) {
  let moving = false, budget = m.speed * dt;
  while (budget > 0) {
    const t = m.path.length ? m.path[0] : (!m.arrived && m.final ? m.final : null);
    if (!t) break;
    const dx = t.x - m.x, dy = t.y - m.y, d = Math.hypot(dx, dy);
    if (Math.abs(dx) > Math.abs(dy)) m.dir = dx > 0 ? 'right' : 'left'; else if (d > 0.01) m.dir = dy > 0 ? 'down' : 'up';
    moving = true;
    if (d <= budget) { m.x = t.x; m.y = t.y; budget -= d; if (m.path.length) m.path.shift(); else { m.arrived = true; break; } }
    else { m.x += dx / d * budget; m.y += dy / d * budget; budget = 0; }
  }
  if (moving) m.walkT += dt; return moving;
}

function assignDesk(bot) {
  const order = bot.kind === 'worker' ? ['A', 'C', 'B'] : ['B', 'A', 'C'];
  for (const pod of order) { const d = desks.find((x) => x.pod === pod && !x.owner); if (d) { d.owner = bot.id; return d; } }
  return null;
}
function workSeat(a) {
  if (a.desk) return a.desk.seat;
  if (!a.hotSeat) { const couch = spots.filter((s) => s.word === 'lounging'); a.hotSeat = couch[hash(a.id) % couch.length]; }
  return a.hotSeat;
}

function newAgent(bot, entering) {
  const a = Object.assign(makeMover(DOOR.x, DOOR.y, 40), {
    id: bot.id, bot, look: agentLook(bot), desk: assignDesk(bot), mode: null, spot: null, nextIdleAt: 0,
    busyUntil: 0, toolUntil: 0, typingUntil: 0, lastEventAt: -Infinity, lastRole: '', bubble: null, bang: 0, mail: 0,
    holdUntil: 0, incoming: 0, leaving: false, pose: 'stand', faceDir: 'down',
  });
  agents.set(a.id, a);
  if (!entering) {
    const m = desiredMode(a, performance.now()); a.mode = m;
    if (m === 'idle') { const s = freeSpot(); if (s) { claim(a, s); a.x = s.x; a.y = s.y; } else { const p = workSeat(a); a.x = p.x; a.y = p.y; } a.nextIdleAt = performance.now() + 10000 + rand() * 30000; }
    else { const p = workSeat(a); a.x = p.x; a.y = p.y; }
    a.arrived = true;
  } else {
    say(a, pick(['hi all!', 'booting up!', 'reporting in', 'new here!']), 3000);
    sfx.chime();
  }
  return a;
}
function removeAgent(a) {
  if (a.desk) a.desk.owner = null;
  release(a);
  agents.delete(a.id);
  if (selectedId === a.id) select(null);
}
function freeSpot() { const free = spots.filter((s) => !s.owner); return free.length ? free[Math.floor(rand() * free.length)] : null; }
function claim(a, s) { release(a); s.owner = a.id; a.spot = s; }
function release(a) { if (a.spot && a.spot.owner === a.id) a.spot.owner = null; a.spot = null; }

const pageEpoch = Date.now() - performance.now();
function botLastAt(a) { return (a.bot.lastAt || 0) - pageEpoch; }
function desiredMode(a, now) {
  if (now < a.busyUntil) return 'work';
  switch (a.bot.state) {
    case 'active': return 'work';
    case 'waiting_input': return 'wait';
    case 'blocked': return 'blocked';
  }
  const quiet = now - Math.max(botLastAt(a), a.lastEventAt);
  return quiet > SLEEP_MS ? 'sleep' : 'idle';
}

function updateAgent(a, dt, now) {
  if (a.leaving) { step(a, dt); a.pose = 'walk'; if (a.arrived && dist(a, DOOR) < 4) removeAgent(a); return; }
  const m = desiredMode(a, now);
  if (m !== a.mode) {
    a.mode = m;
    if (m === 'idle') goIdle(a, now);
    else { release(a); const p = workSeat(a); goTo(a, p.x, p.y); }
  }
  if (m === 'idle' && a.arrived && now > a.nextIdleAt) goIdle(a, now);

  let moving = false;
  if (now < a.holdUntil) a.dir = a.faceDir; else moving = step(a, dt);

  if (moving) a.pose = 'walk';
  else if (!a.arrived || now < a.holdUntil) a.pose = 'stand';
  else if (m === 'work') { a.pose = 'type'; a.dir = 'up'; }
  else if (m === 'sleep') { a.pose = 'sleep'; a.dir = 'up'; }
  else if (m === 'wait' || m === 'blocked') { a.pose = 'stand'; a.dir = 'down'; }
  else if (a.spot) { a.pose = a.spot.pose; a.dir = a.spot.dir; }
  else { a.pose = 'stand'; a.dir = 'down'; }

  if (m === 'work' && a.arrived && now < a.toolUntil && rand() < 0.25) {
    particles.push({ x: a.x + (rand() * 8 - 4), y: a.y - 12, vx: rand() * 20 - 10, vy: -20 - rand() * 15, life: 0.5, c: pick(['#ffe066', '#ffb347', '#fff']) });
  }
  if (m === 'idle' && a.arrived && !a.bubble && rand() < dt * 0.01 && bubbleCount() < 4) say(a, pick(IDLE_LINES), 2500);
}
function goIdle(a, now) {
  if (rand() < 0.15) { release(a); const p = workSeat(a); goTo(a, p.x, p.y + 6); }
  else { const s = freeSpot(); if (s) { claim(a, s); goTo(a, s.x, s.y); } }
  a.nextIdleAt = now + 25000 + rand() * 35000;
}

const WORK_LINES = ['on it!', 'beep boop…', 'compiling…', 'almost there', 'pushing a fix', 'rebasing…', 'tests green?', 'one sec', 'ooh, neat', 'refactor time', 'brb, CI', 'ship it?', 'parsing…', 'hmm, a diff'];
const IDLE_LINES = ['recharging', 'nice day', 'stretch.exe', 'ping pong?', 'lol', 'ahh', 'good build', 'oil break', 'humming…'];
const REACT_LINES = ['oh hi!', 'got it!', 'on it!', 'ooh, a task', 'say no more', 'you got it', 'beep! yes!'];
const WAKE_LINES = ['huh?!', 'rebooting…', "i'm up!", 'wha—?'];
function say(a, text, ms = 2600) { a.bubble = { text, until: performance.now() + ms }; }
function bubbleCount() { let n = 0; const now = performance.now(); for (const a of agents.values()) if (a.bubble && a.bubble.until > now) n++; return n; }

function reactUser(a, now) {
  const wasAsleep = a.mode === 'sleep';
  a.bang = now + 2400; a.mail = now + 2400;
  a.busyUntil = now + 20000; a.lastEventAt = now;
  say(a, wasAsleep ? pick(WAKE_LINES) : pick(REACT_LINES), 2600);
  sfx.ding();
}

// ---------- repo corner: recent contributors sit at the boardroom table ----------
const GH_SKIN = ['#f6d3b3', '#e8b48f', '#c98b62', '#9b6544', '#6e4630'];
const GH_HAIR = ['#2b2233', '#5a3a28', '#a0522d', '#e8c35a', '#c04a3a', '#6b6f7a', '#3d5fa8'];
const GH_SHIRT = ['#e0697a', '#6b8ff0', '#58b38a', '#f2b544', '#9a72d8', '#4fb6c9', '#ef8a4a', '#d9d2c3'];
function visitorLook(login, bot) {
  if (bot) return { ...PLAYER_LOOKS.robot, key: 'gh-bot' };
  const r = rng(hash(login) || 3), p = (a) => a[Math.floor(r() * a.length)];
  return { key: 'gh-' + hash(login), type: 'human', skin: p(GH_SKIN), hair: p(GH_HAIR), style: Math.floor(r() * 4), shirt: p(GH_SHIRT), pants: '#3b4256', shoes: '#2b2233' };
}
// GitHub logins of people in the office (signed in), so someone who is here
// in person isn't also drawn as a repo visitor: their activity shows over
// their own character instead.
let presentLogins = new Set(), lastRepo = null;
const seenActions = new Map(); // login -> last action time shown over a present person
function personByLogin(login) {
  const l = login.toLowerCase();
  if (me && myLogin && myLogin.toLowerCase() === l) return me;
  for (const p of people.values()) if (p.login && p.login.toLowerCase() === l) return p;
  return null;
}
let myLogin = '';
function setRepo(repo) {
  if (!repo) return;
  lastRepo = repo;
  repoName = repo.name || '';
  const rr = roomById('repo'); if (rr) rr.label = 'repo · ' + (repoName.split('/')[1] || repoName);
  const all = repo.actors || [];
  for (const gh of all) {
    const p = presentLogins.has(gh.login.toLowerCase()) && personByLogin(gh.login);
    if (!p) continue;
    if (seenActions.has(gh.login) && seenActions.get(gh.login) !== gh.at && !firstRepo) p.bubble = { text: clipText(gh.action, 26), until: performance.now() + 5000 };
    seenActions.set(gh.login, gh.at);
  }
  const list = all.filter((gh) => !presentLogins.has(gh.login.toLowerCase())).slice(0, boardSeats.length);
  const keep = new Set(list.map((a) => 'gh:' + a.login));
  for (const [id, v] of visitors) if (!keep.has(id) && !v.leaving) { v.leaving = true; v.seat = null; goTo(v, DOOR.x, DOOR.y); }
  const taken = new Set([...visitors.values()].filter((v) => v.seat).map((v) => v.seat));
  list.forEach((gh) => {
    const id = 'gh:' + gh.login;
    let v = visitors.get(id);
    if (v) { const fresh = v.gh.at !== gh.at; v.gh = gh; if (fresh && !firstRepo) { v.bubble = { text: clipText(gh.action, 22), until: performance.now() + 4000 }; } return; }
    const seat = boardSeats.find((s) => !taken.has(s)); if (!seat) return;
    taken.add(seat);
    v = Object.assign(makeMover(firstRepo ? seat.x : DOOR.x, firstRepo ? seat.y : DOOR.y, 38), { id, gh, look: visitorLook(gh.login, gh.bot), seat, pose: 'sit', leaving: false, bubble: null });
    if (!firstRepo) { goTo(v, seat.x, seat.y); v.bubble = { text: clipText(gh.action, 22), until: performance.now() + 4000 }; }
    visitors.set(id, v);
  });
  firstRepo = false;
  publishVisitors();
}
let firstRepo = true, nextVisitorChat = 0;
function updateVisitor(v, dt, now) {
  const moving = step(v, dt);
  if (v.leaving && v.arrived && dist(v, DOOR) < 4) { visitors.delete(v.id); if (selectedId === v.id) select(null); publishVisitors(); return; }
  v.pose = moving ? 'walk' : v.arrived && v.seat ? 'sit' : 'stand';
  if (!moving && v.seat) v.dir = v.seat.dir;
}

// ---------- people ----------
function homeSpot() {
  for (let i = 0; i < 20; i++) {
    const x = 225 + rand() * 32, y = 96 + rand() * 20;
    if (!isBlocked(x, y)) return { x, y };
  }
  return { x: 241, y: 108 };
}
function newPerson(p) {
  const look = lookOf(p.look);
  const x = p.x || DOOR.x, y = p.y || DOOR.y;
  return { id: p.id, name: p.name, look, x, y, tx: x, ty: y, dir: p.dir || 'down', walkT: 0, pose: 'stand', bubble: null, emote: null, pendingVisit: null, status: p.status || 'active', room: p.room || '', pingUntil: 0, desk: p.desk ?? -1, mic: !!p.mic, cam: !!p.cam, screen: !!p.screen };
}
function reconcilePeople(list) {
  const seen = new Set();
  for (const p of list) {
    if (p.id === selfId) continue;
    seen.add(p.id);
    const cur = people.get(p.id);
    if (!cur) { people.set(p.id, Object.assign(newPerson(p), { login: p.login || '', hand: p.hand || 0, muted: !!p.muted, admin: !!p.admin, spot: !!p.spot })); }
    else { cur.login = p.login || ''; cur.hand = p.hand || 0; cur.muted = !!p.muted; cur.admin = !!p.admin; cur.spot = !!p.spot; cur.name = p.name; cur.look = lookOf(p.look); cur.status = p.status || 'active'; cur.room = p.room || ''; cur.desk = p.desk ?? -1; cur.mic = !!p.mic; cur.cam = !!p.cam; cur.screen = !!p.screen; }
  }
  for (const id of [...people.keys()]) if (!seen.has(id)) people.delete(id);
  const mine = list.find((p) => p.id === selfId);
  myLogin = (mine && mine.login) || '';
  // the office may have given us "name 2" (someone else has that name): show what everyone sees
  if (mine && me && mine.name && mine.name !== me.name) { me.name = mine.name; publishMe(); }
  if (mine) { myHand = mine.hand || 0; mySpot = !!mine.spot; const k = [myHand, !!mine.muted, !!mine.admin, mySpot].join(); if (k !== lastMineKey) { lastMineKey = k; ui.setMine && ui.setMine({ hand: myHand, muted: !!mine.muted, admin: !!mine.admin, spot: mySpot }); } }
  const logins = new Set(list.filter((p) => p.login).map((p) => p.login.toLowerCase()));
  if ([...logins].join() !== [...presentLogins].join()) { presentLogins = logins; if (lastRepo) setRepo(lastRepo); }
  if (mine) {
    myRoom = mine.room || '';
    myDesk = mine.desk ?? -1;
    if (wantDesk && me) { // the server put us at our desk: jump there
      wantDesk = false;
      if (myDesk >= 0) { me.x = mine.x; me.y = mine.y; me.path = []; me.final = null; me.arrived = true; me.dir = 'up'; camReady = false; }
    }
  }
  publishPeople(); publishMe();
}
function updateOther(p, dt, now) {
  const dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy);
  if (d > 60) { p.x = p.tx; p.y = p.ty; }
  else if (d > 0.4) { const s = Math.min(d, Math.max(PLAYER_SPEED, d * 6) * dt); p.x += dx / d * s; p.y += dy / d * s; p.walkT += dt; p.pose = 'walk'; }
  else p.pose = 'stand';
  const v = p.pendingVisit;
  if (v) {
    const a = agents.get(v.agentId);
    if (!a) p.pendingVisit = null;
    else if (dist(p, a) < 18 || now - v.t > 15000) {
      p.pendingVisit = null; p.bubble = { text: v.clip, until: now + 4200 };
      a.faceDir = a.x > p.x ? 'left' : 'right'; a.holdUntil = now + 2600; a.incoming = Math.max(0, a.incoming - 1);
      setTimeout(() => reactUser(a, performance.now()), 500);
    }
  }
}

// local player: keyboard, click-to-walk, or the walk-over when you send
const keys = new Set();
let lastSent = { x: -1, y: -1, dir: '', t: 0 };
function startVisit(a, clip) {
  const now = performance.now();
  me.visit = { agentId: a.id, clip, phase: 'going', repathAt: 0, result: null, t: now };
  a.incoming++; a.holdUntil = now + 60000; a.faceDir = 'down';
  if (a.mode === 'sleep') { a.bang = now + 1500; say(a, pick(WAKE_LINES), 2000); a.busyUntil = now + 20000; a.lastEventAt = now; }
  return me.visit;
}
// ---------- blocking (this browser only) ----------
// Blocked people: no chat from them, no bubbles, no calls. By GitHub login
// when they have one, else by name.
let blockList = [];
const lower = (s) => (s || '').toLowerCase();
function isBlocked2(p) { return blockList.some((b) => (b.login && p.login ? lower(b.login) === lower(p.login) : lower(b.name) === lower(p.name))); }
function isBlockedName(name) { return blockList.some((b) => lower(b.name) === lower(name)); }
let amAdmin = false, myHand = 0, mySpot = false, lastMineKey = '';

// ---------- following someone ----------
let followId = null, followRepathAt = 0;
function setFollow(id) {
  const next = id && people.has(id) ? id : null;
  if (next === followId) return;
  followId = next;
  ui.setFollowing && ui.setFollowing(followId, followId ? people.get(followId).name : '');
}
// a walk you chose replaces following and any walk a locked door stopped
function userWalk() { setFollow(null); heldTarget = null; }
function updateFollow(now) {
  const p = followId && people.get(followId);
  if (!p) { if (followId) setFollow(null); return; }
  if (now < followRepathAt) return;
  followRepathAt = now + 350;
  if (dist(me, p) < 18) { if (!me.arrived) { me.path = []; me.final = null; me.arrived = true; } return; }
  const target = { x: p.x + (me.x < p.x ? -12 : 12), y: p.y + 2 };
  if (!me.final || dist(me.final, target) > 8) goTo(me, target.x, target.y);
}

// joystick on touch screens: a direction, each axis -1..1
let stick = { x: 0, y: 0 };

function updateMe(dt, now) {
  let kx = 0, ky = 0;
  if (keys.has('arrowleft') || keys.has('a')) kx -= 1;
  if (keys.has('arrowright') || keys.has('d')) kx += 1;
  if (keys.has('arrowup') || keys.has('w')) ky -= 1;
  if (keys.has('arrowdown') || keys.has('s')) ky += 1;
  let speedK = 1;
  if (!kx && !ky && (stick.x || stick.y)) { // the joystick steers like the keys; a small push walks slower
    kx = stick.x; ky = stick.y; speedK = Math.min(1, Math.hypot(kx, ky));
  }
  const gr = (roomAt(me.x, me.y) || {}).id || '';
  if (gr !== myGeoRoom) { myGeoRoom = gr; refreshShut(); }
  let moving = false;
  if (kx || ky) {
    // keyboard wins: cancel click-walks (a visit in progress keeps its target but you steer)
    me.path = []; me.final = null; me.arrived = true; heldTarget = null;
    if (followId) setFollow(null);
    if (me.visit && me.visit.phase === 'going') cancelVisit('you walked off');
    const len = Math.hypot(kx, ky), sx = kx / len * PLAYER_SPEED * speedK * dt, sy = ky / len * PLAYER_SPEED * speedK * dt;
    if (!meBlocked(me.x + sx, me.y)) me.x += sx;
    if (!meBlocked(me.x, me.y + sy)) me.y += sy;
    me.x = Math.max(4, Math.min(BW - 4, me.x)); me.y = Math.max(33, Math.min(BH - 4, me.y));
    me.dir = Math.abs(kx) > Math.abs(ky) ? (kx > 0 ? 'right' : 'left') : (ky > 0 ? 'down' : 'up');
    me.walkT += dt; moving = true;
  } else {
    const v = me.visit;
    if (v && v.phase === 'going') {
      const a = agents.get(v.agentId);
      if (!a) { cancelVisit('they left the office'); }
      else {
        const target = { x: a.x + (me.x < a.x ? -10 : 10), y: a.y + 1 };
        if (now > v.repathAt && (!me.final || dist(me.final, target) > 6)) { goTo(me, target.x, target.y); v.repathAt = now + 300; }
        if (dist(me, a) < 14) {
          v.phase = 'talking'; v.t = now; me.path = []; me.arrived = true;
          me.dir = a.x > me.x ? 'right' : 'left';
          a.faceDir = a.x > me.x ? 'left' : 'right'; a.holdUntil = now + 2600; a.incoming = Math.max(0, a.incoming - 1);
          me.bubble = { text: v.clip, until: now + 4200 };
          sfx.talk();
          setTimeout(() => reactUser(a, performance.now()), 500);
          statusAfter(v);
        }
      }
    } else if (v && v.phase === 'talking' && now - v.t > 4600) me.visit = null;
    else if (followId) updateFollow(now);
    moving = step(me, dt);
  }
  me.pose = moving ? 'walk' : 'stand';
  if (moving) sfx.step();
  // tell everyone where we are (~12/s while moving, plus a final update)
  const changed = Math.abs(me.x - lastSent.x) > 0.5 || Math.abs(me.y - lastSent.y) > 0.5 || me.dir !== lastSent.dir;
  if (changed && now - lastSent.t > 80 && ws && ws.readyState === 1) {
    ws.send(JSON.stringify({ type: 'move', x: Math.round(me.x * 10) / 10, y: Math.round(me.y * 10) / 10, dir: me.dir }));
    lastSent = { x: me.x, y: me.y, dir: me.dir, t: now };
  }
}
function cancelVisit(why) {
  const v = me.visit; if (!v) return;
  const a = agents.get(v.agentId);
  if (a) { a.incoming = Math.max(0, a.incoming - 1); a.holdUntil = 0; }
  me.visit = null;
  if (!v.result) setStatus('sent · ' + why);
}

// ---------- server ----------
let ws = null, retry = 500;
function connect() {
  ws = new WebSocket(backend ? backend.replace(/^http/, 'ws') + '/ws' : (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  ws.onmessage = (e) => { try { handle(JSON.parse(e.data)); } catch (err) { console.error(err); } };
  ws.onopen = () => { retry = 500; ui.setConnected(true); if (me) sendJoin(); };
  ws.onclose = () => { ui.setConnected(false); if (!stopped) setTimeout(connect, retry); retry = Math.min(retry * 2, 8000); };
}
// A members-only office says "gated" instead of hello. Try the invite link or
// personal link this browser has once (that sets a pass cookie), else show the door.
let triedEnter = false;
async function gated(msg) {
  if (ws) { ws.onclose = null; ws.close(); }
  const invite = localStorage.getItem('cw.invite') || '', key = myKey();
  let badInvite = false;
  if (!triedEnter && (invite || key)) {
    triedEnter = true;
    try {
      const r = await fetch((backend || '') + '/api/enter', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ invite, key }) });
      if (r.ok) { connect(); return; }
      if (invite) { localStorage.removeItem('cw.invite'); badInvite = true; } // an old link: don't keep trying it
    } catch { /* offline: show the door, Try again reloads */ }
  }
  stopped = true;
  ui.setConnected(false);
  ui.gated && ui.gated(!!msg.signIn, badInvite);
}
let wantDesk = true; // the first join of this page starts you at your desk
function sendJoin() { if (ws && ws.readyState === 1 && me) ws.send(JSON.stringify({ type: 'join', name: me.name, look: me.lookName, x: me.x, y: me.y, key: myKey(), status: myStatus, desk: wantDesk })); }

let firstHello = true, myDesk = -1, iceServers = null;
function handle(msg) {
  const now = performance.now();
  switch (msg.type) {
    case 'hello':
      triedEnter = false;
      ui.setMembersOnly && ui.setMembersOnly(!!msg.membersOnly);
      selfId = msg.self; mode = msg.mode || 'live'; policy = msg.policy || 'owner';
      applyRooms(msg.rooms);
      applyLocks(msg.locks);
      applyDesks(msg.desks);
      applyMap(msg.map);
      if (msg.ice) iceServers = msg.ice;
      setOwners(msg.owners || []);
      setRepo(msg.repo);
      if (me) me.id = selfId;
      ui.setMode(mode, policy);
      ui.setRooms(ROOMS.map((r) => ({ id: r.id, name: r.name, lockable: !!r.lockable })));
      reconcileBots(msg.bots || [], !firstHello);
      // who is here and the chat come in 'state', once our join is let in
      if (msg.people) reconcilePeople(msg.people);
      if (msg.chat) ui.chatHistory(msg.chat);
      publishMe(); publishAgents();
      if (!me) ui.needJoin();
      firstHello = false;
      break;
    case 'state': // after our first join on this connection
      if (msg.ice) iceServers = msg.ice;
      if (msg.owners) setOwners(msg.owners);
      if (msg.bots) reconcileBots(msg.bots, true);
      reconcilePeople(msg.people || []);
      ui.chatHistory(msg.chat || []);
      publishMe(); publishAgents(); publishNearby();
      break;
    case 'roster': if (msg.owners) setOwners(msg.owners); reconcileBots(msg.bots || [], true); break;
    case 'you':
      myOwner = msg.owner || null; ui.setMyOwner(myOwner); setOwners(owners); publishAgents();
      amAdmin = !!msg.admin; if (!amAdmin && edit.on) setEditor(false);
      ui.setAdmin && ui.setAdmin(amAdmin);
      if (mediaState.mic || mediaState.cam || mediaState.screen) setMedia(mediaState.mic, mediaState.cam, mediaState.screen); // after a reconnect the server starts with everything off
      break;
    case 'repo': setRepo(msg.repo); break;
    case 'people': reconcilePeople(msg.people || []); publishNearby(); break;
    case 'chat': if (msg.msg) onChat(msg.msg); break;
    case 'room': onRoom(msg); break;
    case 'wave': onWave(msg); break;
    case 'locks': applyLocks(msg.locks); break;
    case 'map': applyMap(msg.objects); break;
    // the office started us somewhere else (we asked for a spot we can't start at)
    case 'place': if (me && Number.isFinite(msg.x) && Number.isFinite(msg.y)) { me.x = msg.x; me.y = msg.y; me.path = []; me.final = null; me.arrived = true; camReady = false; } break;
    case 'timer': if (msg.room === myRoom) ui.setTimer && ui.setTimer(msg.timer || null, msg.by || ''); break;
    case 'kicked': stopped = true; if (ws) { ws.onclose = null; ws.close(); } ui.kicked && ui.kicked(msg.by || '', msg.minutes || 10); break;
    case 'muted': ui.muted && ui.muted(!!msg.on, msg.by || ''); break;
    case 'chatDeleted': ui.chatDeleted && ui.chatDeleted(msg.channel, msg.id); break;
    case 'announce': if (!isBlockedName(msg.name)) ui.announce && ui.announce(msg.name || '', msg.text || ''); break;
    case 'modNote': ui.modNote && ui.modNote(msg.text || ''); break;
    case 'gated': gated(msg); break;
    case 'membersOnly': ui.setMembersOnly && ui.setMembersOnly(!!msg.on); break;
    case 'access': ui.setAccess && ui.setAccess({ membersOnly: !!msg.membersOnly, invite: msg.invite || '', members: msg.members || [], signIn: !!msg.signIn }); break;
    case 'spotlit': ui.spotlit && ui.spotlit(!!msg.on, msg.by || ''); break;
    case 'knock': ui.knock && ui.knock(msg.from, msg.name, msg.room); break;
    case 'admitted': ui.admitted && ui.admitted(msg.room, msg.name, (roomById(msg.room) || {}).name || 'the room'); break;
    case 'lockedBy': ui.lockedBy && ui.lockedBy(msg.name, msg.on); break;
    case 'summon': ui.summoned && ui.summoned(msg.from, msg.name); break;
    case 'chatError': ui.chatError(msg.error || 'not sent'); break;
    case 'rtc': ui.rtc && ui.rtc(msg.from, msg.data); break;
    case 'reaction': ui.reaction && ui.reaction(msg.channel, msg.id, msg.reactions || null); break;
    case 'pos': {
      if (msg.id === selfId) break;
      const p = people.get(msg.id); if (!p) break;
      p.tx = msg.x; p.ty = msg.y; p.dir = msg.dir || p.dir;
      break;
    }
    case 'emote': {
      const p = msg.id === selfId ? me : people.get(msg.id);
      if (p) { p.emote = { e: msg.emote, until: now + 2600 }; if (p !== me && !isBlocked2(p)) sfx.pop(); if (p === me || !isBlocked2(p)) ui.emote && ui.emote(msg.id, msg.emote); }
      break;
    }
    case 'visit': {
      if (msg.personId === selfId) break;
      const a = agents.get(msg.botId); if (!a) break;
      const p = people.get(msg.personId);
      if (p) { p.pendingVisit = { agentId: a.id, clip: msg.clip || '…', t: now }; a.incoming++; }
      else reactUser(a, now);
      break;
    }
    case 'activity': {
      const a = agents.get(msg.botId); if (!a) break;
      a.lastEventAt = now; a.lastRole = msg.role || a.lastRole; a.busyUntil = now + 25000;
      const roles = msg.roles || [];
      if (roles.includes('user') && a.incoming === 0 && now - a.bang > 6000) reactUser(a, now);
      if (roles.includes('tool')) { a.toolUntil = now + 3200; if (a.arrived) sfx.clack(); }
      if (roles.includes('assistant')) { a.typingUntil = now + 2500; if (!a.bubble && rand() < 0.3 && bubbleCount() < 6) { say(a, pick(WORK_LINES)); if (rand() < 0.3) sfx.beep(); } }
      break;
    }
  }
}
function reconcileBots(list, entering) {
  const seen = new Set();
  for (const b of list) {
    seen.add(b.id);
    const a = agents.get(b.id);
    if (a) { a.bot = b; if (a.leaving) { a.leaving = false; a.mode = null; } }
    else newAgent(b, entering);
  }
  for (const a of agents.values()) if (!seen.has(a.id) && !a.leaving) {
    a.leaving = true; release(a); goTo(a, DOOR.x, DOOR.y); say(a, pick(['bye!', 'shutting down', 'cya!']), 2000); sfx.bye();
    if (selectedId === a.id) select(null);
  }
  publishAgents();
}

// ---------- selection, prompts, input (UI lives in React; this is the world side) ----------
const STATUS_COLOR = { active: '#3fdc6a', busy: '#ff5c5c', focus: '#a78bfa', away: '#f2b544' };
let myStatus = STATUS_COLOR[localStorage.getItem('cw.status')] ? localStorage.getItem('cw.status') : 'active';
let autoAway = false;

function select(id) { selectedId = id || null; ui.setSelected(selectedId); publishAgents(); }
function goalWord(a, now) {
  if (a.leaving) return 'heading out';
  if (now < a.holdUntil) return 'listening';
  if (!a.arrived) return a.mode === 'idle' ? 'wandering' : 'walking to desk';
  switch (a.mode) {
    case 'work': return now < a.toolUntil ? 'building' : now < a.typingUntil ? 'writing' : a.bot.kind === 'orchestrator' ? 'orchestrating' : 'coding';
    case 'wait': return 'needs you';
    case 'blocked': return 'blocked';
    case 'sleep': return 'sleeping';
    default: return a.spot ? a.spot.word : 'stretching';
  }
}
function setStatus(text, err = false) { ui.promptStatus(text, err); }
function statusAfter(v) {
  if (!v.result) setStatus('said it');
  else if (v.result.ok) setStatus('said it · delivered');
  else setStatus('said it · not delivered: ' + v.result.err, true);
}
// sendPrompt: walk over right away, POST in the background; a failure never undoes the walk.
function sendPrompt(text) {
  text = (text || '').trim();
  const a = selectedId && agents.get(selectedId);
  if (!text || !a || !me || !canMessage(a)) return false;
  setStatus('on my way');
  sfx.blip();
  const v = startVisit(a, clipText(text));
  const done = (err) => {
    v.result = err ? { err } : { ok: true };
    if (me.visit !== v) { setStatus(err ? 'not delivered: ' + err : 'delivered', !!err); return; }
    if (v.phase !== 'going') statusAfter(v);
  };
  fetch(backend + '/api/prompt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: a.id, name: a.bot.name, prompt: text, personId: selfId, key: myKey() }) })
    .then((r) => r.json().catch(() => ({ ok: false, error: 'HTTP ' + r.status })))
    .then((j) => done(j.ok ? null : (j.error || 'failed')))
    .catch(() => done('offline'));
  return true;
}

// canvas click → select an agent or visitor, find a person, or walk there
ctx.font = 'bold 7px monospace';
listen(cv, 'click', (e) => {
  if (edit.on) return; // the editor handles pointer events itself
  const { x: mx, y: my } = toWorld(e);
  panTarget = null; follow = true;
  let best = null;
  for (const a of agents.values()) {
    if (a.leaving) continue;
    const tw = ctx.measureText(a.bot.name).width / 2 + 8;
    const lift = tagLift(a);
    const body = Math.abs(mx - a.x) <= 7 && my >= a.y - 20 && my <= a.y + 2;
    const tag = Math.abs(mx - a.x) <= tw && my >= a.y - 31 - lift && my < a.y - 20 - lift;
    if ((body || tag) && (!best || a.y > best.y)) best = a;
  }
  for (const v of visitors.values()) {
    if (v.leaving) continue;
    const tw = ctx.measureText(v.gh.login).width / 2 + 8;
    const lift = tagLift(v);
    if ((Math.abs(mx - v.x) <= 7 && my >= v.y - 20 && my <= v.y + 2) || (Math.abs(mx - v.x) <= tw && my >= v.y - 31 - lift && my < v.y - 20 - lift)) if (!best || v.y > best.y) best = v;
  }
  if (best) { select(best.id); sfx.blip(); return; }
  for (const p of people.values()) if (Math.abs(mx - p.x) <= 7 && my >= p.y - 20 && my <= p.y + 2) { ui.flashPerson(p.id); p.pingUntil = performance.now() + 1200; sfx.blip(); return; }
  if (me && my > 31) {
    if (me.visit && me.visit.phase === 'going') cancelVisit('you walked off');
    userWalk();
    goTo(me, mx, my);
    particles.push({ x: mx, y: my, vx: 0, vy: 0, life: 0.4, c: '#f2b544', ring: true });
  }
});
const EMOTES = { 1: 'wave', 2: 'heart', 3: 'coffee', 4: 'party', 5: 'clap', 6: 'thumbs', 7: 'laugh', 8: 'wow' };
const typingNow = () => { const a = document.activeElement; return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable); };
listen(window, 'keydown', (e) => {
  if (!typingNow() && editKey(e)) { e.preventDefault(); return; }
  if (e.key === 'Escape') { if (typingNow()) document.activeElement.blur(); else select(null); return; }
  if (typingNow() || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'w', 'a', 's', 'd'].includes(k)) { keys.add(k); e.preventDefault(); }
  if (k === 'm') setMuted(!muted);
  if (k === '=' || k === '+') setZoom(1);
  if (k === '-' || k === '_') setZoom(-1);
  if (keys.size) { panTarget = null; follow = true; }
  if (EMOTES[k]) emote(EMOTES[k]);
});
listen(window, 'keyup', (e) => keys.delete(e.key.toLowerCase()));
listen(window, 'blur', () => keys.clear());

function emote(name) { if (me && ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'emote', emote: name })); }
function joinAs(name, lookName) {
  const look = lookOf(lookName);
  localStorage.setItem('cw.name', name); localStorage.setItem('cw.look', lookName);
  if (!me) { const h = homeSpot(); me = Object.assign(makeMover(h.x, h.y, PLAYER_SPEED), { id: selfId, visit: null, bubble: null, emote: null, pose: 'stand' }); }
  me.name = name; me.look = look; me.lookName = lookName;
  sendJoin(); publishMe(); publishAgents();
}
function setMyStatus(s, auto = false) {
  if (!STATUS_COLOR[s]) return;
  myStatus = s; autoAway = auto;
  if (!auto) localStorage.setItem('cw.status', s);
  if (ws && ws.readyState === 1 && me) ws.send(JSON.stringify({ type: 'status', status: s }));
  publishMe(); publishNearby();
}
let awayTimer = null;
listen(document, 'visibilitychange', () => { // away after 5 minutes in another tab, back when you return
  clearTimeout(awayTimer);
  if (document.hidden) awayTimer = setTimeout(() => { if (myStatus === 'active') setMyStatus('away', true); }, 5 * 60 * 1000);
  else if (autoAway) setMyStatus('active');
});
function walkToRoom(id) {
  const r = roomById(id); if (!me || !r) return;
  if (me.visit && me.visit.phase === 'going') cancelVisit('you walked off');
  const d = r.doors[0], inside = d.side === 'top' ? { x: r.x + d.at + d.w / 2, y: r.y + 16 } : { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  userWalk();
  goTo(me, inside.x, inside.y);
}
function locate(id, walk) {
  const p = people.get(id); if (!p) return;
  p.pingUntil = performance.now() + 2400;
  if (walk && me) { if (me.visit && me.visit.phase === 'going') cancelVisit('you walked off'); userWalk(); goTo(me, p.x + (me.x < p.x ? -12 : 12), p.y); }
}
function wave(id) { if (me && ws && ws.readyState === 1 && people.has(id)) { ws.send(JSON.stringify({ type: 'wave', to: id })); return true; } return false; }
function send(msg) { if (!me || !ws || ws.readyState !== 1) return false; ws.send(JSON.stringify(msg)); return true; }
// summon: ask someone to come over (they choose whether to walk)
function summon(id) { return people.has(id) && send({ type: 'summon', to: id }); }
function followPerson(id) {
  if (!me) return;
  if (id && me.visit && me.visit.phase === 'going') cancelVisit('you walked off');
  setFollow(id); followRepathAt = 0;
}
function sendChat(channel, to, text) {
  text = (text || '').trim();
  if (!text || !me || !ws || ws.readyState !== 1) return false;
  const msg = { type: 'chat', text, channel };
  if (channel === 'dm') msg.to = to;
  ws.send(JSON.stringify(msg));
  return true;
}
function react(channel, id, emoji) {
  if (!me || !ws || ws.readyState !== 1 || channel === 'dm') return false;
  ws.send(JSON.stringify({ type: 'react', channel, id, emoji }));
  return true;
}
function onChat(m) {
  if (m.channel.startsWith('room:') && m.channel !== 'room:' + myRoom) return;
  const sender = people.get(m.from);
  if (m.from !== selfId && (sender ? isBlocked2(sender) : isBlockedName(m.name))) return; // blocked: not shown, not heard
  if (m.channel !== 'dm') { // spoken out loud: a bubble over the speaker
    const p = m.from === selfId ? me : people.get(m.from);
    if (p) p.bubble = { text: clipText(m.text, 26), until: performance.now() + 5000 };
  }
  if (m.from !== selfId && myStatus !== 'focus') sfx.pop();
  ui.chat(m);
}
function onRoom(msg) {
  myRoom = msg.room || '';
  ui.setTimer && ui.setTimer(myRoom ? msg.timer || null : null, msg.timer ? msg.timer.by : '');
  if (myRoom && myStatus !== 'focus') sfx.chime();
  ui.room(myRoom, msg.chat || []);
  publishMe(); publishPeople();
}
function onWave(msg) {
  const p = people.get(msg.from); if (p) p.pingUntil = performance.now() + 2400;
  if (myStatus !== 'focus') sfx.chime();
  ui.wave(msg);
}

// ---------- publishing world state to the UI ----------
const headCache = new Map();
function headURL(look) {
  if (!look) return '';
  let u = headCache.get(look.key);
  if (!u) { const c = mk(16, 14); c.getContext('2d').drawImage(sprite(look, 'down', 'stand', 0), 0, 0, 16, 14, 0, 0, 16, 14); u = c.toDataURL(); headCache.set(look.key, u); }
  return u;
}
function fullURL(look) { const c = mk(16, 20); c.getContext('2d').drawImage(sprite(look, 'down', 'stand', 0), 0, 0); return c.toDataURL(); }
function publishMe() { ui.setMe(me ? { id: selfId, name: me.name, lookName: me.lookName, avatar: headURL(me.look), status: myStatus, room: myRoom } : null); }
let lastPeopleKey = '';
function publishPeople() {
  const list = [...people.values()].map((p) => ({ id: p.id, name: p.name, avatar: headURL(p.look), status: p.status || 'active', room: p.room || '', mic: !!p.mic, cam: !!p.cam, screen: !!p.screen, login: p.login || '', hand: p.hand || 0, muted: !!p.muted, admin: !!p.admin, spot: !!p.spot, place: placeAt(p.x, p.y) }));
  const key = JSON.stringify(list.map((p) => [p.id, p.name, p.status, p.room, p.mic, p.cam, p.screen, p.login, p.hand, p.muted, p.admin, p.place, p.avatar.length]));
  if (key === lastPeopleKey) return;
  lastPeopleKey = key;
  ui.setPeople(list);
}
function publishAgents() {
  const now = performance.now();
  ui.setAgents([...agents.values()].filter((a) => !a.leaving).map((a) => ({
    id: a.id, name: a.bot.name, task: a.bot.task, title: a.bot.title, kind: a.bot.kind, harness: a.bot.harness,
    owner: a.bot.owner || '', ownerId: a.bot.ownerId || '', ownerColor: ownerColor(a.bot.ownerId),
    mode: a.mode || 'idle', word: goalWord(a, now), role: a.lastRole || 'quiet', color: a.look.body,
    avatar: headURL(a.look), pfp: backend + '/avatars/' + encodeURIComponent(a.id), canMessage: !!(me && canMessage(a)),
  })));
}
function publishVisitors() {
  ui.setVisitors([...visitors.values()].filter((v) => !v.leaving).map((v) => ({ id: v.id, ...v.gh })));
}
function setOwners(list) { owners = list; ui.setOwners(owners.map((o) => ({ ...o, color: ownerColor(o.id) }))); }

// ---------- drawing ----------
function tagText(name) { const r = [...name]; return r.length > 14 ? r.slice(0, 13).join('') + '…' : name; }
function drawTag(x, y, text, { bg = '#22232ee0', fg = '#fff', dot = null, chip = null } = {}) {
  ctx.font = 'bold 7px monospace';
  const tw = Math.ceil(ctx.measureText(text).width), extra = dot || chip ? 5 : 0, w = tw + 6 + extra, h = 9;
  let lx = Math.round(x - w / 2); lx = Math.max(1, Math.min(W - w - 1, lx));
  const ly = Math.round(y - h);
  ctx.fillStyle = bg; rrect(ctx, lx, ly, w, h, 4); ctx.fill();
  if (dot) { ctx.fillStyle = dot; ctx.beginPath(); ctx.arc(lx + 4.5, ly + 4.5, 1.6, 0, 7); ctx.fill(); }
  if (chip) { ctx.fillStyle = chip; ctx.fillRect(lx + 3, ly + 3, 3, 3); ctx.fillStyle = '#ffffff99'; ctx.fillRect(lx + 3, ly + 3, 1, 1); }
  ctx.fillStyle = fg; ctx.textBaseline = 'middle'; ctx.fillText(text, lx + 3 + extra, ly + 5);
}
function drawBubble(x, y, text) {
  ctx.font = 'bold 8px "Trebuchet MS", "Comic Sans MS", sans-serif';
  const w = Math.ceil(ctx.measureText(text).width) + 8, h = 12;
  let bx = Math.round(x - w / 2); bx = Math.max(1, Math.min(W - w - 1, bx));
  const by = Math.round(y - h - 4);
  ctx.fillStyle = '#ffffff'; ctx.strokeStyle = INK; ctx.lineWidth = 1;
  rrect(ctx, bx + 0.5, by + 0.5, w, h, 4); ctx.fill(); ctx.stroke();
  const tx = Math.max(bx + 4, Math.min(bx + w - 6, Math.round(x)));
  ctx.beginPath(); ctx.moveTo(tx - 2, by + h); ctx.lineTo(tx, by + h + 4); ctx.lineTo(tx + 3, by + h); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(tx - 2, by + h + 0.5); ctx.lineTo(tx, by + h + 4.5); ctx.lineTo(tx + 3, by + h + 0.5); ctx.stroke();
  ctx.fillStyle = '#ffffff'; ctx.fillRect(tx - 1, by + h - 1, 4, 2);
  ctx.fillStyle = INK; ctx.textBaseline = 'middle'; ctx.fillText(text, bx + 4.5, by + 7);
}
function drawIconBang(x, y, color = '#e0484e') {
  ctx.fillStyle = '#fff'; rrect(ctx, x - 3, y - 9, 7, 9, 2); ctx.fill(); ctx.strokeStyle = INK; ctx.stroke();
  ctx.fillStyle = color; ctx.fillRect(x, y - 8, 1, 4); ctx.fillRect(x, y - 3, 1, 1);
}
function drawMail(x, y) {
  ctx.fillStyle = '#fff8e6'; ctx.fillRect(x, y, 8, 6); ctx.strokeStyle = INK; ctx.strokeRect(x + 0.5, y + 0.5, 7, 5);
  ctx.fillStyle = '#e0697a'; ctx.fillRect(x + 1, y + 1, 1, 1); ctx.fillRect(x + 6, y + 1, 1, 1); ctx.fillRect(x + 2, y + 2, 1, 1); ctx.fillRect(x + 5, y + 2, 1, 1); ctx.fillRect(x + 3, y + 3, 2, 1);
}
function drawWrench(x, y, t) {
  const o = Math.round(Math.sin(t / 120));
  ctx.fillStyle = '#c9ced8'; ctx.fillRect(x, y + o, 2, 6); ctx.fillRect(x - 1, y - 2 + o, 4, 2); ctx.fillStyle = INK; ctx.fillRect(x, y - 2 + o, 2, 1);
}
function drawZzz(x, y, t) {
  ctx.font = 'bold 7px monospace'; ctx.textBaseline = 'alphabetic';
  for (let i = 0; i < 3; i++) {
    const ph = ((t / 1400) + i / 3) % 1;
    ctx.globalAlpha = 1 - ph; ctx.fillStyle = '#9fb7ff';
    ctx.fillText(i === 2 ? 'Z' : 'z', x + 4 + ph * 6 + i, y - 18 - ph * 10);
  }
  ctx.globalAlpha = 1;
}
function drawDots(x, y, t) {
  ctx.fillStyle = '#fff'; rrect(ctx, x - 6, y - 7, 13, 7, 3); ctx.fill(); ctx.strokeStyle = INK; ctx.stroke();
  for (let i = 0; i < 3; i++) { ctx.fillStyle = Math.floor(t / 250) % 3 === i ? INK : '#9a96a8'; ctx.fillRect(x - 3 + i * 3, y - 4, 2, 2); }
}
const EMOJI_EMOTES = { clap: '👏', thumbs: '👍', laugh: '😂', wow: '😮' };
function drawHand(x, y, t) {
  const bob = Math.round(Math.sin(t / 220) * 1);
  ctx.fillStyle = '#f2b544'; rrect(ctx, x - 6, y - 11 + bob, 13, 11, 4); ctx.fill(); ctx.strokeStyle = INK; ctx.stroke();
  const P = (px, py, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(x - 6 + px, y - 11 + bob + py, w, h); };
  P(3, 4, 6, 5, '#f6d3b3'); P(3, 2, 1, 3, '#f6d3b3'); P(5, 1, 1, 4, '#f6d3b3'); P(7, 1, 1, 4, '#f6d3b3'); P(9, 5, 1, 2, '#f6d3b3');
}
function drawEmote(x, y, e, t) {
  if (EMOJI_EMOTES[e]) {
    const bob = Math.round(Math.sin(t / 150) * 1.5);
    ctx.fillStyle = '#fff'; rrect(ctx, x - 7, y - 12 + bob, 15, 12, 4); ctx.fill(); ctx.strokeStyle = INK; ctx.stroke();
    ctx.font = '9px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(EMOJI_EMOTES[e], x + 0.5, y - 5.5 + bob);
    ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic'; ctx.font = 'bold 7px monospace';
    return;
  }
  const bob = Math.round(Math.sin(t / 150) * 1.5);
  ctx.fillStyle = '#fff'; rrect(ctx, x - 6, y - 11 + bob, 13, 11, 4); ctx.fill(); ctx.strokeStyle = INK; ctx.stroke();
  const P = (px, py, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(x - 6 + px, y - 11 + bob + py, w, h); };
  if (e === 'heart') { P(3, 3, 2, 2, '#e0484e'); P(7, 3, 2, 2, '#e0484e'); P(3, 4, 6, 2, '#e0484e'); P(4, 6, 4, 1, '#e0484e'); P(5, 7, 2, 1, '#e0484e'); P(4, 3, 1, 1, '#ff9fb2'); }
  if (e === 'wave') { const w = Math.floor(t / 150) % 2; P(4 + w, 2, 2, 2, '#f6d3b3'); P(3 + w, 4, 5, 4, '#f6d3b3'); P(8 + w, 4, 1, 2, '#f6d3b3'); }
  if (e === 'coffee') { P(3, 4, 6, 5, '#ffffff'); P(3, 4, 6, 1, '#7a4a2a'); P(9, 5, 1, 2, '#c9ced8'); P(4, 4, 4, 5, '#ffffff'); P(3, 4, 6, 1, '#7a4a2a'); P(4 + Math.floor(t / 200) % 2, 1, 1, 2, '#c9ced8'); ctx.strokeStyle = '#c9ced8'; }
  if (e === 'party') { P(5, 2, 2, 7, '#f2b544'); P(4, 7, 4, 2, '#f2b544'); for (let i = 0; i < 3; i++) P(2 + ((t / 90 + i * 3) % 9 | 0), 1 + i * 3, 1, 1, ['#e0697a', '#6b8ff0', '#58b38a'][i]); }
}

function darkness(h) {
  if (h >= 7 && h < 17) return 0;
  if (h >= 17 && h < 20) return (h - 17) / 3 * 0.45;
  if (h >= 20 || h < 5) return 0.45;
  return (7 - h) / 2 * 0.45;
}
// Neighbours at desks sit 28px apart; lift every other desk's tag so names don't collide.
function tagLift(e) {
  if (e.gh) return e.seat && e.arrived && boardSeats.indexOf(e.seat) % 4 >= 2 ? 9 : 0;
  return e.desk && e.arrived && !e.leaving && dist(e, e.desk.seat) < 3 && desks.indexOf(e.desk) % 2 ? 9 : 0; }
function pick2(r, arr) { return arr[Math.floor(r() * arr.length)]; }
function headOf(e) { return Math.round(e.y) - 19 + (e.pose === 'sit' || e.pose === 'type' || e.pose === 'sleep' ? 2 : 0) - tagLift(e); }

let lastT = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  const hour = hourNow(), bucket = Math.floor(hour * 2);
  if (bucket !== bakedBucket) { bakeMap(hour); bakedBucket = bucket; }

  for (const a of [...agents.values()]) updateAgent(a, dt, now);
  for (const p of people.values()) updateOther(p, dt, now);
  for (const v of [...visitors.values()]) updateVisitor(v, dt, now);
  if (me) updateMe(dt, now);
  if (now > nextVisitorChat && visitors.size) {
    nextVisitorChat = now + 9000 + rand() * 9000;
    const v = pick([...visitors.values()]);
    if (v && !v.leaving && v.arrived && !v.bubble) v.bubble = { text: clipText(v.gh.action, 22), until: now + 3500 };
  }

  updateCamera(dt);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#6fa75a'; ctx.fillRect(0, 0, cv.width, cv.height);
  const cx = Math.round(camX), cy = Math.round(camY);
  ctx.setTransform(1, 0, 0, 1, -cx, -cy);
  ctx.drawImage(mapCanvas, cx, cy, viewW, viewH, cx, cy, viewW, viewH);

  // live details: clock hands, coffee steam, monitors, ping pong
  const d0 = new Date(), hh = fixedHour !== null ? fixedHour : d0.getHours() + d0.getMinutes() / 60, mm = d0.getMinutes() / 60;
  ctx.strokeStyle = INK; ctx.lineWidth = 1; ctx.beginPath();
  ctx.moveTo(286.5, 12.5); ctx.lineTo(286.5 + Math.sin(hh / 12 * 6.283) * 2.5, 12.5 - Math.cos(hh / 12 * 6.283) * 2.5);
  ctx.moveTo(286.5, 12.5); ctx.lineTo(286.5 + Math.sin(mm * 6.283) * 3.5, 12.5 - Math.cos(mm * 6.283) * 3.5); ctx.stroke();
  for (let i = 0; i < 3; i++) { const ph = ((now / 900) + i / 3) % 1; ctx.fillStyle = `rgba(255,255,255,${0.7 * (1 - ph)})`; ctx.fillRect(205 + Math.round(Math.sin(now / 300 + i) * 1.5), 22 - ph * 8, 1, 1); }
  for (const d of desks) {
    const a = d.owner && agents.get(d.owner);
    if (!a || !a.arrived || dist(a, d.seat) > 3) continue;
    const screens = d.prop === 4 ? [[d.x + 4, d.y + 1, 6], [d.x + 14, d.y + 1, 6]] : [[d.x + 9, d.y + 1, 7]];
    for (const [sx, sy, sw] of screens) {
      if (a.mode === 'work') {
        ctx.fillStyle = '#1e2433'; ctx.fillRect(sx, sy, sw, 4);
        const r = rng(Math.floor(now / 300) + hash(a.id) + sx);
        for (let i = 0; i < 3; i++) { ctx.fillStyle = pick2(r, ['#7ee787', '#79c0ff', '#ffa657', '#d2a8ff']); ctx.fillRect(sx + 1, sy + 1 + i, 1 + Math.floor(r() * (sw - 2)), 1); }
      } else if (a.mode === 'sleep') { ctx.fillStyle = '#2b3f73'; ctx.fillRect(sx, sy, sw, 4); ctx.fillStyle = '#9fb7ff'; ctx.fillRect(sx + 1 + Math.floor(now / 700) % (sw - 2), sy + 1 + Math.floor(now / 1100) % 2, 1, 1); }
    }
  }
  for (const p of [...people.values(), ...(me ? [me] : [])]) {
    const i = p === me ? myDesk : p.desk, d = PDESKS[i];
    if (!d || dist(p, d.seat) > 6) continue;
    ctx.fillStyle = '#1e2433'; ctx.fillRect(d.x + 9, d.y + 1, 7, 4);
    const r = rng(Math.floor(now / 400) + i);
    for (let k = 0; k < 2; k++) { ctx.fillStyle = pick2(r, ['#7ee787', '#79c0ff', '#ffa657']); ctx.fillRect(d.x + 10, d.y + 2 + k, 1 + Math.floor(r() * 5), 1); }
  }
  const pongL = spots.find((s) => s.pong === 'L'), pongR = spots.find((s) => s.pong === 'R');
  const pa = pongL.owner && agents.get(pongL.owner), pb = pongR.owner && agents.get(pongR.owner);
  if (pa && pb && pa.arrived && pb.arrived) {
    const ph = (now / 900) % 2, f = ph < 1 ? ph : 2 - ph;
    const bx = 362 + f * 56, by = 212 - Math.sin(f * Math.PI) * 6 + Math.sin(now / 400) * 3;
    ctx.fillStyle = '#00000033'; ctx.fillRect(Math.round(bx), 214, 2, 1);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(bx), Math.round(by), 2, 2);
  }
  // repo screen: a little scrolling activity ticker
  if (visitors.size) {
    ctx.fillStyle = '#1d2333'; ctx.fillRect(167, 207, 6, 26);
    const vs = [...visitors.values()];
    for (let i = 0; i < 6; i++) {
      const row = (Math.floor(now / 600) + i) % vs.length, y = 208 + ((i * 4 + Math.floor(now / 150)) % 24);
      const act = vs[row].gh.action;
      ctx.fillStyle = act.startsWith('merged') ? '#a371f7' : act.startsWith('pushed') ? '#3fb950' : act.includes('issue') ? '#f0883e' : '#58a6ff';
      ctx.fillRect(168, y, 1 + (hash(vs[row].id) % 4), 1);
    }
  }
  const arcadeUser = spots.find((s) => s.word === 'arcade');
  ctx.fillStyle = arcadeUser.owner ? ['#5ef0ff', '#ff8bd0', '#ffd25e'][Math.floor(now / 250) % 3] : '#5ef0ff';
  ctx.fillRect(444, 228, 12, 3);

  for (const l of labels) drawTag(l.x, l.y + 4, l.t, { bg: '#ffffffd0', fg: '#5b5f7a' });
  if (PDESKS.length) {
    const owner = new Map();
    // no chip while its owner sits there: their name tag already says who it is
    const seated = (p, i) => PDESKS[i] && dist(p, PDESKS[i].seat) < 8;
    for (const p of people.values()) if (p.desk >= 0 && !seated(p, p.desk)) owner.set(p.desk, p.name);
    if (me && myDesk >= 0 && !seated(me, myDesk)) owner.set(myDesk, 'your');
    // short chips so neighbours don't overlap; the full "…'s desk" when you're close
    for (const [i, n] of owner) {
      const d = PDESKS[i]; if (!d) continue;
      const close = me && dist(me, d.seat) < 34;
      const short = [...n].length > 6 ? [...n].slice(0, 5).join('') + '…' : n;
      const t = n === 'your' ? (close ? 'your desk' : 'you') : close ? tagText(n) + "'s desk" : short;
      drawTag(d.x + 12, d.y - 2, t, n === 'your' ? { bg: '#1f6f45e0', fg: '#fff' } : { bg: '#ffffffd8', fg: '#4a4e66' });
    }
  }
  for (const r of ROOMS) {
    const n = (me && myRoom === r.id ? 1 : 0) + [...people.values()].filter((p) => p.room === r.id).length;
    const t = (locks[r.id] ? '🔒 ' : '') + (r.label || r.name.toLowerCase()) + (n ? ' · ' + n : '');
    ctx.font = 'bold 7px monospace';
    const w = ctx.measureText(t).width + 6;
    drawTag(r.x + 6 + w / 2, r.y + 7, t, n ? { bg: '#2f9e63e8', fg: '#fff' } : { bg: '#ffffffd0', fg: '#5b5f7a' });
  }

  // selection ring + click ring
  const sel = selectedId && agents.get(selectedId);
  if (sel) { ctx.strokeStyle = '#f2b544'; ctx.lineWidth = 1; ctx.globalAlpha = 0.6 + 0.4 * Math.sin(now / 200); ctx.beginPath(); ctx.ellipse(Math.round(sel.x) + 0.5, Math.round(sel.y) + 0.5, 8, 3.5, 0, 0, 7); ctx.stroke(); ctx.globalAlpha = 1; }

  // placed things lying flat (rugs) go under everyone
  for (const o of mapObjs) if (KINDS[o.kind].flat && !(edit.drag && edit.drag.id === o.id)) drawObject(o);

  // entities and placed things, back to front
  const ents = [...agents.values(), ...people.values(), ...visitors.values()]; if (me) ents.push(me);
  for (const o of mapObjs) if (!KINDS[o.kind].flat && !(edit.drag && edit.drag.id === o.id)) ents.push({ obj: o, y: o.y, x: o.x });
  ents.sort((p, q) => p.y - q.y);
  for (const e of ents) {
    if (e.obj) { drawObject(e.obj); continue; }
    const fr = e.pose === 'walk' ? Math.floor(e.walkT * 8) % 2 : e.pose === 'type' ? Math.floor(now / 160 + hash(e.id) % 7) % 2 : 0;
    const isAgent = !!e.bot;
    ctx.fillStyle = isAgent ? '#2a223333' : '#00000026'; ctx.beginPath(); ctx.ellipse(Math.round(e.x), Math.round(e.y), 5, 2, 0, 0, 7); ctx.fill();
    if (isAgent && (e.pose === 'stand' || e.pose === 'walk')) { ctx.fillStyle = e.look.glow + '55'; ctx.fillRect(Math.round(e.x) - 3, Math.round(e.y) - 1, 6, 1); } // hover glow
    const sp = sprite(e.look, e.dir, e.pose, fr);
    if (e.leaving && dist(e, DOOR) < 12 && e.arrived !== undefined) ctx.globalAlpha = Math.max(0.1, dist(e, DOOR) / 12);
    ctx.drawImage(sp, Math.round(e.x) - 8, Math.round(e.y) - 19);
    ctx.globalAlpha = 1;
    if (isAgent && e.spot && e.spot.prop === 'mug' && e.arrived && e.pose === 'stand' && e.mode === 'idle') { ctx.fillStyle = '#fff'; ctx.fillRect(Math.round(e.x) + 4, Math.round(e.y) - 9, 2, 2); }
  }

  // night
  const dark = darkness(hour);
  if (dark > 0) {
    ctx.fillStyle = hour >= 16.5 && hour < 20 ? `rgba(70,40,90,${dark})` : `rgba(16,20,52,${dark})`;
    ctx.fillRect(0, 31, W, H - 31);
    ctx.globalCompositeOperation = 'lighter';
    const glow = (x, y, r, a, c = '255,214,140') => { const gr = ctx.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${c},${a})`); gr.addColorStop(1, `rgba(${c},0)`); ctx.fillStyle = gr; ctx.fillRect(x - r, y - r, r * 2, r * 2); };
    for (const [x, y] of lamps) glow(x, y, 34, dark * 0.35);
    for (const o of mapObjs) if (KINDS[o.kind].glow) glow(o.x, o.y - 17, 26, dark * 0.4);
    for (const d of desks) { const a = d.owner && agents.get(d.owner); if (a && a.mode === 'work' && a.arrived) glow(d.x + 12, d.y + 4, 14, dark * 0.5, '140,190,255'); }
    glow(450, 230, 20, dark * 0.5, '200,120,255');
    ctx.globalCompositeOperation = 'source-over';
  } else if (hour >= 16.5 && hour < 17.5) { ctx.fillStyle = 'rgba(255,150,70,0.08)'; ctx.fillRect(0, 31, W, H - 31); }

  // inside a room: the rest of the office fades back a little
  const inRoom = me && roomById(myRoom);
  if (inRoom) {
    ctx.fillStyle = 'rgba(18,18,40,0.32)';
    const { x, y, w, h } = inRoom;
    ctx.fillRect(0, 31, W, y - 31); ctx.fillRect(0, y + h, W, H - y - h); ctx.fillRect(0, y, x, h); ctx.fillRect(x + w, y, W - x - w, h);
  }

  // particles
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i]; p.life -= dt; if (p.life <= 0) { particles.splice(i, 1); continue; }
    if (p.ring) { ctx.strokeStyle = p.c; ctx.globalAlpha = p.life / 0.4; ctx.beginPath(); ctx.ellipse(p.x, p.y, 6 - p.life * 8, 2.5 - p.life * 3, 0, 0, 7); ctx.stroke(); ctx.globalAlpha = 1; continue; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 60 * dt;
    ctx.fillStyle = p.c; ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
  }

  if (edit.on) drawEditor(now);

  // overlays: icons, tags, bubbles
  for (const e of ents) {
    if (e.obj) continue;
    const x = Math.round(e.x), headY = headOf(e), y = Math.round(e.y);
    if (e.bot) {
      if (e.mode === 'sleep' && e.arrived && now >= e.holdUntil) drawZzz(x, y, now + hash(e.id) % 1000);
      if (now < e.bang) drawIconBang(x, headY - 11 - Math.abs(Math.round(Math.sin(now / 90) * 2)));
      if (now < e.mail) drawMail(x + 5, headY - 12);
      if (e.mode === 'wait' && e.arrived && now >= e.bang) drawTag(x, headY - 11, '?', { bg: '#f2b544', fg: INK });
      if (e.mode === 'blocked' && e.arrived && now >= e.bang) drawIconBang(x, headY - 11);
      if (e.mode === 'work' && e.arrived && now < e.toolUntil) drawWrench(x + 8, headY + 4, now);
      if (e.mode === 'work' && e.arrived && now < e.typingUntil && now >= e.toolUntil && !(e.bubble && e.bubble.until > now)) drawDots(x - 9, headY + 1, now);
      const selc = e.id === selectedId;
      drawTag(x, headY - 1, tagText(e.bot.name), selc ? { bg: '#f2b544', fg: INK, chip: e.look.body } : { bg: ownerColor(e.bot.ownerId) + 'e8', chip: e.look.body });
    } else if (e.gh) {
      drawTag(x, headY - 1, [...e.gh.login].length > 9 ? [...e.gh.login].slice(0, 8).join('') + '…' : e.gh.login, e.id === selectedId ? { bg: '#f2b544', fg: INK, dot: INK } : { bg: '#24292fe8', dot: '#ffffff' });
    } else {
      const self = e === me;
      drawTag(x, headY - 1, self ? 'you' : tagText(e.name || 'guest'), { dot: STATUS_COLOR[(self ? myStatus : e.status) || 'active'], bg: self ? '#1f6f45e8' : '#22232ee0' });
      if (e.pingUntil > now) {
        const t = 1 - (e.pingUntil - now) / 2400, r = 6 + (t * 3 % 1) * 10;
        ctx.strokeStyle = '#f2b544'; ctx.globalAlpha = 1 - (t * 3 % 1); ctx.beginPath(); ctx.ellipse(x + 0.5, y + 0.5, r, r * 0.45, 0, 0, 7); ctx.stroke(); ctx.globalAlpha = 1;
      }
      const blockedP = !self && isBlocked2(e);
      if (e.emote && e.emote.until > now && !blockedP) drawEmote(x, headY - 11, e.emote.e, now);
      else if (self ? myHand : e.hand) drawHand(x, headY - 11, now);
      const lvl = self ? speakLevel(null) : speakLevel(e.id);
      if (lvl > 0.04) { ctx.strokeStyle = '#3fb950'; ctx.globalAlpha = Math.min(1, lvl * 3); ctx.beginPath(); ctx.ellipse(x + 0.5, y + 0.5, 7 + lvl * 4, 3 + lvl * 1.5, 0, 0, 7); ctx.stroke(); ctx.globalAlpha = 1; }
    }
  }
  for (const e of ents) {
    if (e.obj) continue;
    if (e.bubble && e.bubble.until > now) drawBubble(Math.round(e.x), headOf(e) - 10, e.bubble.text);
    else if (e.bubble) e.bubble = null;
  }

  if (!agents.size) drawTag(241, 150, mode === 'demo' ? 'starting demo…' : 'no live AO sessions yet: start one in AO', { bg: '#22232ee8' });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (now > nextMini) { nextMini = now + 120; drawMinimap(); publishPlace(); publishNearby(); }
  requestAnimationFrame(loop);
}

// ---------- minimap, where am I, who is near ----------
let miniCv = null, nextMini = 0;
function attachMinimap(c) {
  miniCv = c;
  if (!c) return;
  c.width = Math.round(W / 4); c.height = Math.round(H / 4);
  listen(c, 'click', (e) => {
    const r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * W, y = (e.clientY - r.top) / r.height * H;
    if (me && !isBlocked(x, y)) { userWalk(); goTo(me, x, y); follow = true; panTarget = null; }
    else panTarget = { x, y };
  });
}
function drawMinimap() {
  if (!miniCv) return;
  const m = miniCv.getContext('2d'), sx = miniCv.width / W, sy = miniCv.height / H;
  m.imageSmoothingEnabled = true;
  m.drawImage(mapCanvas, 0, 0, miniCv.width, miniCv.height);
  m.fillStyle = 'rgba(20,22,40,0.18)'; m.fillRect(0, 0, miniCv.width, miniCv.height);
  const dot = (x, y, c, r = 2) => { m.fillStyle = c; m.beginPath(); m.arc(x * sx, y * sy, r, 0, 7); m.fill(); };
  for (const a of agents.values()) dot(a.x, a.y, ownerColor(a.bot.ownerId), 1.5);
  for (const p of people.values()) dot(p.x, p.y, '#ffffff', 2);
  if (me) { dot(me.x, me.y, '#ffffff', 3.2); dot(me.x, me.y, '#2f9e63', 2.2); }
  m.strokeStyle = '#ffffffcc'; m.lineWidth = 1;
  m.strokeRect(Math.round(camX * sx) + 0.5, Math.round(camY * sy) + 0.5, Math.round(viewW * sx), Math.round(viewH * sy));
}
let lastPlace = '';
function placeAt(x, y) {
  const r = ROOMS.find((q) => x > q.x && x < q.x + q.w && y > q.y && y < q.y + q.h);
  if (r) return r.name;
  const d = PDESKS.find((q) => Math.abs(x - q.seat.x) < 10 && Math.abs(y - q.seat.y) < 10);
  if (d) { if (d.i === myDesk) return 'Your desk'; const o = [...people.values()].find((p) => p.desk === d.i); if (o) return o.name + "'s desk"; }
  const a = areaAt(x, y);
  return a ? a.name : 'Office';
}
function publishPlace() { if (!me) return; const p = placeAt(me.x, me.y); if (p !== lastPlace) { lastPlace = p; ui.setPlace && ui.setPlace(p); } }
// ---------- who you hear, and how loud (rules in hearing.js) ----------
let nearSet = new Set();
const meVoice = () => ({ x: me.x, y: me.y, room: myRoom, status: myStatus, spot: mySpot });
const peopleVoice = () => [...people.values()].filter((p) => !isBlocked2(p)).map((p) => ({ id: p.id, x: p.tx, y: p.ty, room: p.room, status: p.status, spot: !!p.spot })); // latest reported spot, even when we aren't drawing
function hearing() {
  if (!me) return { ids: [], gains: {}, blocked: [], spotlight: [], audience: [], onStage: false };
  return hearingRules(meVoice(), peopleVoice(), myRoom ? roomById(myRoom) : null, nearSet);
}
let lastNear = '', lastVoice = '', lastGains = {};
function publishNearby() {
  const h = hearing(), k = h.ids.join(',');
  for (const id of h.ids) if (people.get(id)?.muted) h.gains[id] = 0; // muted by an admin: not heard
  if (k !== lastNear) { lastNear = k; nearSet = new Set(h.ids); ui.setNearby && ui.setNearby(h.ids); }
  // volumes change smoothly as people walk: only pass on real changes
  if (h.ids.some((id) => Math.abs((lastGains[id] ?? -1) - h.gains[id]) > 0.02) || Object.keys(lastGains).length !== h.ids.length) {
    lastGains = h.gains;
    ui.setGains && ui.setGains(h.gains);
  }
  const voice = { onStage: h.onStage, spotlight: h.spotlight, blocked: h.blocked, audience: h.audience };
  const vk = JSON.stringify(voice);
  if (vk !== lastVoice) { lastVoice = vk; ui.setVoice && ui.setVoice(voice); }
}
// the media layer asks before answering a call: Focus may have started since it was offered
function canHear(id) { const p = people.get(id); if (!me) return false; if (p && isBlocked2(p)) return false; if (mySpot || (p && p.spot)) return true; return p ? !focusBlocks(meVoice(), { room: p.room, status: p.status }) : myStatus !== 'focus'; } // unknown yet: their join is still on its way
// speaking levels, fed by the media layer
const levels = new Map();
function speakLevel(id) { return levels.get(id || 'me') || 0; }
function setLevel(id, v) { levels.set(id || 'me', v); }
function places() {
  const out = ROOMS.map((r) => ({ id: 'room:' + r.id, name: r.name, kind: 'room' }));
  for (const a of AREAS) out.push({ id: 'area:' + a.id, name: a.name, kind: 'area' });
  if (myDesk >= 0) out.unshift({ id: 'desk', name: 'Your desk', kind: 'desk' });
  return out;
}
function goToPlace(id) {
  userWalk();
  if (!me) return;
  if (me.visit && me.visit.phase === 'going') cancelVisit('you walked off');
  follow = true; panTarget = null;
  if (id === 'desk') { const d = PDESKS[myDesk]; if (d) goTo(me, d.seat.x, d.seat.y); return; }
  if (id.startsWith('room:')) return walkToRoom(id.slice(5));
  if (id.startsWith('area:')) { const a = AREAS.find((q) => q.id === id.slice(5)); if (a) { const c = freeNear(a.x + a.w / 2, a.y + a.h / 2); goTo(me, c.x, c.y); } }
}
function freeNear(x, y) {
  for (let r = 0; r < 60; r += 6) for (let k = 0; k < 8; k++) { const px = x + Math.cos(k / 8 * 6.283) * r, py = y + Math.sin(k / 8 * 6.283) * r; if (!isBlocked(px, py)) return { x: px, y: py }; }
  return { x, y };
}
function sendSignal(to, data) { if (ws && ws.readyState === 1 && me) ws.send(JSON.stringify({ type: 'rtc', to, data })); }
function setMedia(mic, cam, screen = false) { if (ws && ws.readyState === 1 && me) ws.send(JSON.stringify({ type: 'media', mic, cam, screen })); mediaState = { mic, cam, screen }; }
let mediaState = { mic: false, cam: false, screen: false };

// set localStorage cw.debug=1 to inspect the engine from the console
if (localStorage.getItem('cw.debug')) window.__cw = () => ({ me: me && { x: me.x, y: me.y, path: me.path.length, final: me.final, arrived: me.arrived, visit: me.visit && me.visit.phase }, keys: [...keys], cam: [camX, camY, viewW, viewH], myDesk, myRoom, hearing: hearing(), blockedAtMe: me && isBlocked(me.x, me.y), pathTo: (x, y) => findPath(me.x, me.y, x, y).length });

// ---------- boot ----------
let stopped = false;
function loop(now) { if (stopped) return; frame(now); }
// timers keep running in a background tab (animation frames don't), so calls
// still connect when someone walks up while you're in another tab
const tick = setInterval(() => { publishAgents(); publishPeople(); publishNearby(); }, 1000);
cleanups.push(() => clearInterval(tick));
connect();
requestAnimationFrame(loop);

return {
  join: joinAs,
  setStatus: (s) => setMyStatus(s),
  sendChat, react, wave, locate, walkToRoom, select, sendPrompt, emote,
  setMuted, isMuted: () => muted,
  zoomIn: () => setZoom(1), zoomOut: () => setZoom(-1),
  recenter: () => { follow = true; panTarget = null; },
  attachMinimap, places, goToPlace, sendSignal, setMedia, setLevel, canHear,
  summon, follow: followPerson, following: () => followId,
  lockRoom: (on) => send({ type: 'lock', on: !!on }),
  knock: (room) => send({ type: 'knock', room }),
  admit: (id) => send({ type: 'admit', to: id }),
  locks: () => locks,
  // admins
  mod: (action, fields = {}) => send({ type: 'mod', action, ...fields }),
  access: (action, fields = {}) => send({ type: 'access', action, ...fields }),
  endSpotlight: () => send({ type: 'spotlight', on: false }),
  isAdmin: () => amAdmin,
  // meetings
  raiseHand: (on) => send({ type: 'hand', on: !!on }),
  startTimer: (seconds) => send({ type: 'timer', seconds: Math.max(0, Math.round(seconds)) }),
  // blocking
  setBlocked: (list) => { blockList = Array.isArray(list) ? list : []; publishNearby(); },
  // map editor
  setEditor,
  editorKind: (kind) => { edit.kind = kind && KINDS[kind] ? kind : null; if (edit.kind) editSelect(null); },
  editorDelete: editDelete,
  editorDeselect: () => editSelect(null),
  editorText: (text) => { if (edit.sel) mapSend('text', { id: edit.sel, text }); },
  editorClear: () => mapSend('clear', {}),
  objectKinds: () => Object.entries(KINDS).map(([kind, k]) => ({ kind, label: k.label, preview: objectPreview(kind) })),
  setStick: (x, y) => { stick = { x: Math.max(-1, Math.min(1, x || 0)), y: Math.max(-1, Math.min(1, y || 0)) }; },
  iceServers: () => iceServers,
  leave() { if (ws) { ws.onclose = null; ws.close(); } stopped = true; },
  looks: () => Object.entries(PLAYER_LOOKS).map(([key, l]) => ({ key, label: l.label, preview: fullURL(l) })),
  previewLook: (code) => fullURL(lookOf(code)),
  savedProfile: () => ({ name: localStorage.getItem('cw.name') || '', look: localStorage.getItem('cw.look') || 'hoodie' }),
  destroy() { stopped = true; if (ws) { ws.onclose = null; ws.close(); } for (const f of cleanups) f(); },
};
}

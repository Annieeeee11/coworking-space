// Things admins can place with the map editor. Each kind has a size (w × h,
// drawn with its bottom centre at the object's x, y, like a person's feet), a
// footprint height `foot` along the bottom that blocks walking (0 = walk
// over it), and a pixel drawing. Kinds must match mapKinds in
// apps/server/mapedit.go.

const INK = '#2b2233';

export const KINDS = {
  plant: { label: 'Plant', w: 10, h: 14, foot: 5, draw(P) { P(3, 9, 4, 5, '#b5683c'); P(2, 9, 6, 1, '#8a4a28'); P(1, 2, 8, 7, '#3f9b54'); P(3, 0, 4, 3, '#58b86c'); P(0, 4, 2, 3, '#2f7d42'); P(8, 4, 2, 3, '#2f7d42'); } },
  tree: { label: 'Tree', w: 18, h: 26, foot: 5, draw(P) { P(7, 17, 4, 9, '#7a4a2a'); P(2, 4, 14, 13, '#2f7d42'); P(4, 1, 10, 4, '#3f9b54'); P(0, 8, 3, 7, '#2a6e3a'); P(15, 8, 3, 7, '#2a6e3a'); P(5, 6, 4, 3, '#58b86c'); } },
  flowers: { label: 'Flowers', w: 10, h: 7, foot: 0, draw(P) { P(1, 3, 8, 4, '#3f9b54'); P(1, 1, 2, 2, '#e0697a'); P(4, 0, 2, 2, '#f2b544'); P(7, 2, 2, 2, '#9a72d8'); } },
  couch: { label: 'Couch', w: 30, h: 14, foot: 8, draw(P) { P(0, 2, 30, 12, '#4fb6c9'); P(0, 2, 30, 3, '#3a95a6'); P(0, 4, 3, 10, '#3a95a6'); P(27, 4, 3, 10, '#3a95a6'); P(4, 6, 10, 5, '#6fcbdb'); P(16, 6, 10, 5, '#6fcbdb'); } },
  table: { label: 'Table', w: 26, h: 14, foot: 8, draw(P) { P(0, 0, 26, 9, '#a0704a'); P(0, 0, 26, 2, '#c08a5c'); P(2, 9, 2, 5, '#7a4a2a'); P(22, 9, 2, 5, '#7a4a2a'); } },
  chair: { label: 'Chair', w: 10, h: 12, foot: 0, draw(P) { P(1, 0, 8, 6, '#6b8ff0'); P(1, 6, 8, 3, '#4f6fd0'); P(2, 9, 1, 3, INK); P(7, 9, 1, 3, INK); } },
  rug: { label: 'Rug', w: 36, h: 20, foot: 0, flat: true, draw(P) { P(0, 0, 36, 20, '#c04a3a'); P(2, 2, 32, 16, '#e0697a'); P(6, 6, 24, 8, '#f2b544'); P(10, 8, 16, 4, '#c04a3a'); } },
  lamp: { label: 'Floor lamp', w: 8, h: 20, foot: 3, glow: true, draw(P) { P(0, 0, 8, 6, '#f6e7a8'); P(1, 5, 6, 1, '#d8c27a'); P(3, 6, 2, 12, '#6b6f7a'); P(1, 18, 6, 2, '#4b5366'); } },
  bookshelf: { label: 'Bookshelf', w: 26, h: 22, foot: 7, draw(P) { P(0, 0, 26, 22, '#7a4a2a'); for (let r = 0; r < 3; r++) { P(2, 2 + r * 7, 22, 5, '#4a2e1a'); for (let i = 0; i < 6; i++) P(3 + i * 3.5, 3 + r * 7, 2, 4, ['#e0697a', '#6b8ff0', '#f2b544', '#3fbf6a', '#9a72d8', '#f4f4f4'][(i + r) % 6]); } } },
  whiteboard: { label: 'Whiteboard', w: 30, h: 22, foot: 4, draw(P) { P(0, 0, 30, 16, '#c9ced8'); P(1, 1, 28, 14, '#ffffff'); P(4, 4, 12, 1, '#6b8ff0'); P(4, 7, 18, 1, '#e0697a'); P(4, 10, 9, 1, '#3fbf6a'); P(4, 16, 2, 6, '#6b6f7a'); P(24, 16, 2, 6, '#6b6f7a'); } },
  sign: { label: 'Sign', w: 6, h: 16, foot: 2, text: true, draw(P) { P(2, 6, 2, 10, '#7a4a2a'); } },
  beanbag: { label: 'Beanbag', w: 14, h: 10, foot: 0, draw(P) { P(1, 2, 12, 8, '#9a72d8'); P(3, 0, 8, 4, '#b08ee6'); P(2, 8, 10, 2, '#7a55b8'); } },
  crate: { label: 'Crate', w: 12, h: 12, foot: 6, draw(P) { P(0, 0, 12, 12, '#c08a5c'); P(0, 0, 12, 1, '#d8a878'); P(1, 5, 10, 1, '#8a5a34'); P(5, 1, 1, 10, '#8a5a34'); } },
  vending: { label: 'Vending machine', w: 16, h: 24, foot: 6, draw(P) { P(0, 0, 16, 24, '#e0484e'); P(2, 2, 9, 16, '#2b3346'); for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) P(3 + c * 3, 3 + r * 4, 2, 2, ['#f2b544', '#3fbf6a', '#6b8ff0'][(r + c) % 3]); P(12, 4, 2, 6, '#c9ced8'); P(2, 20, 9, 2, INK); } },
};

/** The rectangle an object is drawn in. */
export function boundsOf(o) {
  const k = KINDS[o.kind];
  if (!k) return null;
  return { x: o.x - k.w / 2, y: o.y - k.h, w: k.w, h: k.h };
}

/** The rectangle it blocks walking in, or null. */
export function footOf(o) {
  const k = KINDS[o.kind];
  if (!k || !k.foot) return null;
  return { x: o.x - k.w / 2, y: o.y - k.foot, w: k.w, h: k.foot };
}

/** The top-most object under (x, y): the one drawn last, nearest the bottom. */
export function hitObject(objects, x, y) {
  let best = null;
  for (const o of objects) {
    const b = boundsOf(o);
    if (!b || x < b.x - 1 || x > b.x + b.w + 1 || y < b.y - 1 || y > b.y + b.h + 1) continue;
    const flat = KINDS[o.kind].flat;
    if (!best || (!flat && KINDS[best.kind].flat) || (!!flat === !!KINDS[best.kind].flat && o.y >= best.y)) best = o;
  }
  return best;
}

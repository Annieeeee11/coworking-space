// Custom character looks. A look code is "c1-T-S-H-Y-O-B": body type, skin
// (or fur), hair colour, hair style, top colour and bottom colour, each an
// index into the palettes below. The server checks codes against RANGES
// (apps/server/looks.go), so only these palettes can ever be drawn.

export const TYPES = ['human', 'hoodie', 'cat', 'robot'];
export const SKIN = ['#f6d3b3', '#f3c6a5', '#e8b48f', '#c98b62', '#9b6544', '#6e4630'];
export const FUR = ['#f0a04b', '#8a8f99', '#3a3340', '#f4f1ea', '#c98b62', '#e8c35a']; // cats use the skin slot for fur
export const HAIR = ['#2b2233', '#5a3a28', '#a0522d', '#e8c35a', '#c04a3a', '#6b6f7a', '#3d5fa8', '#e78fb3'];
export const STYLES = ['Short', 'Long', 'Spiky', 'Bun'];
export const TOP = ['#ff7a59', '#3fbf6a', '#6b8ff0', '#9a72d8', '#f2b544', '#e0697a', '#4fb6c9', '#2f3a52', '#f4f4f4', '#ef8a4a'];
export const BOTTOM = ['#2f3a52', '#3b4256', '#5a3a28', '#4a4060', '#6b6f7a', '#1f2a44'];

/** How many choices each part has, in code order. Keep in sync with looks.go. */
export const RANGES = [4, 6, 8, 4, 10, 6];

const darken = (hex, f) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * f).toString(16).padStart(2, '0')).join('');

/** Parses a look code into its six indices, or null if it isn't valid. */
export function parseLook(code) {
  const m = /^c1((?:-\d){6})$/.exec(code || '');
  if (!m) return null;
  const parts = m[1].slice(1).split('-').map(Number);
  return parts.every((v, i) => v < RANGES[i]) ? parts : null;
}

export const encodeLook = (parts) => 'c1-' + parts.join('-');

/** The drawable look for a code, or null if the code isn't valid. */
export function decodeLook(code) {
  const p = parseLook(code);
  if (!p) return null;
  const [t, s, h, y, o, b] = p;
  const type = TYPES[t], shirt = TOP[o];
  return {
    key: 'c-' + code, type, label: 'custom',
    skin: SKIN[s], fur: FUR[s], light: '#fbe3c4',
    hair: HAIR[h], style: y,
    shirt, hood: darken(shirt, 0.85), pants: BOTTOM[b],
    shoes: type === 'hoodie' ? '#f4f4f4' : '#2b2233',
  };
}

/** A starting point close to one of the four presets. */
export const DEFAULT_LOOK = 'c1-0-0-1-2-1-1';

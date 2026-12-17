"use client";

import * as React from "react";
import { Slot } from "radix-ui";
import { cn } from "@/lib/utils";

/*
 * Plush: fur for any element.
 *
 *   PlushFur     the fur layer. Put it first inside any `relative isolate`
 *                element with rounded corners and that element grows fur in
 *                its shape, coloured by `--plush-color`.
 *   Plush        a div (or, with `asChild`, your own element) with fur.
 *   PlushStitch  embroiders its children: icons and short labels look sewn
 *                onto the fur in thread.
 *
 * The fur is painted once per size into three small masks: coverage (the body
 * plus the stray fibres past its outline), where fibres and the puffed surface
 * catch the light, and where they fall into shadow, plus a shared nap tile of
 * fibre ends. The colours stay CSS: the fur is `--plush-color`, and its lit and
 * shadowed fibres are lighter and darker tints of it (`--plush-sheen` and
 * `--plush-shade` override them), so themes, hover states and dark mode
 * recolour it without repainting. Surfaces with the same size, corners and
 * props share one painting.
 */

// ------------------------------------------------------------------- tuning

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

/** Length of the stray fibres past the outline at `fur={1}`, in CSS pixels, on a surface 120px across. */
const FRINGE = 6;
/** Fibres scale with the surface's short side against 120px, within these limits, so small pompoms are not spiky. */
const FIBRE_SCALE = [0.45, 1.25] as const;
/** How far inside the outline the solid body stops, as a share of the fringe, so fibres soften the edge. */
const BODY_INSET = 0.35;
/** Stray fibres per pixel of outline at `fur={1}`. */
const FRINGE_DENSITY = 2.6;
/** Short fibres per pixel of outline that cover the body's edge. */
const UNDERCOAT_DENSITY = 3;
/** Combed fibres per square pixel of the rim, where the surface curves away. */
const RIM_DENSITY = 0.5;
/** The widest the curved rim gets, in CSS pixels, so big surfaces keep a flat top like a cushion. */
const MAX_PUFF = 44;
/** Where the light comes from: up and to the left, a little in front. */
const LIGHT = [-0.42, -0.58, 0.7] as const;
/** Side of the shared nap tile in CSS pixels: fibre ends seen from above, tiled over every surface. */
const NAP_SIZE = 96;
/** Fibre ends per square pixel of the nap tile. */
const NAP_DENSITY = 0.9;
/** Paintings are drawn at most at this pixel ratio; fur is soft, so more buys nothing. */
const MAX_DPR = 2;
/** Surfaces without a `seed` take turns among this many, so neighbours differ but still share paintings. */
const SEEDS = 3;
/** How near the screen a surface must come before it paints, so what is seen paints first. */
const PAINT_MARGIN = "400px";
/** How long a released painting waits before its images are freed, in ms, in case the size comes back. */
const RELEASE_AFTER = 4000;
/** Fur ready this soon after its surface appears shows without fading in (ms). */
const INSTANT_MS = 250;

/** Width of the brushed trail as a share of the surface's short side, and its limits in CSS pixels. */
const BRUSH_WIDTH = [0.2, 8, 24] as const;
/** Streaks drawn across the width of each stroke of the pointer. */
const BRUSH_TEETH = 14;
/** Share of the streaks each move of the pointer skips, so the trail breaks up like combed fibres. */
const BRUSH_GAPS = 0.4;
/** How strongly one stroke of the pointer lightens or darkens the pile. */
const BRUSH_STRENGTH = 0.75;
/** Share of the trail that fades per 60 Hz frame, scaled by the time that passed so every display settles alike. */
const BRUSH_FADE = 0.025;
/** A trail untouched this long, in ms, is cleared and the frame loop stops. */
const BRUSH_IDLE = 1800;

// ------------------------------------------------------------------ helpers

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

/** A small seeded random generator, so a surface paints the same fibres every time. */
function random(seed: number) {
  let a = seed * 2654435761;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth value noise that repeats every `period` units, for seamless tufts. */
function tiledNoise(seed: number, period: number) {
  const next = random(seed);
  const values = Float32Array.from({ length: period * period }, next);
  const at = (i: number, j: number) =>
    values[
      (((j % period) + period) % period) * period +
        (((i % period) + period) % period)
    ]!;
  const ease = (t: number) => t * t * (3 - 2 * t);
  return (x: number, y: number) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const u = ease(x - i);
    const v = ease(y - j);
    const a = at(i, j);
    const b = at(i + 1, j);
    const c = at(i, j + 1);
    const d = at(i + 1, j + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

/**
 * Collects strokes by shade so each shade is one `stroke()` call. Keys run
 * from -1 (darkest) to 1 (white) in tenths; 0 is dropped.
 */
function strokeBuckets() {
  const buckets = new Map<number, Path2D>();
  return {
    add(shade: number, x0: number, y0: number, x1: number, y1: number) {
      const key = Math.round(clamp(shade, -1, 1) * 10) / 10;
      if (!key) return;
      let path = buckets.get(key);
      if (!path) buckets.set(key, (path = new Path2D()));
      path.moveTo(x0, y0);
      path.lineTo(x1, y1);
    },
    /**
     * Strokes every bucket with alpha from its shade: light ones on `light`
     * and dark ones on `dark`, the masks for the fur's lighter and darker tints.
     */
    draw(
      light: CanvasRenderingContext2D,
      dark: CanvasRenderingContext2D,
      alpha: (shade: number) => number,
    ) {
      for (const [shade, path] of buckets) {
        const ctx = shade > 0 ? light : dark;
        ctx.globalAlpha = alpha(shade);
        ctx.strokeStyle = shade > 0 ? "white" : "black";
        ctx.stroke(path);
      }
    },
  };
}

// ----------------------------------------------------------------- painting

interface Painting {
  /** Coverage: where the fur is, including the stray fibres past the outline. */
  mask: string;
  /** Where fibres and the puff catch the light, a mask for the fur's own lighter tint. */
  light: string;
  /** Where fibres and the puff fall into shadow, a mask for the fur's own darker tint. */
  dark: string;
  /** How far the painting reaches past the element on every side, in CSS pixels. */
  margin: number;
  /** Loaded from an earlier visit rather than painted now. */
  saved?: boolean;
}

interface SurfaceSpec {
  width: number;
  height: number;
  radius: number;
  fur: number;
  puff: number;
  seed: number;
  dpr: number;
}

/**
 * Paints one surface: a rounded rectangle `width` by `height` with corner
 * `radius`, puffed like a cushion and edged with fibres. Returns the coverage,
 * light and dark canvases.
 */
function paintSurface({
  width,
  height,
  radius,
  fur,
  puff,
  seed,
  dpr,
}: SurfaceSpec) {
  const scale = clamp(Math.min(width, height) / 120, ...FIBRE_SCALE);
  const fringe = FRINGE * fur * scale;
  const margin = Math.ceil(fringe * 1.6) + 2;
  const gridW = Math.ceil(width + 2 * margin);
  const gridH = Math.ceil(height + 2 * margin);
  const halfW = width / 2;
  const halfH = height / 2;
  const r = Math.min(radius, halfW, halfH);
  const inset = fringe * BODY_INSET;
  const rim = Math.max(
    Math.min(Math.min(halfW, halfH) * 0.85, MAX_PUFF) * puff,
    0.001,
  );
  const next = random(seed);

  // Signed distance to the outline (negative inside) and its outward direction.
  let nx = 0;
  let ny = 0;
  const distance = (px: number, py: number) => {
    const sx = px < 0 ? -1 : 1;
    const sy = py < 0 ? -1 : 1;
    const qx = Math.abs(px) - halfW + r;
    const qy = Math.abs(py) - halfH + r;
    if (qx > 0 && qy > 0) {
      const l = Math.hypot(qx, qy);
      nx = (sx * qx) / l;
      ny = (sy * qy) / l;
      return l - r;
    }
    if (qx > qy) {
      nx = sx;
      ny = 0;
      return qx - r;
    }
    nx = 0;
    ny = sy;
    return qy - r;
  };

  // Light on the puffed surface `depth` pixels in from the body's edge, facing
  // (dx, dy): 0 on the flat top, positive toward the light, negative away.
  const [lx, ly, lz] = LIGHT;
  const light = (depth: number, dx: number, dy: number) => {
    const t = clamp(depth / rim, 0, 1);
    if (t >= 1) return 0;
    const slope = Math.min(
      ((1 - t) / Math.sqrt(Math.max(1 - (1 - t) ** 2, 1e-3))) *
        0.55 *
        Math.min(puff, 1),
      2.5,
    );
    const sx = dx * slope;
    const sy = dy * slope;
    return (sx * lx + sy * ly + lz) / Math.hypot(sx, sy, 1) - lz;
  };

  // 1. Smooth puff shading at one sample per CSS pixel, kept for the fibres to read.
  const field = new Float32Array(gridW * gridH);
  const small = document.createElement("canvas");
  small.width = gridW;
  small.height = gridH;
  const smallCtx = small.getContext("2d")!;
  const lit = smallCtx.createImageData(gridW, gridH);
  const shadowed = smallCtx.createImageData(gridW, gridH);
  for (let j = 0; j < gridH; j++) {
    for (let i = 0; i < gridW; i++) {
      const depth = -distance(i + 0.5 - gridW / 2, j + 0.5 - gridH / 2);
      const k = j * gridW + i;
      const v = light(depth - inset, nx, ny);
      field[k] = v;
      if (depth > inset - 1.5) {
        const o = k * 4;
        if (v > 0) {
          lit.data[o] = lit.data[o + 1] = lit.data[o + 2] = 255;
          lit.data[o + 3] = Math.min(v * 0.9, 0.4) * 255;
        } else shadowed.data[o + 3] = Math.min(-v * 0.8, 0.55) * 255;
      }
    }
  }
  const lightAt = (x: number, y: number) =>
    field[
      clamp((y + gridH / 2) | 0, 0, gridH - 1) * gridW +
        clamp((x + gridW / 2) | 0, 0, gridW - 1)
    ]!;

  const canvas = () => {
    const c = document.createElement("canvas");
    c.width = gridW * dpr;
    c.height = gridH * dpr;
    const ctx = c.getContext("2d")!;
    ctx.scale(dpr, dpr);
    ctx.lineCap = "round";
    return [c, ctx] as const;
  };
  const [mask, maskCtx] = canvas();
  const [highlights, lightCtx] = canvas();
  const [shadows, darkCtx] = canvas();

  // 2. The solid body, a little inside the outline, and its shading.
  // Feathered, so the body's edge dissolves into the fibres instead of showing as a line.
  maskCtx.filter = `blur(${Math.max(fringe * 0.2, 0.6)}px)`;
  maskCtx.fillStyle = "white";
  maskCtx.beginPath();
  maskCtx.roundRect(
    margin + inset,
    margin + inset,
    width - 2 * inset,
    height - 2 * inset,
    Math.max(r - inset, 0),
  );
  maskCtx.fill();
  maskCtx.filter = "none";
  // Softened, so the body's edge never shows as a hard ring under the fibres.
  for (const [ctx, pixels] of [
    [lightCtx, lit],
    [darkCtx, shadowed],
  ] as const) {
    smallCtx.putImageData(pixels, 0, 0);
    ctx.filter = "blur(1.2px)";
    ctx.drawImage(small, 0, 0, gridW, gridH);
    ctx.filter = "none";
    ctx.translate(margin + halfW, margin + halfH);
  }
  maskCtx.translate(margin + halfW, margin + halfH);

  const coverage = strokeBuckets();
  const fibres = strokeBuckets();

  // Points scattered over the box, keeping the first `count` that `keep` accepts.
  const scatter = (count: number, keep: (x: number, y: number) => boolean) => {
    for (let kept = 0, tries = 0; kept < count && tries < count * 80; tries++) {
      const x = (next() - 0.5) * width;
      const y = (next() - 0.5) * height;
      if (keep(x, y)) kept++;
    }
  };
  const areaOf = (w: number, h: number, radius: number) =>
    Math.max(w, 0) * Math.max(h, 0) - (4 - Math.PI) * radius * radius;

  // 3. Rim: where the surface curves away, fibres lie combed outward, longer toward the edge.
  const band = Math.min(rim, halfW - inset, halfH - inset);
  const bodyArea = areaOf(
    width - 2 * inset,
    height - 2 * inset,
    Math.max(r - inset, 0),
  );
  const topArea = areaOf(
    width - 2 * (inset + band),
    height - 2 * (inset + band),
    Math.max(r - inset - band, 0),
  );
  if (fur > 0 && band > 1)
    scatter((bodyArea - topArea) * RIM_DENSITY, (x, y) => {
      const depth = -distance(x, y) - inset;
      if (depth < 0 || depth > band) return false;
      const t = 1 - depth / band;
      const angle = Math.atan2(ny, nx) + (next() - 0.5) * 0.7;
      const length = (1.5 + t * t * 6 * (0.5 + next())) * fur * scale;
      const lit = lightAt(x, y);
      // Shadowed fibres darken less than lit ones brighten, so pale fur stays clean at its lower edge.
      fibres.add(
        lit * (lit > 0 ? 0.5 : 0.32) + (next() - 0.5) * (0.25 + t * 0.25),
        x,
        y,
        x + Math.cos(angle) * length,
        y + Math.sin(angle) * length,
      );
      return true;
    });

  const outline = 2 * (width + height) - (8 - 2 * Math.PI) * r;

  // 4. Undercoat: short, dense fibres across the body's edge, so no line shows
  // where the body stops. Shorn felt has none: its feathered body is the edge.
  if (fur >= 0.15)
    scatter(outline * UNDERCOAT_DENSITY, (x, y) => {
      const d = distance(x, y) + inset;
      if (d > 0.5 || d < -fringe * 0.5) return false;
      const angle = Math.atan2(ny, nx) + (next() - 0.5) * 1.6;
      const length = (1 + next() * 2.2) * fur * scale;
      const tx = x + Math.cos(angle) * length;
      const ty = y + Math.sin(angle) * length;
      coverage.add(0.5 + next() * 0.4, x, y, tx, ty);
      fibres.add(
        clamp(lightAt(x, y) * 0.5 + (next() - 0.5) * 0.3, -0.5, 0.45),
        x,
        y,
        tx,
        ty,
      );
      return true;
    });

  // 5. Fringe: fibres rooted near the edge that lean out past it and thin to
  // their tips. They carry the rim's light, so the shadowed side stays shaded
  // out to the tips instead of ending in a dark line. Most stay short; one in
  // five reaches the full length, so few lone, faint fibres stand out.
  scatter(outline * FRINGE_DENSITY * fur, (x, y) => {
    const d = distance(x, y);
    if (d > -inset * 0.2 || d < -inset - fringe * 0.7) return false;
    const angle = Math.atan2(ny, nx) + (next() - 0.5) * 1.2;
    const reach = next() < 0.2 ? 0.6 + next() * 0.6 : 0.5 + next() * 0.4;
    const length = fringe * reach + (-d - inset * 0.2);
    const bend = (next() - 0.5) * 0.6;
    const mx = x + Math.cos(angle) * length * 0.5;
    const my = y + Math.sin(angle) * length * 0.5;
    const tx = mx + Math.cos(angle + bend) * length * 0.5;
    const ty = my + Math.sin(angle + bend) * length * 0.5;
    const strength = 0.6 + next() * 0.35;
    coverage.add(strength, x, y, mx, my);
    coverage.add(strength * 0.65, mx, my, tx, ty);
    fibres.add(
      clamp(lightAt(x, y) * 0.8 + (next() - 0.5) * 0.26, -0.5, 0.45),
      x,
      y,
      tx,
      ty,
    );
    return true;
  });

  maskCtx.lineWidth = 0.9;
  coverage.draw(maskCtx, maskCtx, (shade) => shade);
  lightCtx.lineWidth = darkCtx.lineWidth = 0.65;
  fibres.draw(lightCtx, darkCtx, (s) =>
    Math.min(Math.abs(s) * (s > 0 ? 0.85 : 0.9), s > 0 ? 0.5 : 0.65),
  );
  return { mask, light: highlights, dark: shadows, margin };
}

/**
 * Paints the shared nap tile: short fibre ends in soft tufts, seamless on
 * every side. Returns its lit and shadowed fibres as two masks, for the same
 * tints as the surface's own.
 */
function paintNap(dpr: number) {
  const size = NAP_SIZE;
  const tile = () => {
    const c = document.createElement("canvas");
    c.width = c.height = size * dpr;
    const ctx = c.getContext("2d")!;
    ctx.scale(dpr, dpr);
    ctx.lineCap = "round";
    ctx.lineWidth = 0.6;
    return [c, ctx] as const;
  };
  const [light, lightCtx] = tile();
  const [dark, darkCtx] = tile();
  const next = random(3);
  const tufts = tiledNoise(12, 12);
  const fibres = strokeBuckets();
  const count = Math.round(size * size * NAP_DENSITY);
  for (let n = 0; n < count; n++) {
    const x = next() * size;
    const y = next() * size;
    const angle = next() * Math.PI * 2;
    const length = 0.6 + next() * next() * 3.2;
    const x1 = x + Math.cos(angle) * length;
    const y1 = y + Math.sin(angle) * length;
    const shade =
      (tufts((x / size) * 12, (y / size) * 12) - 0.5) * 0.24 +
      (next() - 0.5) * 0.3;
    fibres.add(shade, x, y, x1, y1);
    // A fibre that crosses an edge is drawn again on the far side, so the tile repeats seamlessly.
    const ox = x1 < 0 ? size : x1 > size ? -size : 0;
    const oy = y1 < 0 ? size : y1 > size ? -size : 0;
    if (ox || oy) fibres.add(shade, x + ox, y + oy, x1 + ox, y1 + oy);
  }
  // Stronger than white and black would need: the fur's own tints are nearer its colour.
  fibres.draw(lightCtx, darkCtx, (s) =>
    Math.min(Math.abs(s) * (s > 0 ? 1 : 0.8), s > 0 ? 0.4 : 0.45),
  );
  return { light, dark };
}

const toPng = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Plush: could not encode the fur"))),
      "image/png",
    ),
  );

/** Decodes an image URL so the browser has it ready to draw. Failures are ignored: the image still loads when used. */
const decode = (url: string) => {
  const image = new Image();
  image.src = url;
  return image.decode().catch(() => {});
};

// -------------------------------------------------------------------- saved

/**
 * Paintings are kept in the browser's Cache Storage between visits, so a
 * returning visitor's fur shows at once instead of being painted again. Bump
 * the version when the painting code changes, so old paintings are dropped.
 */
const SAVED = "plush-fur-v1";
/** More saved paintings than this (window sizes add up) and the store starts over. */
const SAVED_MAX = 400;

let store: Promise<Cache | null> | undefined;
const savedStore = () =>
  (store ??= (async () => {
    try {
      if (!("caches" in window)) return null; // http on another machine: no Cache Storage
      for (const name of await caches.keys())
        if (name.startsWith("plush-fur-") && name !== SAVED) await caches.delete(name);
      const cache = await caches.open(SAVED);
      if ((await cache.keys()).length > SAVED_MAX) {
        await caches.delete(SAVED);
        return await caches.open(SAVED);
      }
      return cache;
    } catch {
      return null; // private windows and storage limits: just paint
    }
  })());

const savedUrl = (key: string, part: string) => `/__plush/${encodeURIComponent(key)}/${part}`;

/** The saved images for `key`, decoded and ready, or null when there are none. */
async function loadSaved(key: string, parts: string[]) {
  const cache = await savedStore();
  if (!cache) return null;
  try {
    const found = await Promise.all(parts.map((part) => cache.match(savedUrl(key, part))));
    if (found.some((r) => !r)) return null;
    const blobs = await Promise.all(found.map((r) => r!.blob()));
    const urls = blobs.map((blob) => URL.createObjectURL(blob));
    await Promise.all(urls.map(decode));
    return { urls, meta: found[0]!.headers.get("x-plush") ?? "" };
  } catch {
    return null;
  }
}

/** Keeps freshly painted images for the next visit. Failures only mean painting again next time. */
async function save(key: string, parts: string[], blobs: Blob[], meta = "") {
  const cache = await savedStore();
  if (!cache) return;
  try {
    await Promise.all(
      parts.map((part, i) =>
        cache.put(savedUrl(key, part), new Response(blobs[i], { headers: { "content-type": "image/png", "x-plush": meta } })),
      ),
    );
  } catch {}
}

// ------------------------------------------------------------------- queue

/**
 * Paintings run one at a time in idle moments, so a page of plush controls
 * never paints them all in one frame. Each is cached by everything that shapes
 * it and shared by every surface that matches.
 */
interface CacheEntry {
  painting: Promise<Painting>;
  users: number;
  release?: ReturnType<typeof setTimeout>;
}

const cache = new Map<string, CacheEntry>();
const jobs: (() => void)[] = [];
let draining = false;

const idle = (run: (deadline?: IdleDeadline) => void) =>
  "requestIdleCallback" in window
    ? window.requestIdleCallback(run, { timeout: 120 })
    : setTimeout(run, 16);

/** Time a batch of paintings may take in one go, when the browser gives no deadline (ms). */
const BATCH_MS = 12;

function drain() {
  if (draining) return;
  draining = true;
  idle((deadline) => {
    draining = false;
    // As many as fit in the idle moment, never fewer than one: one per moment
    // left a page of controls bare for a second.
    const end = performance.now() + BATCH_MS;
    do jobs.shift()?.();
    while (jobs.length && (deadline && !deadline.didTimeout ? deadline.timeRemaining() > 2 : performance.now() < end));
    if (jobs.length) drain();
  });
}

function schedule<T>(work: () => Promise<T>) {
  return new Promise<T>((resolve, reject) => {
    // A job that throws must not stall the ones behind it.
    jobs.push(() => {
      try {
        work().then(resolve, reject);
      } catch (error) {
        reject(error);
      }
    });
    drain();
  });
}

const PARTS = ["mask", "light", "dark"];

function acquire(spec: SurfaceSpec) {
  const key = Object.values(spec).join(":");
  let entry = cache.get(key);
  if (!entry) {
    entry = {
      users: 0,
      painting: loadSaved(key, PARTS).then(
        (saved) =>
          (saved && {
            mask: saved.urls[0]!,
            light: saved.urls[1]!,
            dark: saved.urls[2]!,
            margin: Number(saved.meta) || 0,
            saved: true,
          }) ||
          schedule(async () => {
            const { mask, light, dark, margin } = paintSurface(spec);
            const blobs = await Promise.all([mask, light, dark].map(toPng));
            const urls = blobs.map((blob) => URL.createObjectURL(blob));
            // Decoded before anyone shows them, so swapping paintings never blinks.
            await Promise.all(urls.map(decode));
            void save(key, PARTS, blobs, String(margin));
            const [maskUrl = "", lightUrl = "", darkUrl = ""] = urls;
            return { mask: maskUrl, light: lightUrl, dark: darkUrl, margin };
          }),
      ),
    };
    cache.set(key, entry);
    // A failed painting is forgotten, so the next surface of that size tries again.
    entry.painting.catch(() => cache.delete(key));
  }
  clearTimeout(entry.release);
  entry.users++;
  return { key, painting: entry.painting };
}

function release(key: string) {
  const entry = cache.get(key);
  if (!entry || --entry.users > 0) return;
  entry.release = setTimeout(() => {
    cache.delete(key);
    entry.painting.then(
      ({ mask, light, dark }) => {
        for (const url of [mask, light, dark]) URL.revokeObjectURL(url);
      },
      () => {},
    );
  }, RELEASE_AFTER);
}

let turn = 0;

/** The nap tile's lit and shadowed fibres, as image URLs. */
interface Nap {
  light: string;
  dark: string;
}

const naps = new Map<number, Promise<Nap>>();
const napFor = (dpr: number) => {
  let nap = naps.get(dpr);
  if (!nap) {
    naps.set(
      dpr,
      (nap = loadSaved(`nap:${dpr}`, ["light", "dark"]).then(
        (saved) =>
          (saved && { light: saved.urls[0]!, dark: saved.urls[1]! }) ||
          schedule(async () => {
            const { light, dark } = paintNap(dpr);
            const blobs = await Promise.all([light, dark].map(toPng));
            const urls = blobs.map((blob) => URL.createObjectURL(blob));
            await Promise.all(urls.map(decode));
            void save(`nap:${dpr}`, ["light", "dark"], blobs);
            const [lightUrl = "", darkUrl = ""] = urls;
            return { light: lightUrl, dark: darkUrl };
          }),
      )),
    );
    // A failed tile is forgotten, so the next surface tries again.
    nap.catch(() => naps.delete(dpr));
  }
  return nap;
};

/**
 * The corner radius, in pixels, of `element`'s padding box, which is `width`
 * by `height` (the box the fur fills). `rounded-full` and percentages become
 * the largest the box allows, and a border narrows the radius inside it.
 */
function radiusOf(element: HTMLElement, width: number, height: number) {
  const style = getComputedStyle(element);
  const value = style.borderTopLeftRadius.split(" ")[0] ?? "0";
  const number = parseFloat(value) || 0;
  const outer = value.endsWith("%")
    ? (number / 100) *
      (Math.min(width, height) + 2 * (parseFloat(style.borderLeftWidth) || 0))
    : number;
  const px = outer - (parseFloat(style.borderLeftWidth) || 0);
  return clamp(px, 0, Math.min(width, height) / 2);
}

// -------------------------------------------------------------- PlushFur

/**
 * The tints the fibres take, both from the fur's own colour. Shadowed fibres
 * are darker and a little richer, and pale fur shades softly instead of going
 * grey. Lit fibres are lighter in the same hue, so dark and saturated fur keeps
 * its colour instead of frosting white. `--plush-shade` and `--plush-sheen`
 * override them. Browsers without relative colours mix toward black and white.
 *
 * Each tint is the layer's `color`, filled in with an inset shadow rather than
 * a background, so contrast checkers read the fur's own colour behind text
 * instead of a masked tint they cannot see through.
 */
const TINT_CSS = `@layer components {
  [data-slot="plush-fur-shade"] {
    color: var(--plush-shade, color-mix(in oklab, var(--plush-color, var(--card)) 48%, black));
  }
  [data-slot="plush-fur-sheen"] {
    color: var(--plush-sheen, color-mix(in oklab, var(--plush-color, var(--card)) 55%, white));
  }
  @supports (color: oklch(from red l c h)) {
    [data-slot="plush-fur-shade"] {
      color: var(--plush-shade, oklch(from var(--plush-color, var(--card)) calc(l * (0.4 + l * 0.3)) calc(c * 1.35) h));
    }
    [data-slot="plush-fur-sheen"] {
      color: var(--plush-sheen, oklch(from var(--plush-color, var(--card)) calc(l + (1 - l) * 0.45) calc(c * 0.85) h));
    }
  }
}`;

/** Masks an element with the given images, one mask layer each. */
function maskWith(element: HTMLElement, ...urls: string[]) {
  const value = urls.map((url) => `url(${url})`).join(", ");
  element.style.setProperty("mask-image", value);
  element.style.setProperty("-webkit-mask-image", value);
}

/** Shows the shadow under a painting, in the painting's shape. */
function dressShadow(under: HTMLElement, painting: Painting) {
  maskWith(under, painting.mask);
  under.style.inset = `${-painting.margin}px`;
  under.style.opacity = "1";
}

/** The tint a shade or sheen layer is filled with, or `fallback` without one. */
const tintOf = (element: HTMLElement | null, fallback: string) =>
  element ? getComputedStyle(element).color : fallback;

export interface PlushFurProps extends Omit<
  React.ComponentProps<"span">,
  "children"
> {
  /** Fibre length. 0 is shorn felt, 1 plush, 2 shaggy. Default 1. */
  fur?: number;
  /** How domed the surface looks. 0 is flat felt, 1 a full cushion. Default 1. */
  puff?: number;
  /** Picks the fibres. Same-sized surfaces with the same seed share one painting. By default neighbours take turns among three. */
  seed?: number;
  /** Moving the pointer over the surface brushes the pile, leaving a trail that settles. Default true. */
  brush?: boolean;
  /** A soft shadow under the fur, as if it sits on the page. Default true. */
  shadow?: boolean;
}

/**
 * The fur layer. Place it as the first child of a `relative isolate` element
 * with rounded corners: when it paints, it reads that element's size and
 * corner radius and grows fur in its shape, behind the element's other
 * children. It paints again when the size changes, but not for a change of
 * corner radius alone, so give it a new `key` when the element's corners
 * change. The fur's colour is `--plush-color`, read from the element or any
 * ancestor, so a class like `[--plush-color:var(--color-rose-400)]` on the
 * element sets it, and a state class can change it with a transition.
 *
 * Until the painting is ready (and on the server) the element shows a smooth
 * puffed shape in the same colour, so nothing jumps when the fur arrives.
 */
function PlushFur({
  fur = 1,
  puff = 1,
  seed,
  brush = true,
  shadow = true,
  className,
  style,
  ref,
  ...props
}: PlushFurProps) {
  const layerRef = React.useRef<HTMLSpanElement>(null);
  const baseRef = React.useRef<HTMLSpanElement>(null);
  const furRef = React.useRef<HTMLSpanElement>(null);
  const shadeRef = React.useRef<HTMLSpanElement>(null);
  const sheenRef = React.useRef<HTMLSpanElement>(null);
  const shadowRef = React.useRef<HTMLSpanElement>(null);
  // The painting on show, so a shadow switched on later can wear it too.
  const shownRef = React.useRef<Painting | null>(null);
  React.useImperativeHandle(ref, () => layerRef.current as HTMLSpanElement);

  // Paint for the element's size, and repaint when it settles on a new one.
  React.useEffect(() => {
    const layer = layerRef.current;
    const host = layer?.parentElement;
    const coat = furRef.current;
    const base = baseRef.current;
    const shade = shadeRef.current;
    const sheen = sheenRef.current;
    if (!layer || !host || !coat || !base || !shade || !sheen) return;
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    // Painted on the client only, so a seed picked here never differs from the server's markup.
    const fibres = seed ?? (turn++ % SEEDS) + 1;
    let held: string | undefined;
    let wanted = "";
    let timer: ReturnType<typeof setTimeout> | undefined;
    let alive = true;

    const mounted = performance.now();
    const apply = (painting: Painting, nap: Nap) => {
      // Saved from an earlier visit, or ready almost at once: show the fur
      // straight away, rather than fading over from the smooth stand-in
      const instant = !held && (!!painting.saved || performance.now() - mounted < INSTANT_MS);
      if (instant) coat.style.transition = base.style.transition = "none";
      maskWith(coat, painting.mask);
      maskWith(shade, painting.dark, nap.dark);
      maskWith(sheen, painting.light, nap.light);
      coat.style.inset = `${-painting.margin}px`;
      coat.style.opacity = "1";
      base.style.opacity = "0";
      // Read now, not when the effect ran: the shadow may have been switched on since.
      const under = shadowRef.current;
      if (under) dressShadow(under, painting);
      shownRef.current = painting;
      if (instant)
        requestAnimationFrame(() => requestAnimationFrame(() => {
          coat.style.transition = base.style.transition = ""; // colour changes still fade
        }));
    };

    const paint = () => {
      // The padding box: the fur's layers fill it, inside any border.
      const width = Math.round(host.clientWidth);
      const height = Math.round(host.clientHeight);
      if (!width || !height) return;
      const spec: SurfaceSpec = {
        width,
        height,
        radius: Math.round(radiusOf(host, width, height)),
        fur: clamp(fur, 0, 3),
        puff: clamp(puff, 0, 1.5),
        seed: fibres,
        dpr,
      };
      const { key, painting } = acquire(spec);
      if (key === held) return release(key);
      wanted = key;
      Promise.all([painting, napFor(dpr)]).then(
        ([result, nap]) => {
          if (!alive || wanted !== key) return release(key);
          apply(result, nap);
          if (held) release(held);
          held = key;
        },
        () => release(key),
      );
    };

    // Wait for a resize to settle, so dragging a window does not paint every size on the way.
    const resized = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(paint, 150);
    });
    // Paint once the surface comes near the screen, so a long page paints what is seen first.
    const near = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        near.disconnect();
        paint();
        resized.observe(host);
      },
      { rootMargin: PAINT_MARGIN },
    );
    near.observe(host);
    return () => {
      alive = false;
      clearTimeout(timer);
      near.disconnect();
      resized.disconnect();
      if (held) release(held);
      shownRef.current = null;
    };
  }, [fur, puff, seed]);

  // A shadow switched on after the fur painted wears the painting already on show.
  React.useEffect(() => {
    const under = shadowRef.current;
    const painting = shownRef.current;
    if (shadow && under && painting) dressShadow(under, painting);
  }, [shadow]);

  // Brushing: the pointer combs the pile, lighter one way and darker the other, and it settles back.
  React.useEffect(() => {
    const host = layerRef.current?.parentElement;
    const coat = furRef.current;
    if (!brush || !host || !coat) return;
    const reduced = window.matchMedia(REDUCED_MOTION);
    let canvas: HTMLCanvasElement | undefined;
    let ctx: CanvasRenderingContext2D | null = null;
    let last: { x: number; y: number } | undefined;
    // The comb for the current stroke: each tooth keeps its place across the
    // stroke, its strength and its width, so its streak runs on from move to move.
    let comb: { across: number; alpha: number; width: number }[] = [];
    // The fur's own lit and shadowed tints, read when a stroke starts.
    let tints = { light: "white", dark: "black" };
    let frame = 0;
    let touched = 0;
    let previous = 0;
    let scale = 1;

    const ensure = () => {
      const width = coat.offsetWidth;
      const height = coat.offsetHeight;
      scale = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      if (!canvas) {
        canvas = document.createElement("canvas");
        canvas.setAttribute("aria-hidden", "true");
        canvas.style.cssText =
          "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
        coat.append(canvas);
      }
      const w = Math.round(width * scale);
      const h = Math.round(height * scale);
      // A new canvas is already 300 by 150, so a coat of that size still needs its context here.
      if (!ctx || canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        ctx = canvas.getContext("2d");
        ctx?.setTransform(scale, 0, 0, scale, 0, 0);
      }
      return ctx;
    };

    const fade = (time: number) => {
      if (!ctx || !canvas) return;
      if (time - touched > BRUSH_IDLE) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        frame = previous = 0;
        return;
      }
      // Faded by the time that passed, so a 120 Hz screen and a throttled one settle alike.
      const frames = previous
        ? Math.min(time - previous, 100) / (1000 / 60)
        : 1;
      previous = time;
      ctx.globalCompositeOperation = "destination-out";
      ctx.globalAlpha = 1 - (1 - BRUSH_FADE) ** frames;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = "source-over";
      frame = requestAnimationFrame(fade);
    };

    const onMove = (event: PointerEvent) => {
      if (event.pointerType === "touch" || reduced.matches) return;
      const c = ensure();
      if (!c) return;
      const box = coat.getBoundingClientRect();
      const x = ((event.clientX - box.left) / box.width) * coat.offsetWidth;
      const y = ((event.clientY - box.top) / box.height) * coat.offsetHeight;
      if (!last) {
        tints = {
          light: tintOf(sheenRef.current, "white"),
          dark: tintOf(shadeRef.current, "black"),
        };
        comb = Array.from({ length: BRUSH_TEETH }, (_, i) => ({
          across: i / (BRUSH_TEETH - 1) - 0.5 + (Math.random() - 0.5) * 0.06,
          alpha: 0.4 + Math.random() * 0.6,
          width: 0.6 + Math.random() * 0.8,
        }));
      } else {
        const dx = x - last.x;
        const dy = y - last.y;
        const length = Math.hypot(dx, dy);
        // A slow pointer adds up its moves until they make a stroke worth drawing.
        if (length <= 0.5) return;
        const [share, min, max] = BRUSH_WIDTH;
        const width = clamp(
          Math.min(host.offsetWidth, host.offsetHeight) * share,
          min,
          max,
        );
        // Combing down and right lays the fibres toward the light; the other way raises them into shadow.
        const sheen = (dx * 0.6 + dy * 0.8) / length;
        const ux = dx / length;
        const uy = dy / length;
        const strength = BRUSH_STRENGTH * Math.min(Math.abs(sheen) + 0.35, 1);
        c.strokeStyle = sheen > 0 ? tints.light : tints.dark;
        c.lineCap = "round";
        // A faint band first, so the combed strip reads as one change of sheen.
        c.globalAlpha = strength * 0.08;
        c.lineWidth = width * 0.8;
        c.beginPath();
        c.moveTo(last.x, last.y);
        c.lineTo(x, y);
        c.stroke();
        // The comb's streaks, fading toward its sides, like fingers through pile. Some
        // skip each move and each starts and stops a little off, so they never tile.
        for (const tooth of comb) {
          if (Math.random() < BRUSH_GAPS) continue;
          const across = tooth.across * width;
          const edge = 1 - Math.abs(across) / (width / 2 + 1);
          const from = (Math.random() - 0.5) * 0.6 * length;
          const to = (Math.random() - 0.5) * 0.6 * length;
          c.globalAlpha = strength * edge * tooth.alpha;
          c.lineWidth = tooth.width;
          c.beginPath();
          c.moveTo(
            last.x - uy * across + ux * from,
            last.y + ux * across + uy * from,
          );
          c.lineTo(x - uy * across + ux * to, y + ux * across + uy * to);
          c.stroke();
        }
      }
      last = { x, y };
      touched = performance.now();
      if (!frame) frame = requestAnimationFrame(fade);
    };
    const onLeave = () => {
      last = undefined;
    };

    host.addEventListener("pointermove", onMove);
    host.addEventListener("pointerleave", onLeave);
    return () => {
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
      cancelAnimationFrame(frame);
      canvas?.remove();
    };
  }, [brush]);

  // Fades between the smooth stand-in and the painted coat, and between colours.
  const fade = "transition-[background-color,opacity] duration-300 ease-out";
  // The shadowed and lit fibres: masked by the painting and the nap tile.
  const tint =
    "absolute inset-0 [box-shadow:inset_0_0_0_9999px_currentColor] transition-[color] duration-300 ease-out [mask-size:100%_100%,var(--plush-nap)_var(--plush-nap)] [-webkit-mask-size:100%_100%,var(--plush-nap)_var(--plush-nap)]";
  return (
    <span
      ref={layerRef}
      aria-hidden
      data-slot="plush-fur"
      className={cn(
        "pointer-events-none absolute inset-0 -z-10 rounded-[inherit]",
        className,
      )}
      style={style}
      {...props}
    >
      {shadow && (
        // Blurred on a wrapper: a filter on the masked layer itself would be masked away.
        <span className="absolute inset-0 translate-y-[4%] rounded-[inherit] blur-[6px]">
          <span
            ref={shadowRef}
            data-slot="plush-fur-shadow"
            className="absolute inset-0 rounded-[inherit] bg-black/30 [mask-size:100%_100%] opacity-0 transition-opacity duration-300 ease-out [-webkit-mask-size:100%_100%] dark:bg-black/60"
          />
        </span>
      )}
      <span
        ref={baseRef}
        data-slot="plush-fur-base"
        // A smooth stand-in for the painting: lit from the top left, falling off at the rim.
        className={`absolute inset-0 rounded-[inherit] bg-[var(--plush-color,var(--card))] shadow-[inset_4px_6px_10px_-4px_oklch(1_0_0/0.35),inset_-4px_-8px_14px_-6px_oklch(0_0_0/0.35),0_6px_14px_-6px_oklch(0_0_0/0.35)] ${fade}`}
      />
      <span
        ref={furRef}
        data-slot="plush-fur-coat"
        className={`absolute inset-0 overflow-hidden bg-[var(--plush-color,var(--card))] [mask-size:100%_100%] opacity-0 [-webkit-mask-size:100%_100%] ${fade}`}
        style={{ "--plush-nap": `${NAP_SIZE}px` } as React.CSSProperties}
      >
        {/* Shadowed fibres, in a darker tint of the fur rather than grey. */}
        <span ref={shadeRef} data-slot="plush-fur-shade" className={tint} />
        {/* Lit fibres, in a lighter tint of the fur rather than white. */}
        <span ref={sheenRef} data-slot="plush-fur-sheen" className={tint} />
      </span>
      <style href="plush" precedence="medium">
        {TINT_CSS}
      </style>
    </span>
  );
}

// ------------------------------------------------------------------ Plush

export interface PlushProps
  extends
    React.ComponentProps<"div">,
    Pick<PlushFurProps, "fur" | "puff" | "seed" | "brush" | "shadow"> {
  /** Render the one child element (a link, a button) with fur instead of a div. Default false. */
  asChild?: boolean;
}

/**
 * A surface made of fur. Give it a size and rounded corners with classes and
 * set its colours with `--plush-color` (the fur) and `--plush-ink` (text and
 * icons on it). Both default to the theme's card colours.
 */
function Plush({
  fur,
  puff,
  seed,
  brush,
  shadow,
  asChild = false,
  className,
  children,
  ...props
}: PlushProps) {
  const Comp = asChild ? Slot.Root : "div";
  return (
    <Comp
      data-slot="plush"
      className={cn(
        "relative isolate rounded-3xl text-[var(--plush-ink,var(--card-foreground))]",
        className,
      )}
      {...props}
    >
      <PlushFur
        fur={fur}
        puff={puff}
        seed={seed}
        brush={brush}
        shadow={shadow}
      />
      <Slot.Slottable>{children}</Slot.Slottable>
    </Comp>
  );
}

// ------------------------------------------------------------ PlushStitch

export type PlushStitchProps = React.ComponentProps<"span">;

/**
 * Embroiders its children: icons and short labels come out slightly raised,
 * with thread running through them and a soft shadow where they sit on the
 * fur. They keep their own colour, so set it with `color` or a text class.
 */
function PlushStitch({
  className,
  style,
  children,
  ...props
}: PlushStitchProps) {
  const id = `plush-stitch-${React.useId().replace(/[^\w-]/g, "")}`;
  return (
    <span
      data-slot="plush-stitch"
      className={cn(
        "relative inline-flex items-center justify-center [filter:var(--plush-stitch)]",
        // Forced colours draw text on a plain backplate, which the thread filter would streak.
        "forced-colors:[filter:none]",
        className,
      )}
      style={
        { "--plush-stitch": `url(#${id})`, ...style } as React.CSSProperties
      }
      {...props}
    >
      {/* Sized with a class too, so icon-sizing rules like [&_svg]:size-5 on a parent leave it at zero. */}
      <svg
        aria-hidden
        width="0"
        height="0"
        className="pointer-events-none absolute size-0"
      >
        <filter
          id={id}
          x="-20%"
          y="-20%"
          width="140%"
          height="140%"
          colorInterpolationFilters="sRGB"
        >
          {/* Thread: fine streaks that roughen the edge a little and run through the fill. */}
          <feTurbulence
            type="fractalNoise"
            baseFrequency="1.1 0.35"
            numOctaves={1}
            seed={4}
            result="thread"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="thread"
            scale={1.2}
            xChannelSelector="R"
            yChannelSelector="G"
            result="sewn"
          />
          {/* Raised: light catches the top-left of each stitch. */}
          <feGaussianBlur in="SourceAlpha" stdDeviation={0.9} result="height" />
          <feSpecularLighting
            in="height"
            surfaceScale={2}
            specularConstant={0.9}
            specularExponent={14}
            lightingColor="white"
            result="gloss"
          >
            <feDistantLight azimuth={225} elevation={50} />
          </feSpecularLighting>
          <feComposite
            in="gloss"
            in2="sewn"
            operator="in"
            result="glossOnThread"
          />
          <feColorMatrix
            in="thread"
            type="matrix"
            values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.9 -0.35"
            result="grooves"
          />
          <feComposite
            in="grooves"
            in2="sewn"
            operator="in"
            result="groovesOnThread"
          />
          <feComposite
            in="sewn"
            in2="glossOnThread"
            operator="arithmetic"
            k2={1}
            k3={0.35}
            result="lit"
          />
          <feBlend
            in="groovesOnThread"
            in2="lit"
            mode="multiply"
            result="stitched"
          />
          {/* Where the stitches press into the fur. */}
          <feGaussianBlur in="SourceAlpha" stdDeviation={0.8} />
          <feOffset dy={1} />
          <feComponentTransfer result="dent">
            <feFuncA type="linear" slope={0.45} />
          </feComponentTransfer>
          <feMerge>
            <feMergeNode in="dent" />
            <feMergeNode in="stitched" />
          </feMerge>
        </filter>
      </svg>
      {children}
    </span>
  );
}

export { Plush, PlushFur, PlushStitch, radiusOf };

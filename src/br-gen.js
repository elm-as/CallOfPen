// Seeded generation for the Warzone-XL map. Nothing here draws anything of its own: every shape
// goes through the level builder's primitives (box / slab / wallX / wallZ / stairs / rail / cyl),
// so the map stays inside the ink art direction by construction.
//
// The project has no deterministic RNG (util.js only wraps Math.random), and a battle royale needs
// one: the POI skeleton is fixed but the interiors and loot are rolled per match from a seed, and a
// seed has to be reproducible to debug a layout.
import { TAU } from './util.js';

// mulberry32: 32-bit state, good enough distribution for level dressing, 4 lines long
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Rng {
  constructor(seed) { this.next = mulberry32(seed); }
  f(a = 0, b = 1) { return a + this.next() * (b - a); }
  i(a, b) { return Math.floor(this.f(a, b + 1)); }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
  chance(p) { return this.next() < p; }
  angle() { return this.next() * TAU; }
  // a child generator, so adding a POI does not reshuffle every other POI's interior
  fork(salt) { return new Rng((Math.floor(this.next() * 0x7fffffff) ^ (salt * 2654435761)) >>> 0); }
}

// Stair geometry the builder's `stairs` helper produces, restated so callers can do the maths:
// one flight of FLOOR_STEPS treads rises exactly FLOOR_H and eats STAIR_RUN metres of floor.
export const FLOOR_H = 4;
export const FLOOR_STEPS = 14;
export const STAIR_RUN = FLOOR_STEPS * 0.45;   // 6.3 m

// ---------------------------------------------------------------------------
// A floor slab with a rectangular hole cut out of it, for stairwells and light
// wells. Composed from up to four plain slabs so it stays ordinary merged ink
// geometry with ordinary box colliders.
// ---------------------------------------------------------------------------
export function slabHole(B, x1, z1, x2, z2, y, t, hole, o = {}) {
  if (!hole) { B.slab(x1, z1, x2, z2, y, t, o); return; }
  const h = hole;
  if (h.z1 > z1) B.slab(x1, z1, x2, h.z1, y, t, o);
  if (h.z2 < z2) B.slab(x1, h.z2, x2, z2, y, t, o);
  if (h.x1 > x1) B.slab(x1, Math.max(z1, h.z1), h.x1, Math.min(z2, h.z2), y, t, o);
  if (h.x2 < x2) B.slab(h.x2, Math.max(z1, h.z1), x2, Math.min(z2, h.z2), y, t, o);
}

// Door and window openings for one wall run, in that wall's own axis coordinates.
// Ground floors always get a door, otherwise bots would have nowhere to path through.
function openings(rng, a1, a2, ground) {
  const gaps = [];
  const len = a2 - a1;
  if (ground && len > 6) {
    const c = rng.f(a1 + 2.6, a2 - 2.6);
    gaps.push([c - 1.4, c + 1.4, 0, 2.7]);
  }
  const n = Math.max(0, Math.floor(len / 5.5));
  for (let i = 0; i < n; i++) {
    if (!rng.chance(0.62)) continue;
    const c = a1 + (i + 0.5) * (len / n);
    gaps.push([c - 1.15, c + 1.15, 1.35, 2.75]);
  }
  return gaps;
}

// ---------------------------------------------------------------------------
// A walkable multi-storey building: outer walls with doors and windows, a floor
// slab per storey with a stairwell hole, one flight of stairs per storey, and a
// roof you can reach and fight on.
// ---------------------------------------------------------------------------
export function building(B, rng, o) {
  const { box, slab, wallX, wallZ, stairs, rail } = B;
  const { x, z, w, d, floors = 2, ink, roofInk } = o;
  const T = o.thick ?? 0.5;
  const x1 = x - w / 2, x2 = x + w / 2, z1 = z - d / 2, z2 = z + d / 2;
  const wo = { ink };

  // A staircase needs STAIR_RUN of clear floor plus landings; below that the building is a
  // single-storey shed, which still reads fine and keeps the nav grid honest.
  const canStair = w > STAIR_RUN + 3.2 && d > 5;
  const n = canStair ? floors : 1;

  // Stairwell hugging the -x wall. The hole has to line up with the flight underneath it (the
  // builder centres a '+x' flight on z, 2.2 m wide) and has to STOP at the top tread, otherwise
  // you walk off the last step into the hole instead of onto a landing.
  const sx = x1 + 1.0, sz = z1 + 2.0;
  const hole = canStair ? { x1: sx - 0.6, z1: sz - 1.5, x2: sx + STAIR_RUN, z2: sz + 1.5 } : null;

  box(x, -0.4, z, w, 0.4, d, { ink });                    // ground pad, so interiors are not on bare dirt
  for (let f = 0; f < n; f++) {
    const y = f * FLOOR_H;
    const ground = f === 0;
    wallX(x1, x2, z1, y, FLOOR_H, T, openings(rng, x1, x2, ground), wo);
    wallX(x1, x2, z2, y, FLOOR_H, T, openings(rng, x1, x2, ground), wo);
    wallZ(z1, z2, x1, y, FLOOR_H, T, openings(rng, z1, z2, ground), wo);
    wallZ(z1, z2, x2, y, FLOOR_H, T, openings(rng, z1, z2, ground), wo);
    if (f > 0) slabHole(B, x1, z1, x2, z2, y, 0.35, hole, { ink });
    if (canStair && f < n) stairs(sx, y, sz, '+x', FLOOR_STEPS, 2.2, { ink });
    // an interior partition or two, for rooms to clear rather than one open box
    if (w > 11 && rng.chance(0.75)) {
      const px = rng.f(x1 + 4, x2 - 4);
      if (Math.abs(px - sx) > STAIR_RUN + 2) wallZ(z1, z2, px, y, FLOOR_H, 0.4, openings(rng, z1, z2, true), wo);
    }
  }
  // roof: walkable, with a low parapet so it plays as a sniper deck
  const ry = n * FLOOR_H;
  slabHole(B, x1, z1, x2, z2, ry, 0.35, hole, { ink: roofInk ?? ink });
  rail(x1 + 0.3, z1 + 0.3, x2 - 0.3, z1 + 0.3, ry, { ink });
  rail(x1 + 0.3, z2 - 0.3, x2 - 0.3, z2 - 0.3, ry, { ink });
  rail(x1 + 0.3, z1 + 0.3, x1 + 0.3, z2 - 0.3, ry, { ink });
  rail(x2 - 0.3, z1 + 0.3, x2 - 0.3, z2 - 0.3, ry, { ink });
  return { x1, z1, x2, z2, top: ry, floors: n };
}

// ---------------------------------------------------------------------------
// Scattered waist-high cover across a rectangle: crates, barriers, barrels.
// This is what makes an open POI playable rather than a shooting gallery.
// ---------------------------------------------------------------------------
export function coverField(B, rng, o) {
  const { box, cyl } = B;
  const { x1, z1, x2, z2, density = 0.0035, ink, avoid } = o;
  const area = (x2 - x1) * (z2 - z1);
  const n = Math.max(1, Math.round(area * density));
  for (let i = 0; i < n; i++) {
    const cx = rng.f(x1, x2), cz = rng.f(z1, z2);
    if (avoid && avoid(cx, cz)) continue;
    const kind = rng.next();
    if (kind < 0.45) {                                   // crate, sometimes stacked
      const s = rng.f(1.1, 1.9);
      box(cx, 0, cz, s, s, s, { ink });
      if (rng.chance(0.3)) box(cx + rng.f(-0.3, 0.3), s, cz + rng.f(-0.3, 0.3), s * 0.85, s * 0.85, s * 0.85, { ink });
    } else if (kind < 0.72) {                             // concrete barrier
      const len = rng.f(3, 6.5), along = rng.chance(0.5);
      box(cx, 0, cz, along ? len : 0.7, 1.15, along ? 0.7 : len, { ink });
    } else if (kind < 0.9) {                              // barrel
      cyl(cx, 0, cz, rng.f(0.45, 0.62), rng.f(1.1, 1.5), { ink, seg: 10 });
    } else {                                              // sandbag stack
      box(cx, 0, cz, rng.f(2.2, 3.4), 1.0, rng.f(1.2, 1.8), { ink });
    }
  }
}

// A stack of shipping containers: the vertical playground idiom from the original Warzone map.
export function containerStack(B, rng, x, z, o = {}) {
  const { box } = B;
  const ink = o.ink, h = 2.6, w = 2.6;
  const levels = o.levels ?? rng.i(1, 3);
  for (let i = 0; i < levels; i++) {
    const len = rng.f(6, 12);
    const rot = rng.chance(0.5);
    const ox = i === 0 ? 0 : rng.f(-1.2, 1.2), oz = i === 0 ? 0 : rng.f(-1.2, 1.2);
    box(x + ox, i * h, z + oz, rot ? len : w, h, rot ? w : len, { ink });
  }
  return levels * h;
}

// Ground is emitted one tile at a time so each chunk owns its own slab and can be culled;
// a single kilometre-wide plate would sit in every frustum forever.
export function groundTiles(B, x1, z1, x2, z2, tile, o = {}) {
  for (let z = z1; z < z2; z += tile) {
    const ze = Math.min(z + tile, z2);
    for (let x = x1; x < x2; x += tile) {
      const xe = Math.min(x + tile, x2);
      B.box((x + xe) / 2, -1, (z + ze) / 2, xe - x, 1, ze - z, o);
    }
  }
}

// Road markings: flat, non-colliding ink on the ground, the same trick the airstrip uses.
export function roadMarks(B, rng, o) {
  const { slab } = B;
  const { x1, z1, x2, z2, ink, axis = 'x', step = 12 } = o;
  if (axis === 'x') {
    const cz = (z1 + z2) / 2;
    for (let x = x1; x <= x2; x += step) slab(x - 2.4, cz - 0.4, x + 2.4, cz + 0.4, 0.08, 0.04, { ink, noCollide: true });
  } else {
    const cx = (x1 + x2) / 2;
    for (let z = z1; z <= z2; z += step) slab(cx - 0.4, z - 2.4, cx + 0.4, z + 2.4, 0.08, 0.04, { ink, noCollide: true });
  }
}

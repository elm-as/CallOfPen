// The named landmarks of the Warzone-XL map. Each one is a parameterised set piece: the skeleton
// (where it sits, how big it is) is fixed in br-map.js so the place stays memorable and readable on
// the minimap, while the dressing inside is rolled from the match seed.
//
// The military pieces (warehouse, control tower, container yard, FOB, airstrip) are the shapes the
// original 190 m Warzone map already used, lifted out of their hardcoded coordinates so they can be
// dropped anywhere. The school pieces are new, and together they are what makes this Call of *Pen*.
import { INK } from './render.js';
import { building, coverField, containerStack, slabHole, roadMarks, FLOOR_H, FLOOR_STEPS, STAIR_RUN } from './br-gen.js';

const OR = INK.ORANGE, RD = INK.RED, BK = INK.BLACK, BL = INK.BLUE, GR = INK.GREEN;

// ---------------------------------------------------------------------------
// LA PISTE - an airstrip: flat, deadly to cross, with hangars off to one side
// ---------------------------------------------------------------------------
export function airstrip(B, rng, o) {
  const { slab, box, spawn, pickup } = B;
  const { x, z, w = 44, d = 300 } = o;
  slab(x - w / 2, z - d / 2, x + w / 2, z + d / 2, 0.05, 0.05, { ink: BK, noCollide: true });
  // centre line plus threshold bars, the markings that make it read as a runway
  for (let t = z - d / 2 + 10; t <= z + d / 2 - 10; t += 14) slab(x - 0.7, t - 3, x + 0.7, t + 3, 0.08, 0.04, { ink: OR, noCollide: true });
  for (const end of [z - d / 2 + 5, z + d / 2 - 5]) {
    for (let i = -3; i <= 3; i++) slab(x + i * 4 - 1, end - 5, x + i * 4 + 1, end + 5, 0.08, 0.04, { ink: OR, noCollide: true });
  }
  // a handful of wrecks, the only cover on the whole strip
  for (let i = 0; i < 6; i++) {
    const wx = x + rng.f(-w / 2 + 4, w / 2 - 4), wz = rng.f(z - d / 2 + 20, z + d / 2 - 20);
    box(wx, 0, wz, rng.f(5, 9), rng.f(1.6, 2.6), rng.f(2.2, 3.2), { ink: BK });
    if (rng.chance(0.5)) box(wx, 0, wz + rng.f(-9, 9), 2.2, 1.2, rng.f(6, 11), { ink: BK });
  }
  spawn(x - w / 2 - 6, 0, z - d / 4); spawn(x + w / 2 + 6, 0, z + d / 4);
  pickup(x, 0.5, z); pickup(x, 0.5, z + d / 3);
}

// ---------------------------------------------------------------------------
// LE HANGAR - one big hall, roof drops, interior catwalks: the classic Warzone
// hangar, now placeable anywhere
// ---------------------------------------------------------------------------
export function warehouse(B, rng, o) {
  const { box, slab, wallX, wallZ, stairs, rail, ring, spawn, sniper, pickup } = B;
  const { x, z, w = 52, d = 44, h = 12, ink = BK } = o;
  const x1 = x - w / 2, x2 = x + w / 2, z1 = z - d / 2, z2 = z + d / 2;
  box(x, -0.4, z, w, 0.4, d, { ink: BL });
  // shell: a big door in each end wall, service doors on the sides
  wallZ(z1, z2, x1, 0, h, 0.8, [[z - 4, z + 4, 0, 4.5]], { ink });
  wallZ(z1, z2, x2, 0, h, 0.8, [[z - 4, z + 4, 0, 4.5]], { ink });
  wallX(x1, x2, z1, 0, h, 0.8, [[x - 8, x + 8, 0, 9.5]], { ink });
  wallX(x1, x2, z2, 0, h, 0.8, [[x - 8, x + 8, 0, 9.5]], { ink });
  // roof with a gap you can drop through, which is how the hangar plays vertically
  const gap = { x1: x - 6, z1: z - 5, x2: x + 6, z2: z + 5 };
  slabHole(B, x1, z1, x2, z2, h, 0.6, gap, { ink: BL });
  // catwalks down both long sides, reached by a flight in each corner
  const cy = h * 0.55;
  slab(x1 + 0.8, z1 + 0.8, x1 + 4.4, z2 - 0.8, cy, 0.3, { ink: BL });
  slab(x2 - 4.4, z1 + 0.8, x2 - 0.8, z2 - 0.8, cy, 0.3, { ink: BL });
  rail(x1 + 4.4, z1 + 0.8, x1 + 4.4, z2 - 0.8, cy, { ink });
  rail(x2 - 4.4, z1 + 0.8, x2 - 4.4, z2 - 0.8, cy, { ink });
  const steps = Math.round(cy / (4 / FLOOR_STEPS));
  stairs(x1 + 5.0, 0, z1 + 2.6, '-x', steps, 2.2, { ink: BL });
  stairs(x2 - 5.0, 0, z2 - 2.6, '+x', steps, 2.2, { ink: BL });
  // crates on the floor, grapple rings under the roof
  for (let i = 0; i < 7; i++) containerStack(B, rng, rng.f(x1 + 8, x2 - 8), rng.f(z1 + 8, z2 - 8), { ink: OR, levels: rng.i(1, 2) });
  ring(x, h - 1.5, z - d / 4, 'y'); ring(x, h - 1.5, z + d / 4, 'y');
  spawn(x, 0, z); spawn(x1 + 3, cy, z); sniper(x1 + 2.5, cy, z2 - 4); sniper(x2 - 2.5, cy, z1 + 4);
  sniper(x, h, z + d / 3);
  pickup(x1 + 2.5, cy + 0.5, z1 + 6); pickup(x2 - 2.5, cy + 0.5, z2 - 6); pickup(x, 0.5, z);
}

// ---------------------------------------------------------------------------
// TOUR DE CONTROLE - the tallest thing on the map, a stacked sniper perch
// ---------------------------------------------------------------------------
export function tower(B, rng, o) {
  const { box, slab, cyl, rail, stairs, ring, spawn, sniper, pickup } = B;
  const { x, z, base = 14, ink = BK } = o;
  box(x, 0, z, base, 8, base, { ink });
  // outside flight up onto the plinth, so it is not grapple-only
  stairs(x + base / 2 + 0.2, 0, z, '-x', Math.round(8 / (4 / FLOOR_STEPS)), 2.4, { ink: BL });
  box(x, 8, z, 8, 10, 8, { ink: BL });                       // shaft
  slab(x - 8, z - 8, x + 8, z + 8, 18, 0.5, { ink: OR });    // overhanging deck
  rail(x - 8, z - 8, x + 8, z - 8, 18, { ink });
  rail(x - 8, z + 8, x + 8, z + 8, 18, { ink });
  rail(x - 8, z - 8, x - 8, z + 8, 18, { ink });
  rail(x + 8, z - 8, x + 8, z + 8, 18, { ink });
  box(x, 18, z, 7, 5, 7, { ink: BL });                       // glazed cabin
  slab(x - 5, z - 5, x + 5, z + 5, 23, 0.4, { ink: OR });    // cabin roof
  cyl(x, 23, z, 0.3, 6, { ink: BK, seg: 8 });                // mast
  for (let i = 0; i < 3; i++) cyl(x, 24.5 + i * 1.6, z, 1.9 - i * 0.5, 0.18, { ink: RD, seg: 12, noCollide: true });
  ring(x, 12, z + base / 2, 'y'); ring(x, 20.5, z, 'y'); ring(x + 6, 15, z, 'x');
  sniper(x, 18, z + 6); sniper(x, 18, z - 6); sniper(x, 23, z);
  spawn(x + base / 2 + 3, 0, z); pickup(x, 18.5, z + 6); pickup(x, 23.5, z);
}

// ---------------------------------------------------------------------------
// LES CONTENEURS - alleys you fight down and hop over
// ---------------------------------------------------------------------------
export function containerYard(B, rng, o) {
  const { spawn, sniper, pickup, ring } = B;
  const { x, z, w = 90, d = 80 } = o;
  const x1 = x - w / 2, z1 = z - d / 2;
  const cols = Math.floor(w / 16), rows = Math.floor(d / 14);
  let tallest = 0, tx = x, tz = z;
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
    if (rng.chance(0.18)) continue;                          // gaps become the alleys
    const cx = x1 + 8 + c * 16 + rng.f(-1.5, 1.5), cz = z1 + 7 + r * 14 + rng.f(-1.5, 1.5);
    const top = containerStack(B, rng, cx, cz, { ink: rng.chance(0.25) ? RD : OR, levels: rng.i(1, 3) });
    if (top > tallest) { tallest = top; tx = cx; tz = cz; }
    if (rng.chance(0.2)) pickup(cx, top + 0.5, cz);
  }
  ring(tx, tallest + 3, tz, 'y');
  spawn(x1 + 4, 0, z1 + 4); spawn(x + w / 2 - 4, 0, z + d / 2 - 4); spawn(x, 0, z);
  sniper(tx, tallest, tz);
}

// ---------------------------------------------------------------------------
// LE FOB - a walled compound: one way in, sandbag chicanes, barracks inside
// ---------------------------------------------------------------------------
export function fob(B, rng, o) {
  const { box, wallX, wallZ, spawn, sniper, pickup, stairs, slab, rail } = B;
  const { x, z, w = 76, d = 68, ink = GR } = o;
  const x1 = x - w / 2, x2 = x + w / 2, z1 = z - d / 2, z2 = z + d / 2;
  const PW = 3.2;
  wallX(x1, x2, z1, 0, PW, 1.0, [[x - 5, x + 5]], { ink });
  wallX(x1, x2, z2, 0, PW, 1.0, [[x - 14, x - 6]], { ink });
  wallZ(z1, z2, x1, 0, PW, 1.0, [], { ink });
  wallZ(z1, z2, x2, 0, PW, 1.0, [[z + 4, z + 12]], { ink });
  // firing step along the inside of the long wall
  slab(x1 + 1.0, z1 + 1.0, x1 + 3.6, z2 - 1.0, 2.0, 0.3, { ink: BL });
  rail(x1 + 3.6, z1 + 1.0, x1 + 3.6, z2 - 1.0, 2.0, { ink });
  stairs(x1 + 4.2, 0, z1 + 4, '-x', Math.round(2 / (4 / FLOOR_STEPS)), 2.0, { ink: BL });
  // two barracks and a command shed
  building(B, rng.fork(1), { x: x + 8, z: z - 14, w: 26, d: 14, floors: 2, ink: BL, roofInk: OR });
  building(B, rng.fork(2), { x: x + 6, z: z + 14, w: 22, d: 13, floors: 1, ink: BL });
  building(B, rng.fork(3), { x: x - 16, z: z + 16, w: 12, d: 11, floors: 1, ink: BK });
  coverField(B, rng.fork(4), { x1: x1 + 5, z1: z1 + 3, x2: x2 - 3, z2: z2 - 3, ink, density: 0.004,
    avoid: (cx, cz) => Math.abs(cx - x - 8) < 15 && Math.abs(cz - z + 14) < 9 });
  spawn(x, 0, z1 + 6); spawn(x2 - 6, 0, z + 8); spawn(x - 16, 0, z + 16);
  sniper(x1 + 2.2, 2.0, z); sniper(x + 8, FLOOR_H * 2, z - 14);
  pickup(x + 8, 0.5, z - 14); pickup(x - 16, 0.5, z + 16); pickup(x1 + 2.2, 2.5, z + 10);
}

// ---------------------------------------------------------------------------
// LE GYMNASE / LE CDI - one tall hall with rows of furniture inside. Same shell,
// two very different fights: open bleachers, or a maze of shelving.
// ---------------------------------------------------------------------------
export function bigHall(B, rng, o) {
  const { box, slab, wallX, wallZ, stairs, rail, ring, spawn, sniper, pickup } = B;
  const { x, z, w = 54, d = 38, h = 11, ink = BK, maze = false } = o;
  const x1 = x - w / 2, x2 = x + w / 2, z1 = z - d / 2, z2 = z + d / 2;
  box(x, -0.4, z, w, 0.4, d, { ink: BL });
  wallX(x1, x2, z1, 0, h, 0.6, [[x - 4, x + 4, 0, 3], [x - 14, x - 9, 2.5, 6.5], [x + 9, x + 14, 2.5, 6.5]], { ink });
  wallX(x1, x2, z2, 0, h, 0.6, [[x - 4, x + 4, 0, 3], [x - 14, x - 9, 2.5, 6.5], [x + 9, x + 14, 2.5, 6.5]], { ink });
  wallZ(z1, z2, x1, 0, h, 0.6, [[z - 3, z + 3, 0, 3]], { ink });
  wallZ(z1, z2, x2, 0, h, 0.6, [[z - 3, z + 3, 0, 3]], { ink });
  slab(x1, z1, x2, z2, h, 0.5, { ink: BL });
  if (maze) {
    // LE CDI: rows of shelving with staggered breaks, waist-to-head height
    for (let r = 0; r < Math.floor(d / 6); r++) {
      const rz = z1 + 4 + r * 6;
      if (rz > z2 - 3) break;
      const breakAt = rng.f(x1 + 8, x2 - 8);
      for (let sx = x1 + 3; sx < x2 - 3; sx += 7) {
        if (Math.abs(sx - breakAt) < 5) continue;
        box(sx + 3, 0, rz, 6.4, rng.f(2.1, 2.9), 1.1, { ink: rng.chance(0.3) ? OR : BL });
      }
    }
    for (let i = 0; i < 5; i++) pickup(rng.f(x1 + 4, x2 - 4), 0.5, rng.f(z1 + 4, z2 - 4));
  } else {
    // LE GYMNASE: tiered bleachers on both long sides, open middle
    for (let t = 0; t < 4; t++) {
      const y = 0.5 + t * 0.7, inset = 2 + t * 1.6;
      slab(x1 + 1, z1 + inset, x2 - 1, z1 + inset + 1.6, y, 0.4, { ink: OR });
      slab(x1 + 1, z2 - inset - 1.6, x2 - 1, z2 - inset, y, 0.4, { ink: OR });
    }
    // climbing frame in the middle, the one piece of verticality
    for (let i = 0; i < 4; i++) box(x - 6 + i * 4, 0, z, 0.35, 6.5, 0.35, { ink: BK });
    slab(x - 7, z - 1.2, x + 7, z + 1.2, 6.5, 0.3, { ink: BK });
    rail(x - 7, z - 1.2, x + 7, z - 1.2, 6.5, { ink });
    rail(x - 7, z + 1.2, x + 7, z + 1.2, 6.5, { ink });
    ring(x, 9, z, 'y');
    for (let i = 0; i < 3; i++) pickup(rng.f(x1 + 5, x2 - 5), 0.5, rng.f(z1 + 6, z2 - 6));
    pickup(x, 7, z);
  }
  const steps = Math.round(h / (4 / FLOOR_STEPS));
  stairs(x2 - 1.4, 0, z1 + 2.4, '-x', steps, 2.2, { ink: BL });
  rail(x1 + 0.4, z1 + 0.4, x2 - 0.4, z1 + 0.4, h, { ink });
  rail(x1 + 0.4, z2 - 0.4, x2 - 0.4, z2 - 0.4, h, { ink });
  spawn(x, 0, z); spawn(x1 + 4, 0, z1 + 4); sniper(x, h, z + d / 3); sniper(x, h, z - d / 3);
}

// ---------------------------------------------------------------------------
// LES DORTOIRS / L'ATELIER / LE LABO / LA CANTINE - a block of buildings on a
// grid with alleys between them. Density, height and ink are what tell them apart.
// ---------------------------------------------------------------------------
export function blockCluster(B, rng, o) {
  const { spawn, sniper, pickup, ring } = B;
  const { x, z, w = 90, d = 80, cols = 3, rows = 3, floors = 2, ink = BL, roofInk = OR, alley = 9 } = o;
  const cw = (w - alley * (cols - 1)) / cols, cd = (d - alley * (rows - 1)) / rows;
  const x0 = x - w / 2 + cw / 2, z0 = z - d / 2 + cd / 2;
  let tallest = 0, tx = x, tz = z;
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
    if (rng.chance(0.12)) continue;                          // a missing block becomes a courtyard
    const bx = x0 + c * (cw + alley), bz = z0 + r * (cd + alley);
    const n = Math.max(1, floors + rng.i(-1, 1));
    const b = building(B, rng.fork(c * 17 + r * 3 + 1), {
      x: bx, z: bz, w: cw * rng.f(0.82, 0.96), d: cd * rng.f(0.82, 0.96), floors: n, ink, roofInk,
    });
    if (b.top > tallest) { tallest = b.top; tx = bx; tz = bz; }
    pickup(bx, 0.5, bz);
    if (n > 1) pickup(bx, b.top + 0.5, bz);
    if (rng.chance(0.5)) spawn(bx, 0, bz);
  }
  // alleys get light cover so they are not pure kill corridors
  coverField(B, rng.fork(99), { x1: x - w / 2, z1: z - d / 2, x2: x + w / 2, z2: z + d / 2, ink: BK, density: 0.0016 });
  ring(tx, tallest + 3.5, tz, 'y');
  sniper(tx, tallest, tz); spawn(x, 0, z);
}

// ---------------------------------------------------------------------------
// LA CARRIERE DE MINES DE CRAYON - stacked mesas. The ground is flat here, so
// elevation is built up rather than dug out, which also keeps the nav grid sane.
// ---------------------------------------------------------------------------
export function terraces(B, rng, o) {
  const { box, slab, stairs, rail, cyl, ring, spawn, sniper, pickup } = B;
  const { x, z, w = 96, d = 88, tiers = 4, ink = BK } = o;
  for (let t = 0; t < tiers; t++) {
    const k = 1 - t / tiers;
    const tw = w * k, td = d * k, y = t * 3.2;
    box(x, y, z, tw, 3.2, td, { ink: t % 2 ? BL : ink });
    // one flight per tier, alternating side so the climb spirals
    const steps = Math.round(3.2 / (4 / FLOOR_STEPS));
    if (t % 2 === 0) stairs(x + tw / 2 + 0.2, y, z + td / 4, '-x', steps, 2.4, { ink: OR });
    else stairs(x - tw / 2 - 0.2, y, z - td / 4, '+x', steps, 2.4, { ink: OR });
    if (t > 0) {
      rail(x - tw / 2, z - td / 2, x + tw / 2, z - td / 2, y, { ink });
      rail(x - tw / 2, z + td / 2, x + tw / 2, z + td / 2, y, { ink });
    }
    if (rng.chance(0.8)) pickup(x + rng.f(-tw / 3, tw / 3), y + 3.7, z + rng.f(-td / 3, td / 3));
  }
  const top = tiers * 3.2;
  // the pencil-lead seam itself: graphite columns on the summit
  for (let i = 0; i < 5; i++) cyl(x + rng.f(-w / 8, w / 8), top, z + rng.f(-d / 8, d / 8), rng.f(0.8, 1.6), rng.f(3, 7), { ink: BK, seg: 8 });
  ring(x, top + 4, z, 'y');
  sniper(x, top, z); spawn(x + w / 2 - 6, 0, z); spawn(x - w / 2 + 6, 0, z);
  pickup(x, top + 0.5, z);
}

// ---------------------------------------------------------------------------
// LE BARRAGE D'ENCRE - a long high wall with a walkway on top and stair towers
// at each end. Crossing it is the most exposed thing you can do on the map.
// ---------------------------------------------------------------------------
export function dam(B, rng, o) {
  const { box, slab, wallX, stairs, rail, cyl, ring, spawn, sniper, pickup } = B;
  const { x, z, len = 150, h = 18, ink = BK } = o;
  const x1 = x - len / 2, x2 = x + len / 2;
  box(x, 0, z, len, h, 9, { ink });                          // the dam body
  slab(x1, z - 5.5, x2, z + 5.5, h, 0.5, { ink: BL });       // crest walkway
  rail(x1 + 1, z - 5.0, x2 - 1, z - 5.0, h, { ink });
  rail(x1 + 1, z + 5.0, x2 - 1, z + 5.0, h, { ink });
  // the ink it holds back: a flat sheet on the upstream side
  slab(x1 - 40, z - 90, x2 + 40, z - 4.6, 0.12, 0.08, { ink: BL, noCollide: true });
  // spillway gates, punched into the face
  for (let i = -2; i <= 2; i++) box(x + i * 22, 2, z + 4.6, 9, 9, 0.5, { ink: OR, noCollide: true });
  // stair towers at both ends
  const steps = Math.round(h / (4 / FLOOR_STEPS));
  for (const [ex, dir] of [[x1 - 5, '+x'], [x2 + 5, '-x']]) {
    box(ex, 0, z, 11, h, 11, { ink: BL });
    stairs(ex + (dir === '+x' ? -6.2 : 6.2), 0, z, dir, steps, 2.4, { ink: OR });
    sniper(ex, h, z);
  }
  for (let i = 0; i < 4; i++) cyl(x1 + 20 + i * 36, h, z, 0.3, 5, { ink: BK, seg: 8 });
  ring(x, h + 4, z, 'y'); ring(x - len / 4, h + 4, z, 'y'); ring(x + len / 4, h + 4, z, 'y');
  spawn(x, h, z); spawn(x1 - 5, 0, z + 8); spawn(x2 + 5, 0, z + 8);
  pickup(x, h + 0.5, z); pickup(x - len / 3, h + 0.5, z);
}

// ---------------------------------------------------------------------------
// LA COUR DE RECRE - the open middle of the map: almost no cover, total
// exposure, and the loot to justify walking into it.
// ---------------------------------------------------------------------------
export function playground(B, rng, o) {
  const { box, slab, cyl, rail, stairs, ring, spawn, sniper, pickup } = B;
  const { x, z, w = 100, d = 100 } = o;
  // painted court markings
  slab(x - w / 2, z - d / 2, x + w / 2, z + d / 2, 0.05, 0.05, { ink: OR, noCollide: true });
  for (let i = 0; i < 3; i++) {
    const r = 12 + i * 14, seg = 28;
    for (let k = 0; k < seg; k++) {
      const a = (k / seg) * Math.PI * 2, a2 = ((k + 0.55) / seg) * Math.PI * 2;
      slab(x + Math.cos(a) * r - 0.5, z + Math.sin(a) * r - 0.5, x + Math.cos(a2) * r + 0.5, z + Math.sin(a2) * r + 0.5, 0.09, 0.04, { ink: RD, noCollide: true });
    }
  }
  // the climbing frame in the centre, the one thing worth holding
  const fh = 9;
  for (const [ox, oz] of [[-7, -7], [7, -7], [-7, 7], [7, 7]]) cyl(x + ox, 0, z + oz, 0.32, fh, { ink: BK, seg: 8 });
  slab(x - 8, z - 8, x + 8, z + 8, 4.5, 0.3, { ink: BL });
  slab(x - 6, z - 6, x + 6, z + 6, fh, 0.3, { ink: OR });
  rail(x - 8, z - 8, x + 8, z - 8, 4.5, { ink: BK }); rail(x - 8, z + 8, x + 8, z + 8, 4.5, { ink: BK });
  rail(x - 6, z - 6, x + 6, z - 6, fh, { ink: BK }); rail(x - 6, z + 6, x + 6, z + 6, fh, { ink: BK });
  const s1 = Math.round(4.5 / (4 / FLOOR_STEPS)), s2 = Math.round((fh - 4.5) / (4 / FLOOR_STEPS));
  stairs(x + 8.6, 0, z, '-x', s1, 2.2, { ink: BL });
  stairs(x - 6.6, 4.5, z + 3, '+x', s2, 2.0, { ink: OR });
  ring(x, fh + 4, z, 'y');
  // four shelters at the corners, the only other cover
  for (const [ox, oz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const bx = x + ox * w * 0.34, bz = z + oz * d * 0.34;
    for (const [px, pz] of [[-3, -2], [3, -2], [-3, 2], [3, 2]]) cyl(bx + px, 0, bz + pz, 0.25, 3, { ink: BK, seg: 6 });
    slab(bx - 4, bz - 3, bx + 4, bz + 3, 3.4, 0.3, { ink: RD });
    pickup(bx, 0.5, bz);
  }
  coverField(B, rng, { x1: x - w / 2, z1: z - d / 2, x2: x + w / 2, z2: z + d / 2, ink: BK, density: 0.0007,
    avoid: (cx, cz) => Math.abs(cx - x) < 11 && Math.abs(cz - z) < 11 });
  sniper(x, fh, z); spawn(x + w / 2 - 8, 0, z); spawn(x - w / 2 + 8, 0, z);
  pickup(x, fh + 0.5, z); pickup(x, 5, z);
}

// A stretch of road between POIs: markings plus intermittent cover, so rotating is not suicide.
export function road(B, rng, o) {
  const { x1, z1, x2, z2, axis } = o;
  roadMarks(B, rng, { x1, z1, x2, z2, ink: OR, axis, step: 16 });
  coverField(B, rng, { x1, z1, x2, z2, ink: BK, density: 0.0012 });
}

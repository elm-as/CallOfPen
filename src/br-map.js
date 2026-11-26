// ===================== VERDANSK PAPIER - the Warzone-XL map =====================
// 1.2 km of squared exercise paper: 14 named districts on a fixed skeleton, everything inside them
// rolled from the match seed. Fixed footprints are what make a battle royale map learnable (and
// drawable on a minimap); seeded interiors are what stop every match playing identically.
//
// Scale note: 1200 m on foot, no vehicles. That is roughly a Rebirth Island, not a Verdansk - it is
// the largest map you can cross at 10.6 m/s sprint without a truck, which the game does not have.
import * as THREE from 'three';
import { INK } from './render.js';
import { Rng, groundTiles, coverField, FLOOR_H } from './br-gen.js';
import { airstrip, warehouse, tower, containerYard, fob, bigHall, blockCluster, terraces, dam, playground, road } from './br-poi.js';

const OR = INK.ORANGE, RD = INK.RED, BK = INK.BLACK, BL = INK.BLUE, GR = INK.GREEN;

// Geometry and nav are both bucketed at this size. 64 m is small enough that a chunk's merged mesh
// culls usefully, big enough that the map is ~19x19 chunks rather than thousands.
export const XL_CHUNK = 64;
export const XL_HALF = 600;

// The skeleton. `build` receives (B, rng) and draws into the shared level builder.
// `loot` is a relative density used by the floor-loot pass, `buy` marks a buy station site.
export const POIS = [
  { key: 'piste',     name: 'LA PISTE',          x: 0,    z: -380, w: 60,  d: 340, loot: 0.7, build: (B, r, p) => airstrip(B, r, { x: p.x, z: p.z, w: 44, d: 336 }) },
  { key: 'hangar',    name: 'LE HANGAR',         x: -130, z: -330, w: 52,  d: 44,  loot: 1.5, build: (B, r, p) => warehouse(B, r, { x: p.x, z: p.z, w: 52, d: 44, h: 12 }) },
  { key: 'tour',      name: 'TOUR DE CONTROLE',  x: 115,  z: -300, w: 34,  d: 34,  loot: 1.2, build: (B, r, p) => tower(B, r, { x: p.x, z: p.z, base: 14 }) },
  { key: 'carriere',  name: 'LA CARRIERE',       x: -420, z: -400, w: 96,  d: 88,  loot: 1.1, build: (B, r, p) => terraces(B, r, { x: p.x, z: p.z, w: 96, d: 88, tiers: 4 }) },
  { key: 'barrage',   name: 'LE BARRAGE',        x: 390,  z: -420, w: 170, d: 40,  loot: 1.0, build: (B, r, p) => dam(B, r, { x: p.x, z: p.z, len: 150, h: 18 }) },
  { key: 'conteneurs', name: 'LES CONTENEURS',   x: -450, z: -110, w: 90,  d: 80,  loot: 1.4, build: (B, r, p) => containerYard(B, r, { x: p.x, z: p.z, w: 90, d: 80 }) },
  { key: 'dortoirs',  name: 'LES DORTOIRS',      x: -180, z: -60,  w: 100, d: 90,  loot: 1.8, build: (B, r, p) => blockCluster(B, r, { x: p.x, z: p.z, w: 100, d: 90, cols: 3, rows: 3, floors: 3, ink: BL, roofInk: OR }) },
  { key: 'gymnase',   name: 'LE GYMNASE',        x: 245,  z: -80,  w: 54,  d: 38,  loot: 1.6, build: (B, r, p) => bigHall(B, r, { x: p.x, z: p.z, w: 54, d: 38, h: 11 }) },
  { key: 'recre',     name: 'LA COUR DE RECRE',  x: 20,   z: 40,   w: 100, d: 100, loot: 2.0, build: (B, r, p) => playground(B, r, { x: p.x, z: p.z, w: 100, d: 100 }) },
  { key: 'cdi',       name: 'LE CDI',            x: 425,  z: 60,   w: 58,  d: 42,  loot: 1.7, build: (B, r, p) => bigHall(B, r, { x: p.x, z: p.z, w: 58, d: 42, h: 11, maze: true }) },
  { key: 'atelier',   name: "L'ATELIER",         x: -400, z: 320,  w: 90,  d: 80,  loot: 1.3, build: (B, r, p) => blockCluster(B, r, { x: p.x, z: p.z, w: 90, d: 80, cols: 3, rows: 2, floors: 2, ink: BK, roofInk: RD, alley: 11 }) },
  { key: 'cantine',   name: 'LA CANTINE',        x: -60,  z: 300,  w: 84,  d: 72,  loot: 1.2, buy: true, build: (B, r, p) => blockCluster(B, r, { x: p.x, z: p.z, w: 84, d: 72, cols: 3, rows: 2, floors: 1, ink: GR, roofInk: OR, alley: 12 }) },
  { key: 'labo',      name: 'LE LABO',           x: 255,  z: 385,  w: 84,  d: 72,  loot: 1.5, build: (B, r, p) => blockCluster(B, r, { x: p.x, z: p.z, w: 84, d: 72, cols: 2, rows: 2, floors: 2, ink: GR, roofInk: BL, alley: 13 }) },
  { key: 'fob',       name: 'LE FOB',            x: 450,  z: 330,  w: 76,  d: 68,  loot: 1.6, buy: true, build: (B, r, p) => fob(B, r, { x: p.x, z: p.z, w: 76, d: 68 }) },
];

// Rotation corridors. Crossing open ground between districts is the most dangerous thing in a BR,
// so each road gets markings and enough intermittent cover to make the run survivable.
const ROADS = [
  { x1: -520, z1: -30,  x2: 520,  z2: 30,   axis: 'x' },   // the main east-west artery
  { x1: -30,  z1: -520, x2: 30,   z2: 520,  axis: 'z' },   // north-south spine
  { x1: -520, z1: 190,  x2: 520,  z2: 250,  axis: 'x' },   // southern ring
  { x1: -470, z1: -520, x2: -410, z2: 520,  axis: 'z' },   // western flank
  { x1: 380,  z1: -520, x2: 440,  z2: 520,  axis: 'z' },   // eastern flank
];

export function buildWarzoneXL(B, opts = {}) {
  const { L, box, spawn, pickup, planes, birds } = B;
  const seed = (opts.seed ?? (Date.now() & 0x7fffffff)) >>> 0;
  const rng = new Rng(seed);

  L.key = 'warzone-xl';
  L.seed = seed;
  const P = XL_HALF, T = 10, PH = 34;
  L.bounds = { minX: -P, maxX: P, minZ: -P, maxZ: P };
  L.playerStart.set(20, 0, 150);
  // A grid this wide needs its fine nav built on demand: eager would be ~640k cell probes.
  // Fine nav follows the player: a 112 m request radius is 5x5 chunks (~48k nodes), and the cap
  // leaves headroom above that so walking never evicts ground still under foot.
  L.lazyNav = true; L.navCell = 1.5; L.navRadius = 112; L.navMaxChunks = 48;
  // push the sketch horizon out, otherwise everything past the old 110 m reads as blank paper
  L.fade = [40, 420, 90, 700];
  L.pois = POIS.map((p) => ({ key: p.key, name: p.name, x: p.x, z: p.z, w: p.w, d: p.d, buy: !!p.buy, loot: p.loot }));

  // Tactical graph paper, same family as the original Warzone map so the two read as one game
  L.style = {
    paper: [0.957, 0.954, 0.938],
    lines: 1,
    inks: [
      [0.08, 0.16, 0.65], // blue ballpoint
      [0.85, 0.12, 0.16], // red pen
      [0.16, 0.18, 0.22], // tactical black
      [0.92, 0.50, 0.08], // alert orange
      [0.12, 0.54, 0.26], // camo green
      [0.85, 0.35, 0.58], // pink accent
    ],
  };

  // ---------------- ground and perimeter ----------------
  // One slab per chunk, so each chunk's merged mesh has a tight bounding sphere and culls.
  groundTiles(B, -P, -P, P, P, XL_CHUNK, { ink: BL });
  box(0, 0, -P - T / 2, 2 * P + 2 * T, PH, T, { ink: BK });
  box(0, 0, P + T / 2, 2 * P + 2 * T, PH, T, { ink: BK });
  box(-P - T / 2, 0, 0, T, PH, 2 * P + 2 * T, { ink: BK });
  box(P + T / 2, 0, 0, T, PH, 2 * P + 2 * T, { ink: BK });
  // No invisible ceiling here: a 1200 m lid would be one collider sitting in 22 000 hash buckets,
  // and the per-frame out-of-bounds guard in main.js already catches anything that gets above it.

  // ---------------- roads, then districts ----------------
  ROADS.forEach((r, i) => road(B, rng.fork(200 + i), r));
  POIS.forEach((p, i) => p.build(B, rng.fork(i + 1), p));

  // ---------------- the empty quarters ----------------
  // Sparse cover in the gaps between districts, so the map never feels like a bare page, with the
  // districts and roads kept clear of it.
  const nearPoi = (x, z) => POIS.some((p) => Math.abs(x - p.x) < p.w / 2 + 14 && Math.abs(z - p.z) < p.d / 2 + 14);
  const nearRoad = (x, z) => ROADS.some((r) => x > r.x1 - 6 && x < r.x2 + 6 && z > r.z1 - 6 && z < r.z2 + 6);
  coverField(B, rng.fork(777), {
    x1: -P + 20, z1: -P + 20, x2: P - 20, z2: P - 20, ink: BK, density: 0.00055,
    avoid: (x, z) => nearPoi(x, z) || nearRoad(x, z),
  });
  // a few lone outbuildings in the wastes, for cover and for orientation
  for (let i = 0; i < 26; i++) {
    const x = rng.f(-P + 40, P - 40), z = rng.f(-P + 40, P - 40);
    if (nearPoi(x, z) || nearRoad(x, z)) continue;
    const w = rng.f(7, 13), d = rng.f(6, 11), h = rng.f(3.2, 5.5);
    box(x, 0, z, w, h, d, { ink: rng.chance(0.5) ? BK : GR });
    if (rng.chance(0.45)) pickup(x + w / 2 + 1.5, 0.5, z);
    if (rng.chance(0.3)) spawn(x, 0, z + d / 2 + 2);
  }

  // skybox dressing: the paper planes and birds the other maps use, scaled up for the distances here
  planes(4, 150, 70, { scale: 3.4, rStep: 90, hStep: 16, speed: 0.035 });
  birds(5, 110, 46, { scale: 2.2, rStep: 70, hStep: 11, speed: 0.045 });

  // The player start needs a guaranteed spawn and a little loot within reach of the drop.
  spawn(L.playerStart.x, 0, L.playerStart.z + 12);
  pickup(L.playerStart.x + 4, 0.5, L.playerStart.z);

  B.finish();
  return L;
}

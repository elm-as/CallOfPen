// Level construction. Two maps share one builder: everything is merged ink geometry plus
// axis-aligned box colliders, which is what the navigation grid is generated from.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeInkMaterial, INK } from './render.js';
import { rand, choose, TAU, alignYAxis } from './util.js';
import { buildHumanoid } from './enemies.js';
import { buildWarzone } from './level-warzone.js';
import { buildWarzoneXL, XL_CHUNK } from './br-map.js';

// the maps everyone sees: Warzone (XL) and District
export const LEVELS = [
  { key: 'warzone-xl', name: 'VERDANSK PAPIER', blurb: '1,2 km de copie double · 14 quartiers, gaz et loot' },
  { key: 'warzone', name: 'CALL OF PEN: WARZONE', blurb: 'secteur militaire · tour radar, hangars et conteneurs' },
  { key: 'district', name: 'QUARTIER DOODLE', blurb: 'rues, toits et escaliers de secours' },
];
export const DEV_LEVELS = [];
export const TUTO_LEVEL = { key: 'tuto', name: 'LE BROUILLON', blurb: 'la page d’exercices' };
export const ALL_LEVELS = [...LEVELS, ...DEV_LEVELS, TUTO_LEVEL];

// Geometry is merged per (chunk, ink) rather than per ink alone once a map asks for chunking:
// one mesh for a kilometre-wide map cannot be frustum-culled, so the GPU would chew the whole
// world every frame. `chunk: Infinity` (the default) keeps the small maps on a single bucket.
function createBuilder(scene, world, opts = {}) {
  const CHUNK = opts.chunk || Infinity;
  const geos = {}; const L = { rings: [], spawns: [], snipers: [], pickups: [], animated: [], meshes: [], playerStart: new THREE.Vector3(0, 0, 42), bounds: { minX: -55, maxX: 55, minZ: -55, maxZ: 55 }, arenaSpawns: [], grappleMovers: [], breakables: [], props: [], style: null, key: 'district' };
  // solid (filled) ink gets its own merged mesh per colour, per chunk
  const _bb = new THREE.Vector3();
  const addGeo = (g, ink, fill = false) => {
    let k = ink + (fill ? 'f' : '');
    if (CHUNK !== Infinity) {
      // geometry is already translated into world space by the time it gets here
      g.computeBoundingBox(); g.boundingBox.getCenter(_bb);
      k = Math.floor(_bb.x / CHUNK) + '_' + Math.floor(_bb.z / CHUNK) + '|' + k;
    }
    (geos[k] || (geos[k] = [])).push(g);
  };
  // every chunk of the same colour shares one material, so splitting the map into many meshes
  // costs draw calls but no extra shader programs or uniform churn
  const matCache = new Map();
  const inkMat = (ink, fill) => {
    const k = ink + (fill ? 'f' : '');
    let m = matCache.get(k);
    if (!m) { m = makeInkMaterial({ ink, fill, side: fill ? THREE.DoubleSide : THREE.FrontSide }); matCache.set(k, m); }
    return m;
  };
  const mesh = (geo, ink, fill = false) => new THREE.Mesh(geo, makeInkMaterial({ ink, fill, side: fill ? THREE.DoubleSide : THREE.FrontSide }));
  const collider = (x, y, z, w, h, d, o = {}) => world.addBox({ x: x - w / 2, y, z: z - d / 2 }, { x: x + w / 2, y: y + h, z: z + d / 2 }, { noNav: !!o.noNav, noShoot: !!o.noShoot, noGrapple: !!o.noGrapple, tag: o.tag });
  function box(x, y, z, w, h, d, o = {}) {
    const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y + h / 2, z); addGeo(g, o.ink ?? INK.BLUE, !!o.fill);
    if (!o.noCollide) collider(x, y, z, w, h, d, o);
  }
  const slab = (x1, z1, x2, z2, y, t, o = {}) => box((x1 + x2) / 2, y - t, (z1 + z2) / 2, x2 - x1, t, z2 - z1, o); // top surface at y
  // Wall pieces along an axis with rectangular gaps [a1, a2, yBottom = 0, yTop = h]; gaps may overlap.
  function wallPieces(a1, a2, h, gaps) {
    const xs = new Set([a1, a2]);
    for (const g of gaps) { xs.add(Math.min(Math.max(g[0], a1), a2)); xs.add(Math.min(Math.max(g[1], a1), a2)); }
    const sorted = [...xs].sort((a, b) => a - b); const runs = new Map(); const out = [];
    for (let i = 0; i < sorted.length - 1; i++) {
      const s1 = sorted[i], s2 = sorted[i + 1]; if (s2 - s1 < 0.005) continue; const mid = (s1 + s2) / 2;
      const cuts = gaps.filter((g) => g[0] <= mid && g[1] >= mid).map((g) => [g[2] ?? 0, g[3] ?? h]).sort((a, b) => a[0] - b[0]);
      const pieces = []; let y = 0;
      for (const [gb, gt] of cuts) { if (gb > y + 0.005) pieces.push([y, gb]); y = Math.max(y, gt); }
      if (y < h - 0.005) pieces.push([y, h]);
      const keys = new Set();
      for (const [yb, yt] of pieces) { const k = yb.toFixed(3) + ',' + yt.toFixed(3); keys.add(k); const r = runs.get(k); if (r && Math.abs(r[1] - s1) < 0.005) r[1] = s2; else runs.set(k, [s1, s2, yb, yt]); }
      for (const [k, r] of [...runs]) if (!keys.has(k)) { out.push(r); runs.delete(k); }
    }
    for (const r of runs.values()) out.push(r);
    return out;
  }
  function wallX(x1, x2, z, y, h, t, gaps = [], o = {}) {
    for (const [a, b, yb, yt] of wallPieces(x1, x2, h, gaps)) box((a + b) / 2, y + yb, z, b - a, yt - yb, t, o);
  }
  function wallZ(z1, z2, x, y, h, t, gaps = [], o = {}) {
    for (const [a, b, yb, yt] of wallPieces(z1, z2, h, gaps)) box(x, y + yb, (a + b) / 2, t, yt - yb, b - a, o);
  }
  function stairs(x, y, z, dir, steps, width, o = {}) {
    const rise = o.rise ?? 4 / 14, run = o.run ?? 0.45;
    const dx = dir === '+x' ? 1 : dir === '-x' ? -1 : 0, dz = dir === '+z' ? 1 : dir === '-z' ? -1 : 0;
    for (let i = 0; i < steps; i++) {
      const c = (i + 0.5) * run, h = (i + 1) * rise; const cx = x + dx * c, cz = z + dz * c;
      box(cx, y, cz, dx ? run + 0.004 : width, h, dz ? run + 0.004 : width, o);
    }
    return { x: x + dx * steps * run, z: z + dz * steps * run, y: y + steps * rise };
  }
  // railing along an axis-aligned segment: visual posts + bar, one collider
  function rail(x1, z1, x2, z2, y, o = {}) {
    const len = Math.hypot(x2 - x1, z2 - z1); const ax = Math.abs(x2 - x1) > Math.abs(z2 - z1);
    const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
    box(cx, y + 0.9, cz, ax ? len : 0.12, 0.12, ax ? 0.12 : len, { noCollide: true, ink: o.ink });
    const n = Math.max(1, Math.round(len / 2));
    for (let i = 0; i <= n; i++) { const t = i / n; box(x1 + (x2 - x1) * t, y, z1 + (z2 - z1) * t, 0.1, 0.9, 0.1, { noCollide: true, ink: o.ink }); }
    collider(cx, y, cz, ax ? len : 0.12, 1.0, ax ? 0.12 : len, { noNav: true, noShoot: true });
  }
  function cyl(x, y, z, r, h, o = {}) {
    const g = new THREE.CylinderGeometry(r, r, h, o.seg ?? 12); g.translate(x, y + h / 2, z); addGeo(g, o.ink ?? INK.BLUE);
    if (!o.noCollide) collider(x, y, z, r * 1.6, h, r * 1.6, o);
  }
  function sphere(x, y, z, r, o = {}) { const g = new THREE.SphereGeometry(r, o.seg ?? 10, o.seg ?? 8); g.translate(x, y, z); addGeo(g, o.ink ?? INK.BLUE); }
  function ring(x, y, z, axis = 'z') {
    const g = new THREE.TorusGeometry(0.6, 0.1, 8, 20);
    if (axis === 'x') g.rotateY(Math.PI / 2); else if (axis === 'y') g.rotateX(Math.PI / 2);
    g.translate(x, y, z); addGeo(g, INK.ORANGE);
    L.rings.push(new THREE.Vector3(x, y, z));
  }
  const spawn = (x, y, z) => L.spawns.push(new THREE.Vector3(x, y, z));
  const sniper = (x, y, z) => L.snipers.push(new THREE.Vector3(x, y, z));
  const pickup = (x, y, z) => L.pickups.push(new THREE.Vector3(x, y, z));
  // ---------------- shared finish ----------------
  function finish() {
    for (const key in geos) {
      const bar = key.indexOf('|'); const inkPart = bar < 0 ? key : key.slice(bar + 1);
      const fill = inkPart.endsWith('f'); const merged = mergeGeometries(geos[key], false);
      const m = new THREE.Mesh(merged, inkMat(parseInt(inkPart, 10), fill));
      m.matrixAutoUpdate = false; scene.add(m); L.meshes.push(m);
    }
    L.chunkSize = CHUNK;
    world.finalize();
    return L;
  }
  // a paper plane that loops overhead, purely decorative
  function planes(n, baseR, baseH, o = {}) {
    const sc = o.scale || 1;
    for (let i = 0; i < n; i++) {
      const g = new THREE.ConeGeometry(1.2 * sc, 4 * sc, 3); g.rotateX(Math.PI / 2);
      const m = new THREE.Mesh(g, makeInkMaterial({ ink: o.ink ?? INK.BLUE })); scene.add(m); L.meshes.push(m);
      L.grappleMovers.push({ mesh: m, radius: 2.2 * sc });
      const r = baseR + i * (o.rStep ?? 12), h = baseH + i * (o.hStep ?? 6), ph = i * 2.1, sp = (o.speed ?? 0.11) + i * 0.01;
      L.animated.push({ mesh: m, update: (t) => { const a = t * sp + ph; m.position.set(Math.cos(a) * r, h + Math.sin(a * 2.3) * 3, Math.sin(a) * r * 0.7); m.lookAt(Math.cos(a + 0.05) * r, h + Math.sin((a + 0.05) * 2.3) * 3, Math.sin(a + 0.05) * r * 0.7); m.rotateZ(Math.sin(a * 3) * 0.6); } });
    }
  }
  // a loose prop: its own group of meshes (built around the origin) plus the numbers the prop
  // physics needs; it becomes a collider once the game wraps it
  function prop(kind, x, y, z, half, build, o = {}) {
    const g = new THREE.Group(); build(g); g.position.set(x, y + half.y, z); g.rotation.y = o.yaw || 0; scene.add(g); L.meshes.push(g);
    L.props.push({ kind, group: g, half: { ...half }, mass: o.mass ?? 1, snap: o.snap || 'cube', ink: o.ink ?? INK.BLUE, radius: o.radius, footHalf: o.footHalf, start: { x, y, z, yaw: o.yaw || 0 } });
  }
  // a prop that can be broken: its own meshes (so they can fly off) and a tagged collider
  function breakable(kind, x, y, z, w, h, d, build, o = {}) {
    const g = new THREE.Group(); build(g); g.position.set(x, y, z); scene.add(g); L.meshes.push(g);
    const br = { id: L.breakables.length, kind, group: g, hp: o.hp ?? 1, pos: new THREE.Vector3(x, y + h / 2, z), alive: true, ink: o.ink ?? INK.ORANGE, box: null };
    br.box = collider(x, y, z, w, h, d, { noNav: true }); br.box.data.breakable = br; L.breakables.push(br); return br;
  }
  // birds that circle the map and can be hooked, like the paper planes
  function birds(n, baseR, baseH, o = {}) {
    const sc = o.scale || 1;
    for (let i = 0; i < n; i++) {
      const g = new THREE.Group(); const ink = o.ink ?? INK.BLACK;
      g.add(mesh(new THREE.SphereGeometry(0.5 * sc, 8, 6).scale(1, 0.8, 1.7), ink), mesh(new THREE.ConeGeometry(0.2 * sc, 0.9 * sc, 5).rotateX(Math.PI / 2).translate(0, 0.05 * sc, 1.2 * sc), INK.ORANGE));
      g.add(mesh(new THREE.BoxGeometry(0.5 * sc, 0.5 * sc, 1.0 * sc).translate(0, 0.25 * sc, -1.1 * sc), i % 2 ? INK.PINK : INK.GREEN));
      const wl = mesh(new THREE.BoxGeometry(2.3 * sc, 0.08 * sc, 0.9 * sc).translate(1.15 * sc, 0, 0), ink), wr = mesh(new THREE.BoxGeometry(2.3 * sc, 0.08 * sc, 0.9 * sc).translate(-1.15 * sc, 0, 0), ink);
      wl.position.x = 0.3 * sc; wr.position.x = -0.3 * sc; g.add(wl, wr);
      scene.add(g); L.meshes.push(g); L.grappleMovers.push({ mesh: g, radius: 1.9 * sc });
      const r = baseR + i * (o.rStep ?? 10), h = baseH + i * (o.hStep ?? 5), ph = i * 1.9, sp = (o.speed ?? 0.1) + i * 0.012, dir = i % 2 ? -1 : 1;
      L.animated.push({ mesh: g, update: (t) => { const a = dir * t * sp + ph, a2 = a + dir * 0.05; g.position.set(Math.cos(a) * r, h + Math.sin(a * 1.7) * 2.5, Math.sin(a) * r * 0.8); g.lookAt(Math.cos(a2) * r, h + Math.sin(a2 * 1.7) * 2.5, Math.sin(a2) * r * 0.8); const flap = Math.sin(t * 7 + ph) * 0.55; wl.rotation.z = flap; wr.rotation.z = -flap; } });
    }
  }
  return { L, addGeo, collider, box, slab, wallX, wallZ, stairs, rail, cyl, sphere, ring, spawn, sniper, pickup, finish, planes, birds, prop, breakable, mesh, scene, world };
}

// ============================ map 1: Doodle District ============================
function buildDistrict(B, arena = false) {
  const { L, box, slab, wallX, wallZ, stairs, rail, cyl, sphere, ring, spawn, sniper, pickup, planes, addGeo, collider } = B;
  // ---------------- ground + perimeter ----------------
  // solo keeps the tight old block; a match gets a far wider arena, a dome and a hanging playground
  const P = arena ? 68 : 55, T = 6, PH = arena ? 30 : 18, E = P - 3.8, D = P - 3;
  L.bounds.minX = -P; L.bounds.maxX = P; L.bounds.minZ = -P; L.bounds.maxZ = P;
  box(0, -1, 0, 2 * P + T, 1, 2 * P + T);
  box(0, 0, -P, 2 * P + T, PH, T); box(0, 0, P, 2 * P + T, PH, T); box(-P, 0, 0, T, PH, 2 * P + T); box(P, 0, 0, T, PH, 2 * P + T);
  if (!arena) {
    // solo: the walls carry on upward unseen and unhookable, so their tops are not a place to camp, and a lid closes the sky
    const NG = { noNav: true, noGrapple: true };
    collider(0, PH, -P, 2 * P + T, 40, T, NG); collider(0, PH, P, 2 * P + T, 40, T, NG); collider(-P, PH, 0, T, 40, 2 * P + T, NG); collider(P, PH, 0, T, 40, 2 * P + T, NG);
    collider(0, 56, 0, 2 * P + 40, 8, 2 * P + 40, NG);
    const R = 96, C = -22;
    for (let k = 0; k < 6; k++) { const g = new THREE.TorusGeometry(R, 0.5, 5, 80, Math.PI); g.rotateY(k * Math.PI / 6); g.translate(0, C, 0); addGeo(g, INK.BLUE); }
    for (const h of [30, 46, 60, 70]) { const r = Math.sqrt(R * R - (h - C) * (h - C)); const g = new THREE.TorusGeometry(r, 0.4, 5, 96); g.rotateX(Math.PI / 2); g.translate(0, h, 0); addGeo(g, INK.BLUE); }
  }
  // ledges / balconies on the perimeter (grapple + stand)
  const ledges = [[-30, -E, 8, 1.6], [30, -E, 8, 1.6], [-E, 40, 1.6, 8], [E, -10, 1.6, 8], [-E, -30, 1.6, 6], [E, 35, 1.6, 6], [10, E, 8, 1.6], [-40, E, 6, 1.6]];
  for (const [x, z, w, d] of ledges) {
    box(x, 9, z, w, 0.4, d); box(x, 5.5, z, w, 0.4, d);
    if (arena) { box(x, 16, z, w, 0.4, d); ring(x, 20, z, 'y'); }
  }
  // spawn doorways in the perimeter (visual frames)
  const doorFrame = (x, z, alongX) => { if (alongX) { box(x - 1.2, 0, z, 0.3, 3.2, 0.5, { noCollide: true, ink: INK.BLACK }); box(x + 1.2, 0, z, 0.3, 3.2, 0.5, { noCollide: true, ink: INK.BLACK }); box(x, 3.0, z, 2.7, 0.3, 0.5, { noCollide: true, ink: INK.BLACK }); } else { box(x, 0, z - 1.2, 0.5, 3.2, 0.3, { noCollide: true, ink: INK.BLACK }); box(x, 0, z + 1.2, 0.5, 3.2, 0.3, { noCollide: true, ink: INK.BLACK }); box(x, 3.0, z, 0.5, 0.3, 2.7, { noCollide: true, ink: INK.BLACK }); } };
  for (const [x, z] of [[-D, 0], [D, 0], [-D, 30], [D, -30], [-D, -30], [D, 30]]) { doorFrame(x, z, false); spawn(x + (x < 0 ? 1.2 : -1.2), 0, z); }
  for (const [x, z] of [[0, -D], [0, D], [-30, D], [30, D]]) { doorFrame(x, z, true); spawn(x, 0, z + (z < 0 ? 1.2 : -1.2)); }
  if (arena) {
    // where a match drops people in: rooftops, the highway, the field edges and the outer ring
    for (const [x, y, z] of [[-34, 12.2, 12], [34, 12.2, 12], [-30, 7.2, -45], [16, 7.2, -45], [0, 7.4, -30], [-44, 0, -10], [44, 0, -10], [-40, 0, 40], [40, 0, 40], [0, 0, 55], [-58, 0, 0], [58, 0, 0], [0, 0, -58], [-54, 0, 54], [54, 0, -54]]) L.arenaSpawns.push(new THREE.Vector3(x, y, z));
    // a few low things on the field, nothing to hide a whole person
    box(-8, 0, 20, 3, 1, 1.2); box(10, 0, 26, 1.4, 1.2, 1.4); box(-12, 0, -8, 2.4, 0.8, 2.4); box(14, 0, -4, 2.4, 0.8, 2.4);
    for (const [x, z] of [[-56, 30], [56, -30], [30, -56], [-30, 56]]) { box(x, 0, z, 0.3, 7, 0.3, { noNav: true }); box(x, 7, z, 1.4, 0.3, 0.3, { noCollide: true }); addGeo(new THREE.SphereGeometry(0.45, 8, 6).translate(x + 0.7, 6.8, z), INK.ORANGE); }
    // the dome: ribs to look at, plus an invisible shell of bands that stops you and shrugs off the hook
    const R = 120, C = -30; const domeY = (x, z) => Math.sqrt(Math.max(1, R * R - x * x - z * z)) + C;
    for (let k = 0; k < 8; k++) { const g = new THREE.TorusGeometry(R, 0.6, 5, 96, Math.PI); g.rotateY(k * Math.PI / 8); g.translate(0, C, 0); addGeo(g, INK.BLUE); }
    for (const h of [38, 54, 68, 80, 88]) { const r = Math.sqrt(R * R - (h - C) * (h - C)); const g = new THREE.TorusGeometry(r, 0.5, 5, 128); g.rotateX(Math.PI / 2); g.translate(0, h, 0); addGeo(g, INK.BLUE); }
    addGeo(new THREE.SphereGeometry(2.4, 10, 8).translate(0, R + C, 0), INK.RED);
    const NG = { noNav: true, noGrapple: true };
    collider(0, 88, 0, 300, 10, 300, NG);
    for (let y0 = PH; y0 < 88; y0 += 4) { const inner = Math.sqrt(Math.max(0, R * R - (y0 + 4 - C) ** 2)); if (inner > P + T) continue; const o = inner + 80; collider(0, y0, -o, 320, 4, 160, NG); collider(0, y0, o, 320, 4, 160, NG); collider(-o, y0, 0, 160, 4, 320, NG); collider(o, y0, 0, 160, 4, 320, NG); }
    // a few pads hung from the dome, spread over the map so a swing has somewhere to land
    const cable = (x, y, z) => box(x, y, z, 0.12, Math.max(1, domeY(x, z) - y), 0.12, { noCollide: true, ink: INK.BLACK });
    const pad = (x, y, z, w, d) => { box(x, y, z, w, 0.5, d, { noNav: true }); cable(x, y + 0.5, z); ring(x, y - 1.3, z, 'y'); };
    for (const [x, y, z, w, d] of [[0, 24, 0, 8, 8], [-42, 18, -24, 6, 6], [44, 21, 30, 6, 6], [28, 27, -46, 5, 5], [-30, 30, 44, 5, 5]]) pad(x, y, z, w, d);
    // paper planes big enough to hook: they loop around the map at different heights
    planes(4, 30, 26, { scale: 1.7, rStep: 9, hStep: 6, speed: 0.11, ink: INK.BLUE });
  }

  // ---------------- central tower (solo only: a match wants the field open) ----------------
  if (!arena) {
    const W = 14, H = 4, hw = W / 2;
    for (let f = 1; f <= 4; f++) slab(-hw, -hw, hw, hw, f * H, 0.4);
    for (const [px, pz] of [[-6.6, -6.6], [6.6, -6.6], [-6.6, 6.6], [6.6, 6.6], [0, -6.6], [0, 6.6], [-6.6, 0], [6.6, 0]]) box(px, 0, pz, 0.8, 16, 0.8);
    for (let f = 1; f <= 3; f++) {
      const y = f * H;
      rail(-hw, hw, -1.5, hw, y); rail(1.5, hw, hw, hw, y); // south edge with a gap
      rail(-hw, -hw, hw, -hw, y); // west
      rail(hw, -hw, hw, hw, y); // east
      rail(-hw, -hw, -6.5, -hw, y); rail(3.5, -hw, hw, -hw, y); // north edge with landing gaps
    }
    // roof parapet with gaps, crane
    rail(-5, -hw, hw, -hw, 16); rail(-hw, hw, -1.5, hw, 16); rail(1.5, hw, hw, hw, 16); rail(-hw, -hw, -hw, hw, 16); rail(hw, -hw, hw, 3, 16);
    box(5.5, 16, 5.5, 1, 10, 1); box(5.5, 25.2, 5.5, 1.6, 1.4, 1.6, { noCollide: true });
    box(11.5, 25, 5.5, 16, 0.8, 0.8); box(1, 25, 5.5, 5, 0.8, 0.8); box(-0.5, 23.6, 5.5, 2, 1.6, 1.6);
    box(19, 20.5, 5.5, 0.08, 4.6, 0.08, { noCollide: true, ink: INK.BLACK });
    ring(19, 19.8, 5.5, 'x'); ring(19.5, 24.6, 5.5, 'z');   // only the crane keeps its rings
    // exterior switchback stairs on the north face (x runs -5..1.3, landings each side)
    // two-lane switchback: flights alternate between lanes so no flight sits directly under the next one
    let y = 0;
    for (let f = 0; f < 4; f++) {
      const dir = f % 2 === 0 ? '+x' : '-x'; const sx = dir === '+x' ? -5 : 1.3; const lane = f % 2 === 0 ? -8.3 : -10.3;
      stairs(sx, y, lane, dir, 14, 1.8); y += 4;
      const lx = dir === '+x' ? 2.4 : -6.1; slab(lx - 1.1, -11.4, lx + 1.1, -7, y, 0.4);
      rail(lx - 1.1, -11.4, lx + 1.1, -11.4, y);
    }
    spawn(0, 8, 0); spawn(0, 4, 3); sniper(0, 16, -3); pickup(0, 12, 0); pickup(-4, 8, 4); pickup(0, 16, 0);
  }

  // ---------------- building A (west): 3 floors, fire escape, ruler bridge to the tower ----------------
  {
    const x1 = -43, x2 = -25, z1 = 4, z2 = 20, H = 4;
    for (let f = 1; f <= 3; f++) slab(x1, z1, x2, z2, f * H, 0.4);
    // exterior walls with doors/windows
    wallZ(z1, z2, x2, 0, 12, 0.4, [[10, 13, 0, 3.2], [6, 9, 5, 7], [14, 17, 5, 7], [6, 9, 9, 11], [14, 17, 9, 11]]); // east face
    wallZ(z1, z2, x1, 0, 12, 0.4, [[8, 11, 0, 3.2], [8, 11, 4.5, 7.5], [8, 11, 8.5, 11.5]]); // west face
    wallX(x1, x2, z1, 0, 12, 0.4, [[-36, -33, 0, 3.2], [-40, -37, 5, 7], [-31, -28, 5, 7], [-36, -32, 8.5, 11.5]]); // north face
    wallX(x1, x2, z2, 0, 12, 0.4, [[-36, -32, 0, 3.2], [-31, -27, 0, 3.2], [-42, -39, 0, 3.2], [-37.2, -33.5, 4.05, 7.2], [-36, -32, 8.4, 11.4], [-41, -27, 4.6, 7.6], [-29, -25.5, 8.05, 11.2]]); // south face
    // interior partitions
    wallX(x1, x2, 12, 0, 4, 0.3, [[-40, -37.5], [-30, -27.5]]);
    wallX(x1, x2, 12, 4, 4, 0.3, [[-36, -32]]);
    wallZ(z1, z2, -34, 8, 4, 0.3, [[8, 11], [14, 17]]);
    // roof parapet with gaps
    rail(x1, z1, -37, z1, 12); rail(-31, z1, x2, z1, 12); rail(x1, z2, -37.4, z2, 12); rail(-34.4, z2, x2, z2, 12); rail(x1, z1, x1, z2, 12); rail(x2, z1, x2, 9, 12); rail(x2, 15, x2, z2, 12);
    // fire escape: switchback on the south face (z 21..23)
    let y = 0;
    for (let f = 0; f < 3; f++) {
      const dir = f % 2 === 0 ? '-x' : '+x'; const sx = dir === '-x' ? -28.5 : -34.8; const lane = f % 2 === 0 ? 21.2 : 23.2;
      stairs(sx, y, lane, dir, 14, 1.8); y += 4;
      const lx = dir === '-x' ? -35.9 : -27.4; slab(lx - 1.1, 20.2, lx + 1.1, 24.4, y, 0.4);
      rail(lx - 1.1, 24.4, lx + 1.1, 24.4, y);
    }
    // ruler bridge from the A roof: to the tower's third floor in solo, right across to building B in a match (y=12)
    { const bx2 = arena ? 24.2 : -7; const len = bx2 + 25.2;
      box((bx2 - 25.2) / 2, 11.6, 6, len, 0.4, 2.4, { ink: INK.ORANGE });
      for (let i = 0; i <= Math.floor(len); i++) box(-25 + i, 12, 5, 0.06, 0.02, i % 5 === 0 ? 0.6 : 0.35, { noCollide: true, ink: INK.BLACK });
      rail(-25, 7.2, bx2, 7.2, 12, { ink: INK.ORANGE }); if (arena) rail(-25, 4.8, bx2, 4.8, 12, { ink: INK.ORANGE }); }
    
    spawn(-34, 12, 12); spawn(-40, 0, 18); sniper(-27, 12, 6); pickup(-34, 4, 12); pickup(-30, 12, 16); pickup(-40, 8, 8);
  }

  // ---------------- building B (east): warehouse with catwalk + skylight ----------------
  {
    const x1 = 24, x2 = 44, z1 = 4, z2 = 20;
    // roof with a 6x6 skylight hole in the middle
    slab(x1, z1, x2, 9, 12, 0.4); slab(x1, 15, x2, z2, 12, 0.4); slab(x1, 9, 31, 15, 12, 0.4); slab(37, 9, x2, 15, 12, 0.4);
    wallZ(z1, z2, x1, 0, 12, 0.4, [[10, 14, 0, 3.6], [6, 9, 7, 10], [15, 18, 7, 10]]); // west face
    wallZ(z1, z2, x2, 0, 12, 0.4, [[7, 10, 0, 3.2], [14, 17, 0, 3.2], [8, 16, 7, 10]]); // east face
    wallX(x1, x2, z1, 0, 12, 0.4, [[32, 36, 0, 3.6], [27, 30, 7, 10], [38, 41, 7, 10]]); // north face
    wallX(x1, x2, z2, 0, 12, 0.4, [[26, 29, 0, 3.2], [39, 42, 0, 3.2], [33.5, 36.5, 4.05, 7.2], [25.5, 28.5, 8.05, 11.2], [32, 36, 8, 11]]); // south face
    // catwalk at y=6 around the inside walls (1.6 wide), interior stairs along the west wall
    slab(x1 + 0.4, z1 + 0.4, x1 + 2, z2 - 0.4, 6, 0.3); slab(x2 - 2, z1 + 0.4, x2 - 0.4, z2 - 0.4, 6, 0.3);
    slab(x1 + 2, z1 + 0.4, x2 - 2, z1 + 2, 6, 0.3); slab(x1 + 2, z2 - 2, x2 - 2, z2 - 0.4, 6, 0.3);
    rail(x1 + 2, z1 + 2, x1 + 2, 9, 6); rail(x1 + 2, 15, x1 + 2, 17, 6); rail(x2 - 2, z1 + 2, x2 - 2, z2 - 2, 6);
    rail(x1 + 2, z1 + 2, 31, z1 + 2, 6); rail(37, z1 + 2, x2 - 2, z1 + 2, 6); rail(x1 + 2, z2 - 2, x2 - 2, z2 - 2, 6);
    stairs(26.2, 0, 8.6, '+z', 21, 1.6, { rise: 6 / 21, run: 0.45 }); // arrives at z=18.05, y=6 onto the catwalk
    // crates inside
    box(34, 0, 12, 2.4, 2.4, 2.4); box(36.4, 0, 12, 2.4, 1.2, 2.4); box(30, 0, 16, 1.6, 1.6, 1.6, { ink: INK.GREEN });
    // exterior switchback on the south face to the roof (z 21..23)
    let y = 0;
    for (let f = 0; f < 3; f++) {
      const dir = f % 2 === 0 ? '+x' : '-x'; const sx = dir === '+x' ? 27.5 : 33.8; const lane = f % 2 === 0 ? 21.2 : 23.2;
      stairs(sx, y, lane, dir, 14, 1.8); y += 4;
      const lx = dir === '+x' ? 34.9 : 26.4; slab(lx - 1.1, 20.2, lx + 1.1, 24.4, y, 0.4);
      rail(lx - 1.1, 24.4, lx + 1.1, 24.4, y);
    }
    rail(x1, z1, 31, z1, 12); rail(37, z1, x2, z1, 12); rail(x1, z2, 33.4, z2, 12); rail(36.4, z2, x2, z2, 12); rail(x2, z1, x2, z2, 12); rail(x1, z1, x1, 9, 12); rail(x1, 15, x1, z2, 12);
    // plank bridge tower floor 3 -> B roof
    box(15.5, 11.6, 6, 17.4, 0.4, 2.2); rail(7, 4.9, 24, 4.9, 12);
    
    spawn(34, 12, 18); spawn(40, 0, 8); sniper(26, 12, 18); pickup(34, 0, 12); pickup(34, 6, 19); pickup(42, 12, 6);
  }

  // ---------------- highway ----------------
  {
    const z = -30, y = 7;
    slab(-52, z - 4.5, 52, z + 4.5, y, 0.6);
    wallX(-52, 52, z - 4.3, y, 0.9, 0.4, [[-33, -29], [27, 31], [-2, 2]]); // north barrier gaps: bridges to houses
    wallX(-52, 52, z + 4.3, y, 0.9, 0.4, [[-36.5, -33], [33, 36.5]]); // south barrier gaps: stairs
    for (let x = -48; x <= 48; x += 12) box(x, 0, z, 1.4, 6.4, 1.4);
    stairs(-46.5, 0, z + 5.5, '+x', 25, 2, { rise: 0.28, run: 0.45 }); stairs(46.5, 0, z + 5.5, '-x', 25, 2, { rise: 0.28, run: 0.45 });
    
    // road markings
    for (let x = -50; x < 50; x += 4) box(x + 1, y, z, 2, 0.02, 0.2, { noCollide: true, ink: INK.BLACK });
    spawn(-48, y, z); spawn(48, y, z); sniper(0, y, z); pickup(-10, y, z); pickup(24, y, z);
  }

  // ---------------- row houses (north) ----------------
  {
    const z = -45;
    box(-30, 0, z, 14, 7, 10); box(-8, 0, z, 14, 11, 10); box(16, 0, z, 14, 7, 10);
    // bridges from the highway to house 1 and house 3 (y=7)
    box(-31, 6.7, -37.25, 2.6, 0.3, 5.5); box(29, 6.7, -37.25, 2.6, 0.3, 5.5); box(0, 6.7, -37.25, 2.6, 0.3, 5.5);
    rail(-32.3, -40, -32.3, -34.5, 7); rail(-29.7, -40, -29.7, -34.5, 7); rail(27.7, -40, 27.7, -34.5, 7); rail(30.3, -40, 30.3, -34.5, 7);
    // stairs house1 roof -> house2 roof (over the gap)
    stairs(-23, 7, z, '+x', 14, 2.2); slab(-16.9, z - 1.1, -15, z + 1.1, 11, 0.4);
    // stairs house3 roof -> house2 roof
    stairs(9, 7, z, '-x', 14, 2.2); slab(-1, z - 1.1, 2.9, z + 1.1, 11, 0.4);
    // chimneys, water tank, doodle antenna
    box(-33, 7, z - 3, 1.2, 1.6, 1.2); box(19, 7, z + 3, 1.2, 1.4, 1.2); cyl(-10, 11, z - 2.5, 1.4, 2.6, { seg: 14 });
    box(-5, 11, z + 3, 0.1, 4, 0.1, { noCollide: true, ink: INK.BLACK });
    
    spawn(-8, 11, z); spawn(-30, 7, z - 3); spawn(16, 7, z); sniper(-8, 11, z - 3); sniper(16, 7, z + 2); pickup(-8, 11, z + 2); pickup(-30, 7, z);
  }

  // ---------------- south plaza: containers, crates, bus, doodle props (solo only) ----------------
  if (!arena) {
    box(-14, 0, 34, 2.5, 2.6, 6.2, { ink: INK.GREEN }); box(-14, 2.6, 34, 2.5, 2.6, 6.2, { ink: INK.ORANGE });
    box(14, 0, 36, 6.2, 2.6, 2.5); box(17, 2.6, 36, 3, 2.6, 2.5, { ink: INK.GREEN });
    box(-6, 0, 28, 1.4, 1.4, 1.4); box(-4.5, 0, 28.5, 1.2, 1.2, 1.2); box(-5.3, 1.4, 28.2, 1.0, 1.0, 1.0);
    box(8, 0, 26, 1.6, 1.6, 1.6); box(9.6, 0, 26.4, 1.2, 1.2, 1.2);
    // bus
    box(24, 0.6, 40, 11, 3.2, 2.8); box(24, 0, 40, 10, 0.6, 2.6, { noCollide: true }); for (const x of [20, 28]) { cyl(x, 0, 41.5, 0.55, 0.4, { noCollide: true, seg: 10, ink: INK.BLACK }); cyl(x, 0, 38.5, 0.55, 0.4, { noCollide: true, seg: 10, ink: INK.BLACK }); }
    // giant pencil lying on the ground (orange body, black tip, pink eraser)
    { const g = new THREE.CylinderGeometry(0.8, 0.8, 16, 6); g.rotateZ(Math.PI / 2); g.translate(-30, 0.8, 44); addGeo(g, INK.ORANGE); collider(-30, 0, 44, 16, 1.6, 1.6);
      const tip = new THREE.ConeGeometry(0.8, 2.4, 6); tip.rotateZ(-Math.PI / 2); tip.translate(-20.8, 0.8, 44); addGeo(tip, INK.BLACK); collider(-20.8, 0, 44, 2.4, 1.6, 1.6);
      const er = new THREE.CylinderGeometry(0.82, 0.82, 1.6, 8); er.rotateZ(Math.PI / 2); er.translate(-38.8, 0.8, 44); addGeo(er, INK.PINK); collider(-38.8, 0, 44, 1.6, 1.64, 1.64); }
    // giant eraser block (pink) + coffee mug (blue) props to climb
    box(38, 0, 40, 6, 2.2, 3.2, { ink: INK.PINK }); box(38, 2.2, 40, 6, 0.8, 3.2, { ink: INK.BLUE });
    cyl(-40, 0, 32, 2.6, 3.4, { seg: 16 }); { const h = new THREE.TorusGeometry(1.4, 0.35, 8, 16); h.translate(-36.6, 1.8, 32); addGeo(h, INK.BLUE); }
    // lamp posts + benches
    for (const [x, z] of [[-10, 46], [10, 46], [-22, 24], [22, 24]]) { box(x, 0, z, 0.25, 6, 0.25); box(x, 6, z, 1.4, 0.3, 0.5, { noCollide: true }); }
    for (const [x, z] of [[-4, 46], [4, 46]]) { box(x, 0.4, z, 3, 0.15, 0.6); box(x, 0, z, 2.6, 0.4, 0.2, { noCollide: true }); }
    pickup(-6, 0, 36); pickup(6, 0, 36); pickup(-30, 1.6, 44); pickup(38, 3, 40); pickup(0, 0, 10);
    // scattered cover in the open middle areas
    box(-16, 0, -8, 2.2, 1.2, 2.2); box(18, 0, -10, 2.2, 1.6, 2.2); box(-20, 0, 8, 1.6, 1.0, 3); box(20, 0, -2, 3, 1.0, 1.6);
    box(-8, 0, -18, 4, 1.1, 1.2); box(8, 0, -18, 4, 1.1, 1.2); box(0, 0, 22, 5, 0.5, 1.4); box(-24, 0, -18, 2.4, 2.6, 2.4, { ink: INK.ORANGE }); box(26, 0, -18, 2.4, 2.6, 2.4, { ink: INK.GREEN });
  }

  // ---------------- sky doodles ----------------
  {
    sphere(-90, 110, -160, 12, { seg: 12 });
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; const g = new THREE.BoxGeometry(6, 0.7, 0.7); g.rotateZ(a); g.translate(-90 + Math.cos(a) * 19, 110 + Math.sin(a) * 19, -160); addGeo(g, INK.BLUE); }
    for (const [cx, cy, cz, s] of [[60, 70, -170, 1], [-20, 75, -190, 1.3], [140, 60, -80, 0.9], [-150, 65, 40, 1.1], [30, 80, 180, 1.2], [-90, 60, 170, 0.8]]) {
      for (let i = 0; i < 6; i++) sphere(cx + (i - 2.5) * 5 * s, cy + Math.sin(i * 1.7) * 2.5 * s, cz, (4 + (i % 3)) * s, { seg: 10 });
    }
  }

  L.teamSpawns = [[-40, 0, 18], [-34, 12, 12], [-48, 7, -30], [-52, 0, 30], [-30, 7, -48]].map(([x, y, z]) => new THREE.Vector3(x, y, z));
  L.teamSpawns = [L.teamSpawns, [[40, 0, 8], [34, 12, 18], [48, 7, -30], [52, 0, 30], [16, 7, -45]].map(([x, y, z]) => new THREE.Vector3(x, y, z))];
  if (!arena) planes(3, 30, 30, { rStep: 8, hStep: 6, scale: 1.4 });
  return B.finish();
}

// ============================ map 5: Le Brouillon ============================
// The practice page: a margin of the notebook where things are drawn only to be learned on.
// It is one straight course read from +z to -z, one station per thing the game asks you to know,
// each raised on its own sheet so you always see the next one from the one you are standing on.
// The stations are laid out along STOPS below and everything else is built around them, so moving
// a lesson means moving one number rather than rebuilding the corridor.
export const TUTO_STOPS = {
  start:   { z: 46, y: 2 },     // se déplacer, regarder
  range:   { z: 26, y: 2 },     // tirer, recharger
  jumps:   { z: 4,  y: 2 },     // sauter, double saut
  slide:   { z: -14, y: 2 },    // sprinter, glisser
  wall:    { z: -30, y: 2 },    // saut mural
  swing:   { z: -48, y: 8 },    // grappin
  arena:   { z: -64, y: 2 },    // tout à la fois
};
function buildTutorial(B, arena = false) {
  const { L, box, slab, stairs, rail, ring, spawn, sniper, pickup, addGeo, collider, breakable, prop, mesh, scene } = B;
  const OR = INK.ORANGE, RD = INK.RED, BK = INK.BLACK, BL = INK.BLUE, GR = INK.GREEN, PK = INK.PINK;
  L.key = 'tuto'; L.playerStart.set(0, 2, TUTO_STOPS.start.z + 6);
  const P = 60; L.bounds = { minX: -P, maxX: P, minZ: -80, maxZ: 60 };
  // du papier quadrillé propre : c'est une page d'exercices, pas un décor
  L.style = { paper: [0.972, 0.968, 0.945], lines: 1, inks: [
    [0.10, 0.19, 0.76], [0.86, 0.12, 0.20], [0.22, 0.24, 0.30], [0.95, 0.55, 0.08], [0.12, 0.60, 0.30], [0.90, 0.40, 0.66]] };

  const S = TUTO_STOPS;
  // le sol général, et un couloir de plateformes qui descend la page
  box(0, -1, -10, 2 * P + 8, 1, 150, { ink: BL, noCollide: true });
  slab(-P, -80, P, 60, 2, 2, { ink: BL });
  // des marges tracées de chaque côté : on ne quitte pas la feuille
  for (const k of [-1, 1]) box(k * (P - 1), 2, -10, 2, 14, 150, { ink: BK });
  box(0, 2, -79, 2 * P, 14, 2, { ink: BK }); box(0, 2, 59, 2 * P, 14, 2, { ink: BK });
  collider(0, 30, -10, 2 * P + 20, 6, 160, { noNav: true, noGrapple: true });

  // un panneau numéroté devant chaque station, pour qu'on sache où on va
  const marker = (n, z, x = 0) => {
    box(x - 0.08, 2, z, 0.16, 2.6, 0.16, { ink: BK, noCollide: true });
    box(x, 4.4, z, 2.2, 1.4, 0.12, { ink: BL, noCollide: true });
    for (let i = 0; i < n; i++) box(x - 0.8 + i * 0.36, 4.7, z - 0.1, 0.14, 0.8, 0.06, { ink: RD, noCollide: true });
  };

  // ---------------- 1 · se déplacer et regarder ----------------
  marker(1, S.start.z + 3, -4);
  for (const k of [-1, 1]) box(k * 7, 2, S.start.z, 1.2, 3.2, 1.2, { ink: BK });
  addGeo(new THREE.TorusGeometry(2.2, 0.14, 6, 20).rotateX(Math.PI / 2).translate(0, 2.2, S.start.z), OR);

  // ---------------- 2 · le stand de tir ----------------
  marker(2, S.range.z + 6, -5);
  // une cible : un disque de papier sur un pied, qui vole en morceaux quand on la touche
  const target = (x, y, z, r = 1.1) => breakable('cible', x, y, z, r * 2, r * 2, 0.4, (g) => {
    g.add(mesh(new THREE.CylinderGeometry(r, r, 0.12, 16).rotateX(Math.PI / 2), BL));
    g.add(mesh(new THREE.CylinderGeometry(r * 0.62, r * 0.62, 0.16, 14).rotateX(Math.PI / 2), OR));
    g.add(mesh(new THREE.CylinderGeometry(r * 0.24, r * 0.24, 0.2, 12).rotateX(Math.PI / 2), RD));
    g.add(mesh(new THREE.BoxGeometry(0.16, 2.2, 0.16).translate(0, -r - 1.1, 0), BK));
  }, { hp: 1, ink: OR });
  L.targets = { range: [], far: [] };
  for (const x of [-6, -2, 2, 6]) { target(x, 3.6, S.range.z); L.targets.range.push([x, 3.6, S.range.z]); }
  // le stand long, pour l'arbalète : les cibles sont loin et hautes, le carreau retombe
  for (const [x, y] of [[-10, 7], [0, 9], [10, 7]]) { target(x, y, S.range.z - 16, 0.9); L.targets.far.push([x, y, S.range.z - 16]); }
  for (const k of [-1, 1]) box(k * 12, 2, S.range.z - 16, 3, 6, 3, { ink: BK });
  pickup(0, 2, S.range.z + 3); pickup(-8, 2, S.range.z + 3);

  // ---------------- 3 · sauter, puis sauter encore ----------------
  marker(3, S.jumps.z + 8, -5);
  const step = (x, y, z, w = 4, d = 4) => slab(x - w / 2, z - d / 2, x + w / 2, z + d / 2, y, 1.4, { ink: BL });
  step(-6, 4.2, S.jumps.z + 4); step(0, 6.4, S.jumps.z); step(6, 8.6, S.jumps.z - 4);
  step(0, 11.5, S.jumps.z - 9, 6, 5);                       // celle-ci ne s'atteint qu'en double saut
  for (const k of [-1, 1]) box(k * 14, 2, S.jumps.z, 2, 12, 2, { ink: BK });
  pickup(0, 11.5, S.jumps.z - 9);

  // ---------------- 4 · sprinter et glisser ----------------
  marker(4, S.slide.z + 7, -5);
  // un tunnel bas : debout ça ne passe pas, en glissade oui
  box(0, 2, S.slide.z, 12, 1.15, 8, { ink: BL, noCollide: true });
  box(0, 3.15, S.slide.z, 12, 4.5, 8, { ink: BK });          // le plafond du tunnel
  for (const k of [-1, 1]) box(k * 6.6, 2, S.slide.z, 1.2, 7.6, 8, { ink: BK });
  addGeo(new THREE.BoxGeometry(11, 0.1, 0.1).translate(0, 3.1, S.slide.z + 4), RD);

  // ---------------- 5 · le puits à sauts muraux ----------------
  marker(5, S.wall.z + 7, -6);
  for (const k of [-1, 1]) box(k * 2.6, 2, S.wall.z, 1.4, 20, 7, { ink: BK });
  box(0, 2, S.wall.z - 4.2, 7, 20, 1.4, { ink: BK });
  slab(-3.4, S.wall.z - 4, 3.4, S.wall.z + 3.4, 20, 1.4, { ink: BL });   // la sortie, tout en haut
  // des marques sur les deux parois, à la hauteur de chaque rebond
  for (let i = 0; i < 5; i++) for (const k of [-1, 1]) box(k * 1.95, 5 + i * 3.2, S.wall.z, 0.12, 0.5, 5, { ink: OR, noCollide: true });
  pickup(0, 20, S.wall.z);

  // ---------------- 6 · le grappin ----------------
  marker(6, S.swing.z + 10, -6);
  slab(-6, S.swing.z + 5, 6, S.swing.z + 11, 8, 1.6, { ink: BL });        // le départ, en hauteur
  stairs(0, 2, S.swing.z + 15, '-z', 12, 6, { ink: BL, rise: 0.5, run: 0.34 });
  slab(-7, S.swing.z - 12, 7, S.swing.z - 5, 8, 1.6, { ink: BL });        // l'arrivée, de l'autre côté du vide
  for (const z of [S.swing.z + 2, S.swing.z - 2]) ring(0, 15, z);         // deux anneaux au-dessus du vide
  ring(0, 14, S.swing.z - 8);
  box(0, -1, S.swing.z, 30, 1, 16, { ink: RD, noCollide: true });         // le vide : de l'encre fraîche
  pickup(0, 8, S.swing.z - 8);

  // ---------------- 7 · l'arène finale ----------------
  marker(7, S.arena.z + 9, -6);
  slab(-16, -76, 16, S.arena.z + 8, 2, 2, { ink: BL });
  for (const k of [-1, 1]) { box(k * 11, 2, S.arena.z, 3, 5, 3, { ink: BK }); box(k * 6, 2, S.arena.z - 8, 2.5, 3.5, 2.5, { ink: BK }); }
  ring(0, 9, S.arena.z);
  for (const [x, z] of [[-12, S.arena.z - 10], [12, S.arena.z - 10], [0, -74]]) spawn(x, 2, z);
  for (const [x, y, z] of [[-11, 7, S.arena.z], [11, 7, S.arena.z]]) sniper(x, y, z);
  for (const [x, z] of [[-8, S.arena.z + 4], [8, S.arena.z + 4], [0, S.arena.z - 12]]) pickup(x, 2, z);
  // un tas de caisses pour la grenade
  if (!arena) {
    const crate = (x, y, z) => breakable('caisse', x, y, z, 1.5, 1.5, 1.5, (g) => {
      g.add(mesh(new THREE.BoxGeometry(1.5, 1.5, 1.5).translate(0, 0.75, 0), OR));
      for (const k of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(1.56, 0.14, 0.14).translate(0, 0.75 + k * 0.45, 0.78), BK));
    }, { hp: 24, ink: OR });
    L.targets.crates = [];
    for (const [x, y, z] of [[-2, 2, S.arena.z - 4], [-0.4, 2, S.arena.z - 5.4], [1.2, 2, S.arena.z - 4],
                             [-1.2, 3.5, S.arena.z - 4.7], [0.4, 3.5, S.arena.z - 4.7], [-0.4, 5, S.arena.z - 4.7]]) {
      crate(x, y, z); L.targets.crates.push([x, y, z]);
    }
  }
  // et un mannequin qui te tire dessus pour t'apprendre la parade
  L.dummy = { x: 0, y: 2, z: S.arena.z - 16 };
  box(0, 2, S.arena.z - 16, 4, 0.6, 4, { ink: BK });

  for (const [x, y, z] of [[0, 2, S.start.z], [0, 2, S.range.z], [0, 11.5, S.jumps.z - 9],
                           [0, 2, S.slide.z], [0, 20, S.wall.z], [0, 8, S.swing.z - 8], [0, 2, S.arena.z]]) L.arenaSpawns.push(new THREE.Vector3(x, y, z));

  // le ciel : rien, juste quelques ratures et un soleil au crayon
  addGeo(new THREE.SphereGeometry(7, 12, 9).translate(-60, 60, 90), OR);
  for (let i = 0; i < 10; i++) { const a = rand(0, TAU); addGeo(new THREE.BoxGeometry(rand(8, 20), 0.5, 0.5).rotateY(a).translate(rand(-70, 70), rand(30, 55), rand(-90, 60)), BK); }

  B.finish(); return L;
}

export function buildLevel(scene, world, key = 'warzone', opts = {}) {
  if (key === 'warzone-xl') return buildWarzoneXL(createBuilder(scene, world, { chunk: XL_CHUNK }), opts);
  const B = createBuilder(scene, world);
  return key === 'tuto' ? buildTutorial(B, !!opts.arena)
    : key === 'district' ? buildDistrict(B, !!opts.arena)
    : buildWarzone(B, !!opts.arena);
}

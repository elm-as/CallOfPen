// Navigation grid generated from the collision world: one node per walkable surface per cell,
// 8-directional links, A* on top. Two build modes share one implementation:
//
//   eager - the whole bounding box up front, for the small hand-authored maps
//   lazy  - one chunk at a time, on request, time-sliced across frames, with least-recently-used
//           eviction so a kilometre-wide map keeps a bounded number of nodes alive
//
// The lazy path exists because the XL map is 1200 m across: a full 1.5 m grid is ~650 000 nodes and
// three seconds of frozen main thread. Bots only ever need fine nav near themselves, so the grid
// follows the action instead of covering the page.
import * as THREE from 'three';

const _min = new THREE.Vector3(), _max = new THREE.Vector3(), _q = [];
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

// Chunk lifecycle
const EMPTY = 0, QUEUED = 1, BUILT = 2;

class Heap {
  constructor() { this.a = []; }
  push(f, n) { const a = this.a; a.push([f, n]); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() { const a = this.a; const top = a[0]; const last = a.pop(); if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } } return top; }
  get size() { return this.a.length; }
}

export class NavGrid {
  constructor(world, bounds, cell = 1.0, opts = {}) {
    this.world = world; this.cell = cell;
    this.minX = bounds.minX; this.minZ = bounds.minZ;
    this.nx = Math.ceil((bounds.maxX - bounds.minX) / cell); this.nz = Math.ceil((bounds.maxZ - bounds.minZ) / cell);
    this.nodes = []; this.cells = new Array(this.nx * this.nz).fill(null);
    this._gen = null; this._searchId = 0;
    this._free = [];                   // recycled node slots, so eviction does not shift ids
    // chunking: cpc cells per chunk edge
    this.lazy = !!opts.lazy;
    this.cpc = Math.max(1, Math.round((opts.chunk || 64) / cell));
    this.ncx = Math.ceil(this.nx / this.cpc); this.ncz = Math.ceil(this.nz / this.cpc);
    const nc = this.ncx * this.ncz;
    this.built = new Uint8Array(nc);
    this.sealed = new Uint8Array(nc);
    this.used = new Int32Array(nc);     // tick of last request, for LRU eviction
    this.pending = new Map();           // chunk index -> squared metres from the requester
    this.maxChunks = opts.maxChunks || Infinity;
    this.tick = 0; this.builtCount = 0; this.nodeCount = 0; this.buildMs = 0;
    this._job = null; this._sealJob = null; this._sealQ = [];
  }

  // ---------------- chunk bookkeeping ----------------
  _chunkAt(ix, iz) { return Math.floor(iz / this.cpc) * this.ncx + Math.floor(ix / this.cpc); }
  _chunkBox(ci) {
    const cpc = this.cpc, jx = ci % this.ncx, jz = Math.floor(ci / this.ncx);
    const x0 = jx * cpc, z0 = jz * cpc;
    return { jx, jz, x0, z0, x1: Math.min(x0 + cpc, this.nx), z1: Math.min(z0 + cpc, this.nz) };
  }
  chunkAtPos(x, z) {
    const ix = Math.floor((x - this.minX) / this.cell), iz = Math.floor((z - this.minZ) / this.cell);
    if (ix < 0 || iz < 0 || ix >= this.nx || iz >= this.nz) return -1;
    return this._chunkAt(ix, iz);
  }
  // is there usable fine-grained nav under this position yet?
  ready(pos) { const ci = this.chunkAtPos(pos.x, pos.z); return ci >= 0 && this.built[ci] === BUILT; }

  // Ask for fine nav around a point. Cheap enough to call every frame for the player and each
  // active bot; it only stamps LRU ticks and enqueues what is missing.
  request(pos, radius = 112) {
    if (!this.lazy) return;
    const span = this.cpc * this.cell;
    const cx = Math.floor((pos.x - this.minX) / span), cz = Math.floor((pos.z - this.minZ) / span);
    const r = Math.max(0, Math.ceil(radius / span));
    for (let jz = cz - r; jz <= cz + r; jz++) for (let jx = cx - r; jx <= cx + r; jx++) {
      if (jx < 0 || jz < 0 || jx >= this.ncx || jz >= this.ncz) continue;
      const ci = jz * this.ncx + jx;
      this.used[ci] = this.tick;                       // touched this frame: never evicted below
      if (this.built[ci] === BUILT) continue;
      const mx = this.minX + (jx + 0.5) * span, mz = this.minZ + (jz + 0.5) * span;
      const d2 = (mx - pos.x) ** 2 + (mz - pos.z) ** 2;
      const cur = this.pending.get(ci);
      if (cur === undefined || d2 < cur) this.pending.set(ci, d2);
      this.built[ci] = QUEUED;
    }
  }

  // Spend up to `ms` milliseconds building queued chunks. Work is sliced at cell granularity, so a
  // single chunk (which costs ~40 ms in one go at 1.5 m cells) never lands inside one frame.
  update(ms = 6) {
    if (!this.lazy) return 0;
    const t0 = performance.now(), deadline = t0 + ms;
    let guard = 0;
    for (;;) {
      if (this._job) {
        if (!this._advance(this._job, 96)) { this._sealQ.push(...this._job.seal); this._job = null; }
      } else if (this._sealJob) {
        if (!this._advanceSeal(this._sealJob, 48)) this._sealJob = null;
      } else if (this._sealQ.length) {
        this._sealJob = this._beginSeal(this._sealQ.pop());
      } else if (this.pending.size) {
        this._job = this._beginJob(this._takeNearest());
      } else break;
      if (++guard > 20000 || performance.now() >= deadline) break;
    }
    this.buildMs += performance.now() - t0;
    // Eviction runs before the tick advances, so anything requested during THIS frame still
    // compares as used >= tick and is safe.
    for (let k = 0; k < 4 && this.builtCount > this.maxChunks; k++) if (!this._evictOldest()) break;
    this.tick++;
    return guard;
  }

  _takeNearest() {
    let bestCi = -1, bestD = Infinity;
    for (const [ci, d] of this.pending) if (d < bestD) { bestD = d; bestCi = ci; }
    this.pending.delete(bestCi);
    return bestCi;
  }

  // ---------------- node + link construction ----------------
  // Every walkable surface in one column becomes a node, as long as a body fits standing on it.
  _cellNodes(ix, iz) {
    const w = this.world, c = this.cell;
    const x = this.minX + (ix + 0.5) * c, z = this.minZ + (iz + 0.5) * c;
    _min.set(x - 0.05, -30, z - 0.05); _max.set(x + 0.05, 90, z + 0.05); w.query(_min, _max, _q);
    if (_q.length === 0) return;
    const tops = new Set();
    for (const b of _q) if (!b.data.noNav) tops.add(b.max.y);
    for (const y of [...tops].sort((a, b) => a - b)) {
      if (y < -5 || y > 70) continue;
      _min.set(x - 0.3, y + 0.5, z - 0.3); _max.set(x + 0.3, y + 1.85, z + 0.3);
      if (w.overlapsAABB(_min, _max)) continue;
      const n = { x, y, z, ix, iz, links: [] };
      let id;
      if (this._free.length) { id = this._free.pop(); this.nodes[id] = n; } else { id = this.nodes.length; this.nodes.push(n); }
      this.nodeCount++;
      const ci = iz * this.nx + ix; (this.cells[ci] || (this.cells[ci] = [])).push(id);
    }
  }
  _linkPair(A, B, idB, dx, dz, dedup) {
    if (dedup) { for (const l of A.links) if (l.to === idB) return; }
    const dy = B.y - A.y;
    if (dy > 1.35 || dy < -8) return;
    if (dx !== 0 && dz !== 0 && (!this._hasNodeNear(A.ix + dx, A.iz, A.y, B.y) || !this._hasNodeNear(A.ix, A.iz + dz, A.y, B.y))) return;
    if (!this._linkClear(A, B)) return;
    if (dy < -0.6 && !this._dropClear(A, B)) return;
    const horiz = Math.hypot(dx, dz) * this.cell; let cost = Math.hypot(horiz, dy);
    if (dy > 0.6) cost *= 1 + dy * 1.1; else if (dy < -0.6) cost += -dy * 0.35;
    A.links.push({ to: idB, cost, dy });
  }
  // onlyChunk >= 0 restricts new links to targets inside that chunk: that is how an already-built
  // neighbour is stitched to a chunk built later. It cannot duplicate, because a chunk's links into
  // ci are always stripped when ci is evicted.
  _linkNode(A, onlyChunk = -1, dedup = false) {
    for (const [dx, dz] of DIRS) {
      const nix = A.ix + dx, niz = A.iz + dz;
      if (nix < 0 || niz < 0 || nix >= this.nx || niz >= this.nz) continue;
      if (onlyChunk >= 0 && this._chunkAt(nix, niz) !== onlyChunk) continue;
      const cand = this.cells[niz * this.nx + nix]; if (!cand) continue;
      for (const id of cand) this._linkPair(A, this.nodes[id], id, dx, dz, dedup);
    }
  }

  // ---------------- sliced chunk build ----------------
  // Phases: 0 create nodes, 1 link outward, 2 stitch the ring of built neighbours back in.
  _beginJob(ci) {
    const b = this._chunkBox(ci);
    this.built[ci] = BUILT; this.builtCount++; this.used[ci] = this.tick;
    const ring = [];
    for (let iz = b.z0 - 1; iz <= b.z1; iz++) for (let ix = b.x0 - 1; ix <= b.x1; ix++) {
      if (ix < 0 || iz < 0 || ix >= this.nx || iz >= this.nz) continue;
      if (ix >= b.x0 && ix < b.x1 && iz >= b.z0 && iz < b.z1) continue;
      ring.push(iz * this.nx + ix);
    }
    const seal = [ci];
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const jx = b.jx + dx, jz = b.jz + dz;
      if (jx < 0 || jz < 0 || jx >= this.ncx || jz >= this.ncz || (dx === 0 && dz === 0)) continue;
      seal.push(jz * this.ncx + jx);
    }
    return { ci, b, ring, seal, phase: 0, i: 0, w: b.x1 - b.x0, n: (b.x1 - b.x0) * (b.z1 - b.z0) };
  }
  // Returns true while there is still work left in this job.
  _advance(job, quota) {
    const { b } = job;
    while (quota > 0) {
      if (job.phase === 0) {
        if (job.i >= job.n) { job.phase = 1; job.i = 0; continue; }
        const ix = b.x0 + (job.i % job.w), iz = b.z0 + Math.floor(job.i / job.w);
        this._cellNodes(ix, iz); job.i++; quota--;
      } else if (job.phase === 1) {
        if (job.i >= job.n) { job.phase = 2; job.i = 0; continue; }
        const ix = b.x0 + (job.i % job.w), iz = b.z0 + Math.floor(job.i / job.w);
        const cand = this.cells[iz * this.nx + ix];
        if (cand) for (const id of cand) this._linkNode(this.nodes[id]);
        job.i++; quota--;
      } else {
        if (job.i >= job.ring.length) { this._ensureCap(); return false; }
        const cand = this.cells[job.ring[job.i]];
        if (cand) for (const id of cand) this._linkNode(this.nodes[id], job.ci, true);
        job.i++; quota--;
      }
    }
    this._ensureCap();
    return true;
  }
  // Synchronous whole-chunk build, for the eager path and for tests.
  buildChunk(ci) {
    if (this.built[ci] === BUILT) return;
    const job = this._beginJob(ci);
    while (this._advance(job, 1e9));
    for (const s of job.seal) this._trySeal(s);
  }

  // A diagonal link needs a node in both orthogonal cells as a witness; when one of those sat in a
  // chunk that did not exist yet, the link was refused. Once a chunk's whole 3x3 neighbourhood is
  // standing, re-run its border cells so the lazy graph matches the eager one exactly.
  //
  // This is sliced like the build is. Re-linking a dense chunk's whole border in one go costs well
  // over 100 ms - every candidate pair runs two world AABB queries - which is a visible stall.
  _beginSeal(ci) {
    if (this.built[ci] !== BUILT || this.sealed[ci]) return null;
    const b = this._chunkBox(ci);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const jx = b.jx + dx, jz = b.jz + dz;
      if (jx < 0 || jz < 0 || jx >= this.ncx || jz >= this.ncz) continue;
      if (this.built[jz * this.ncx + jx] !== BUILT) return null;
    }
    this.sealed[ci] = 1;
    const cells = [];
    for (let iz = b.z0; iz < b.z1; iz++) for (let ix = b.x0; ix < b.x1; ix++) {
      if (ix > b.x0 && ix < b.x1 - 1 && iz > b.z0 && iz < b.z1 - 1) continue;   // interior is settled
      cells.push(iz * this.nx + ix);
    }
    return { ci, cells, i: 0 };
  }
  _advanceSeal(job, quota) {
    while (quota > 0 && job.i < job.cells.length) {
      const cand = this.cells[job.cells[job.i++]];
      if (cand) for (const id of cand) this._linkNode(this.nodes[id], -1, true);
      quota--;
    }
    return job.i < job.cells.length;
  }
  _trySeal(ci) {
    const job = this._beginSeal(ci);
    if (job) while (this._advanceSeal(job, 1e9));
  }

  // ---------------- eviction ----------------
  // Drop the chunk nobody has asked about for longest. Node slots go on the free list rather than
  // being spliced out, so every id already stored in a link stays valid.
  _evictOldest() {
    const busy = this._job ? this._job.ci : -1;    // never pull the ground out of a running build
    const sealing = this._sealJob ? this._sealJob.ci : -1;
    // Hold anything asked for in the last few frames. Callers re-request every frame, so a chunk
    // evicted while still wanted would simply be rebuilt next frame - pure churn. If maxChunks is
    // set below what the requesters cover, this makes the grid overshoot the cap instead of
    // thrashing, which is the better failure.
    const keepAfter = this.tick - 3;
    let victim = -1, oldest = Infinity;
    for (let ci = 0; ci < this.built.length; ci++) {
      if (this.built[ci] !== BUILT || this.used[ci] > keepAfter || ci === busy || ci === sealing) continue;
      if (this.used[ci] < oldest) { oldest = this.used[ci]; victim = ci; }
    }
    if (victim < 0) return false;
    const b = this._chunkBox(victim);
    // strip incoming links first, from the one-cell ring around the chunk
    for (let iz = b.z0 - 1; iz <= b.z1; iz++) for (let ix = b.x0 - 1; ix <= b.x1; ix++) {
      if (ix < 0 || iz < 0 || ix >= this.nx || iz >= this.nz) continue;
      if (ix >= b.x0 && ix < b.x1 && iz >= b.z0 && iz < b.z1) continue;
      const cand = this.cells[iz * this.nx + ix]; if (!cand) continue;
      for (const id of cand) {
        const A = this.nodes[id];
        A.links = A.links.filter((l) => { const B = this.nodes[l.to]; return B && this._chunkAt(B.ix, B.iz) !== victim; });
      }
    }
    for (let iz = b.z0; iz < b.z1; iz++) for (let ix = b.x0; ix < b.x1; ix++) {
      const k = iz * this.nx + ix, cand = this.cells[k]; if (!cand) continue;
      for (const id of cand) { this.nodes[id] = null; this._free.push(id); this.nodeCount--; }
      this.cells[k] = null;
    }
    this.built[victim] = EMPTY; this.sealed[victim] = 0; this.builtCount--;
    // the neighbours have to be sealable again if this chunk ever comes back
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const jx = b.jx + dx, jz = b.jz + dz;
      if (jx < 0 || jz < 0 || jx >= this.ncx || jz >= this.ncz) continue;
      this.sealed[jz * this.ncx + jx] = 0;
    }
    return true;
  }

  // Eager whole-map build: all nodes, then all links, exactly as the small maps have always had it.
  // Chunk-at-a-time drops a few diagonals at the seams until sealing catches up, so it is separate.
  build() {
    if (this.lazy) { this._ensureCap(); return this; }
    const t0 = performance.now();
    for (let iz = 0; iz < this.nz; iz++) for (let ix = 0; ix < this.nx; ix++) this._cellNodes(ix, iz);
    for (const A of this.nodes) this._linkNode(A);
    this.built.fill(BUILT); this.sealed.fill(1); this.builtCount = this.built.length;
    this._ensureCap();
    this.buildMs = performance.now() - t0;
    return this;
  }

  // A* scratch buffers, grown in powers of two as chunks add nodes
  _ensureCap() {
    const n = this.nodes.length;
    if (this._gen && this._gen.length >= n) return;
    let cap = this._gen ? this._gen.length : 1024;
    while (cap < n) cap *= 2;
    const gen = new Int32Array(cap), g = new Float32Array(cap), from = new Int32Array(cap);
    if (this._gen) { gen.set(this._gen); g.set(this._g); from.set(this._from); }
    this._gen = gen; this._g = g; this._from = from;
  }

  _hasNodeNear(ix, iz, y1, y2) {
    if (ix < 0 || iz < 0 || ix >= this.nx || iz >= this.nz) return false;
    const cand = this.cells[iz * this.nx + ix]; if (!cand) return false;
    for (const id of cand) { const y = this.nodes[id].y; if (Math.abs(y - y1) < 0.75 || Math.abs(y - y2) < 0.75) return true; }
    return false;
  }
  _linkClear(A, B) {
    // Start above knee height so the next stair tread does not read as a wall; railings are
    // a metre tall and still block, which is what keeps enemies off balconies they cannot reach.
    const yBase = Math.max(A.y, B.y);
    _min.set(Math.min(A.x, B.x) - 0.25, yBase + 0.5, Math.min(A.z, B.z) - 0.25);
    _max.set(Math.max(A.x, B.x) + 0.25, yBase + 1.7, Math.max(A.z, B.z) + 0.25);
    return !this.world.overlapsAABB(_min, _max);
  }
  _dropClear(A, B) {
    _min.set(B.x - 0.2, B.y + 0.05, B.z - 0.2); _max.set(B.x + 0.2, A.y + 0.05, B.z + 0.2);
    return !this.world.overlapsAABB(_min, _max);
  }
  nearestNode(pos, r = 3, maxDy = 4) {
    const c = this.cell; const cx = Math.floor((pos.x - this.minX) / c), cz = Math.floor((pos.z - this.minZ) / c);
    let best = -1, bestS = Infinity, bestAny = -1, bestAnyS = Infinity;
    for (let iz = cz - r; iz <= cz + r; iz++) for (let ix = cx - r; ix <= cx + r; ix++) {
      if (ix < 0 || iz < 0 || ix >= this.nx || iz >= this.nz) continue;
      const cand = this.cells[iz * this.nx + ix]; if (!cand) continue;
      for (const id of cand) {
        const n = this.nodes[id]; const dy = n.y - pos.y; const h = Math.hypot(n.x - pos.x, n.z - pos.z);
        const sAny = h + Math.abs(dy) * 2.0; if (sAny < bestAnyS) { bestAnyS = sAny; bestAny = id; }
        if (dy < -maxDy || dy > 2.2) continue;
        const s = h + Math.abs(dy) * 1.5; if (s < bestS) { bestS = s; best = id; }
      }
    }
    return best >= 0 ? best : bestAny;
  }
  // A* between two world positions; returns array of Vector3 or null
  findPath(from, to, maxExpand = 40000) {
    const start = this.nearestNode(from, 3, 3), goal = this.nearestNode(to, 4, 8);
    if (start < 0 || goal < 0) return null;
    const nodes = this.nodes, gen = this._gen, g = this._g, fromArr = this._from; const sid = ++this._searchId;
    const G = nodes[goal]; const h = (n) => Math.hypot(n.x - G.x, n.y - G.y, n.z - G.z) * 1.15;
    const heap = new Heap(); gen[start] = sid; g[start] = 0; fromArr[start] = -1; heap.push(h(nodes[start]), start);
    let bestN = start, bestH = h(nodes[start]); let expanded = 0; let found = false;
    const closed = new Set();
    while (heap.size) {
      const [, cur] = heap.pop(); if (closed.has(cur)) continue; closed.add(cur);
      if (cur === goal) { found = true; bestN = cur; break; }
      if (++expanded > maxExpand) break;
      const N = nodes[cur]; const hc = h(N); if (hc < bestH) { bestH = hc; bestN = cur; }
      for (const l of N.links) {
        const ng = g[cur] + l.cost;
        if (gen[l.to] !== sid || ng < g[l.to]) { gen[l.to] = sid; g[l.to] = ng; fromArr[l.to] = cur; heap.push(ng + h(nodes[l.to]), l.to); }
      }
    }
    const path = []; let n = bestN;
    while (n >= 0) { const nd = nodes[n]; path.push(new THREE.Vector3(nd.x, nd.y, nd.z)); n = fromArr[n]; }
    path.reverse(); path.complete = found;
    return path;
  }
  randomNode() {
    for (let i = 0; i < 24; i++) { const n = this.nodes[Math.floor(Math.random() * this.nodes.length)]; if (n) return n; }
    return this.nodes.find((n) => n) || null;
  }
}

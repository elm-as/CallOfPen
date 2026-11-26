// First-person view models + firing logic: rifle, shotgun, revolver (hitscan) and katana.
import * as THREE from 'three';
import { makeInkMaterial, INK } from './render.js';
import { SEE_THROUGH } from './physics.js';
import { rand, clamp, damp, lerp, Spring3, TAU } from './util.js';
import { audio } from './audio.js';
import { getReloadDurationMultiplier } from './cod-perks.js';
import { getGunsmithStat, isWeaponSilenced, getEquippedAttachment } from './cod-gunsmith.js';
import { playSilencedShotSound } from './cod-audio.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
function bx(w, h, d, x, y, z, mat, parent) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); parent.add(m); return m; }
function cyl(r, h, x, y, z, mat, parent, axis = 'z', seg = 8) { const g = new THREE.CylinderGeometry(r, r, h, seg); if (axis === 'z') g.rotateX(Math.PI / 2); else if (axis === 'x') g.rotateZ(Math.PI / 2); const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); parent.add(m); return m; }
function sph(r, x, y, z, mat, parent, seg = 8) { const m = new THREE.Mesh(new THREE.SphereGeometry(r, seg, seg), mat); m.position.set(x, y, z); parent.add(m); return m; }
function star(n = 7, r1 = 0.16, r2 = 0.06) { const s = new THREE.Shape(); for (let i = 0; i < n * 2; i++) { const a = (i / (n * 2)) * TAU, r = i % 2 === 0 ? r1 : r2; if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, Math.sin(a) * r); } s.closePath(); return new THREE.ShapeGeometry(s); }
function frame(w, h, t, d, x, y, z, mat, parent) { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); bx(w, t, d, 0, h / 2, 0, mat, g); bx(w, t, d, 0, -h / 2, 0, mat, g); bx(t, h, d, -w / 2, 0, 0, mat, g); bx(t, h, d, w / 2, 0, 0, mat, g); return g; }
// doodle fist + forearm heading back toward the shoulder
function hand(mat, x, y, z, parent, dir = [0.4, -0.5, 1], len = 0.42) {
  sph(0.062, x, y, z, mat, parent); const d = new THREE.Vector3(...dir).normalize();
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, len, 7), mat); arm.position.set(x + d.x * len / 2, y + d.y * len / 2, z + d.z * len / 2);
  arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d); parent.add(arm); return arm;
}
// ---- surface detail: what passes for texture on a page drawn in ballpoint ----
// There are no image textures in this renderer and there is nowhere to put one: the G-buffer
// carries a shade, an ink id and a normal, and the pen pass turns the shade into hatching. A
// material is therefore a choice among three things — how densely a surface hatches, whether it
// is filled solid, and the detail geometry that catches the line. Knurling is a surface hatched
// almost to black; a highlight is a strip told never to hatch; a groove is a line cut into a face.
const SURF = {
  knurl: { ink: INK.BLACK, shadeBias: -0.62 },              // damier de crosse : hachuré presque plein
  steel: { ink: INK.BLACK, shadeBias: -0.2 },               // plus sombre que le noir ordinaire
  gleam: { ink: INK.BLUE, shadeScale: 0, shadeBias: 1 },    // un filet qui ne hachure jamais
  brass: { ink: INK.ORANGE, fill: true },                   // le laiton d'une douille engagée
};
const surf = (k) => makeInkMaterial(SURF[k]);

// un damier de petits reliefs : le quadrillage d'une poignée
function checker(parent, mat, w, d, cols, rows, x, y, z, rot = 0) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.x = rot; parent.add(g);
  const cw = w / cols, cd = d / rows;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    if ((i + j) % 2) continue;
    bx(cw * 0.7, 0.009, cd * 0.7, (i + 0.5 - cols / 2) * cw, 0, (j + 0.5 - rows / 2) * cd, mat, g);
  }
  return g;
}
// des nervures régulières le long de z : évents, rainures de pompe, dents de crémaillère
function ribs(parent, mat, n, span, w, h, x, y, z, t = 0.014) {
  for (let i = 0; i < n; i++) bx(w, h, t, x, y, z + (i / Math.max(1, n - 1) - 0.5) * span, mat, parent);
}
// une tête de vis affleurante
function screw(parent, mat, x, y, z, r = 0.013) {
  const m = cyl(r, 0.01, x, y, z, mat, parent, 'x', 6); bx(r * 1.6, 0.004, 0.004, x, y, z, mat, parent); return m;
}
// un trait gravé courant le long de la pièce
function groove(parent, mat, len, x, y, z, w = 0.005) { return bx(w, w, len, x, y, z, mat, parent); }
// un anneau de ligature autour d'une pièce
function band(parent, mat, r, x, y, z, axis = 'z') { return cyl(r, 0.018, x, y, z, mat, parent, axis, 8); }

function makeFlash(parent, x, y, z, scale) {
  const fm = makeInkMaterial({ ink: INK.ORANGE, fill: true, side: THREE.DoubleSide }); const g = new THREE.Group();
  g.add(new THREE.Mesh(star(7, 0.16, 0.06), fm)); const s2 = new THREE.Mesh(star(5, 0.11, 0.04), fm); s2.rotation.y = Math.PI / 2; g.add(s2);
  const s3 = new THREE.Mesh(star(5, 0.1, 0.04), fm); s3.rotation.x = Math.PI / 2; g.add(s3);
  g.position.set(x, y, z); g.scale.setScalar(scale); g.visible = false; parent.add(g); return g;
}

class ViewModel {
  constructor(ctx) {
    this.ctx = ctx; this.root = new THREE.Group(); this.scale = 0.46; this.root.scale.setScalar(this.scale); this.root.visible = false;
    this.basePos = new THREE.Vector3(0.2, -0.17, -0.36); this.baseRot = new THREE.Vector3(0, 0, 0);
    this.aimPos = new THREE.Vector3(0, -0.13, -0.3); this.adsFov = 60; this.isGun = false;
    this.recoil = new Spring3(260, 18); this.recoilRot = new Spring3(220, 16);
    this.swayPos = new THREE.Vector3(); this.swayRot = new THREE.Vector3();
    this.aimAmt = 0; this.sprintAmt = 0; this.equipT = 0;
  }
  setSight(x, y, z, dist) { this.aimPos.set(-x * this.scale, -y * this.scale, -z * this.scale - dist); }
  equip() { this.equipT = 0; this.root.visible = true; }
  unequip() { this.root.visible = false; }
  animate(dt, st) {
    const lx = clamp(st.lookDelta.x, -0.12, 0.12), ly = clamp(st.lookDelta.y, -0.12, 0.12);
    this.aimAmt = damp(this.aimAmt, st.aim ? 1 : 0, 14, dt); const ia = 1 - this.aimAmt;
    this.swayPos.x = damp(this.swayPos.x, lx * 0.5 * (0.3 + 0.7 * ia), 10, dt); this.swayPos.y = damp(this.swayPos.y, ly * 0.35 * (0.3 + 0.7 * ia), 10, dt);
    this.swayRot.y = damp(this.swayRot.y, lx * 1.4 * ia, 10, dt); this.swayRot.x = damp(this.swayRot.x, ly * 0.9 * ia, 10, dt);
    this.swayRot.z = damp(this.swayRot.z, (-lx * 1.8 - st.strafe * 0.06) * ia, 8, dt);
    const bobX = Math.sin(st.bobPhase) * 0.013 * st.bobAmt * (0.15 + 0.85 * ia), bobY = Math.abs(Math.cos(st.bobPhase)) * 0.013 * st.bobAmt * (0.15 + 0.85 * ia);
    this.sprintAmt = damp(this.sprintAmt, st.sprinting && !st.aim ? 1 : 0, 8, dt);
    this.tacSprintAmt = damp(this.tacSprintAmt || 0, st.tacSprint && !st.aim ? 1 : 0, 10, dt);
    this.recoil.update(dt); this.recoilRot.update(dt);
    this.equipT = Math.min(1, this.equipT + dt * 3.2); const eq = 1 - easeOut(this.equipT);
    const p = this.root.position, r = this.root.rotation; const rk = this.recoil.value, rr = this.recoilRot.value; const ads = this.aimAmt;
    const tac = this.tacSprintAmt || 0;
    p.copy(this.basePos).lerp(this.aimPos, ads);
    p.x += this.swayPos.x + bobX + rk.x * (0.3 + 0.7 * ia) + this.sprintAmt * 0.06 - tac * 0.04;
    p.y += this.swayPos.y + bobY + rk.y * (0.3 + 0.7 * ia) - eq * 0.32 - st.landDip * 0.35 * ia - this.sprintAmt * 0.09 + tac * 0.07;
    p.z += rk.z + this.sprintAmt * 0.05 - tac * 0.1;
    r.set(this.baseRot.x * ia + this.swayRot.x + rr.x - eq * 0.9 + this.sprintAmt * 0.4 + st.landDip * 0.5 * ia - tac * 0.75,
      this.baseRot.y * ia + this.swayRot.y + rr.y * (0.4 + 0.6 * ia) - this.sprintAmt * 0.55 + tac * 0.35,
      this.baseRot.z * ia + this.swayRot.z + rr.z * (0.3 + 0.7 * ia) + this.sprintAmt * 0.18 + st.slideTilt * 0.4 * ia - tac * 0.5);
    // once you are properly behind a scope, the gun itself would just block the sight picture
    if (this.scope) this.root.visible = this.aimAmt < 0.8;
    if (this.kind === 'crossbow' && this.boltMesh) this.boltMesh.visible = this.mag > 0;
    this.update(dt, st);
  }
}

const GUNS = {
  rifle: { name: 'M4-PLUME', hint: 'automatique tactique · cartouche d’assaut standard', kind: 'rifle', magSize: 35, reserve: 175, maxReserve: 350, interval: 1 / 11, damage: 24, headMul: 2.6, pellets: 1, spread: 0.016, adsSpread: 0.0034, spreadKick: 0.009, spreadMax: 0.075, adsFov: 58, sight: [0, 0.12, -0.05, 0.3], camKick: [0.009, 0.0034], modelKick: [0.25, 0.3, 2.4, -3.2, 0.9, 1.2], fovKick: 1.2, reloadDur: 1.45, reloadType: 'mag', auto: true, falloff: null, tracer: 0.02, flashScale: 1, sound: 'shot', shell: [0.02, INK.ORANGE], moveSpread: 0.0012, pvp: [19, 1.8, null] },
  shotgun: { name: 'GOMME-12', hint: 'pompe de combat · dévastateur à courte portée', kind: 'shotgun', magSize: 6, reserve: 36, maxReserve: 72, interval: 0.78, damage: 19, headMul: 1.8, pellets: 10, spread: 0.062, adsSpread: 0.034, spreadKick: 0, spreadMax: 0.1, adsFov: 68, sight: [0, 0.095, -1.0, 0.52], camKick: [0.05, 0.012], modelKick: [0.4, 0.6, 5, -9, 2, 3], fovKick: 4, reloadDur: 0.45, reloadType: 'shells', auto: false, falloff: [11, 32, 0.22], tracer: 0.014, flashScale: 1.9, sound: 'shotgunFire', shell: [0.035, INK.RED], moveSpread: 0.0006, cycleDur: 0.45, pvp: [16, 1.6, [9, 26, 0.15]] },
  sniper: { name: 'INTERVENTION .05', hint: 'verrou lourd & lunette · un tir, un effacement', kind: 'sniper', scope: true, magSize: 5, reserve: 25, maxReserve: 50, interval: 0.2, damage: 150, headMul: 3, pellets: 1, spread: 0.075, adsSpread: 0.0004, spreadKick: 0.05, spreadMax: 0.14, adsFov: 20, sight: [0, 0.135, 0, 0.42], camKick: [0.055, 0.008], modelKick: [0.25, 0.8, 4.5, -11, 1.2, 2], fovKick: 4.5, reloadDur: 2.1, reloadType: 'mag', auto: false, falloff: null, tracer: 0.03, flashScale: 1.7, sound: 'sniperFire', shell: [0.03, INK.ORANGE], moveSpread: 0.004, cycleDur: 0.85, pvp: [150, 1.5, null] },
  crossbow: { name: 'COMPAS TACTIQUE', hint: 'perforant silencieux · flèches à pointe sèche', kind: 'crossbow', magSize: 1, reserve: 24, maxReserve: 48, interval: 0.35, damage: 110, headMul: 2.5, pellets: 1, spread: 0.05, adsSpread: 0.0006, spreadKick: 0, spreadMax: 0.06, adsFov: 55, sight: [0, 0.175, -0.08, 0.44], camKick: [0.02, 0.004], modelKick: [0.15, 0.35, 1.8, -5, 0.8, 1.2], fovKick: 1.5, reloadDur: 1.15, reloadType: 'crank', auto: false, falloff: null, tracer: 0, flashScale: 0, sound: 'crossbow', shell: null, moveSpread: 0.005, boltSpeed: 115, boltGravity: 9, pvp: [100, 1.4, null] },
  revolver: { name: 'MAGNUM 4 COULEURS', hint: 'canon lourd · impact critique d’encre pure', kind: 'revolver', magSize: 6, reserve: 36, maxReserve: 72, interval: 0.3, damage: 62, headMul: 3, pellets: 1, spread: 0.006, adsSpread: 0.002, spreadKick: 0.02, spreadMax: 0.06, adsFov: 52, sight: [0, 0.08, -0.34, 0.42], camKick: [0.038, 0.007], modelKick: [0.3, 0.9, 3.2, -10, 1.5, 2.5], fovKick: 2.5, reloadDur: 1.9, reloadType: 'cylinder', auto: false, falloff: null, tracer: 0.026, flashScale: 1.35, sound: 'revolver', shell: null, moveSpread: 0.0015, pvp: [52, 2.9, [9, 34, 0.42]] },
};

export class Gun extends ViewModel {
  constructor(ctx, type) {
    super(ctx); Object.assign(this, GUNS[type]); this.isGun = true;
    const magAdd = getGunsmithStat(type, 'magBonus') || 0;
    this.magSize = (this.magSize || 30) + magAdd;
    this.mag = this.magSize;
    const customFov = getGunsmithStat(type, 'adsFov');
    if (customFov) this.adsFov = customFov;
    this.fireT = 0; this.reloading = false; this.reloadT = 0; this.spreadCur = this.spread; this.flashT = 0; this.pumpT = 0; this.racked = false; this.needPump = false;
    this.mat = makeInkMaterial({ ink: INK.BLUE }); this.dark = makeInkMaterial({ ink: INK.BLACK }); this.red = makeInkMaterial({ ink: INK.RED, fill: true });
    this.knurl = surf('knurl'); this.steel = surf('steel'); this.gleam = surf('gleam'); this.brass = surf('brass');
    this.build(); this.setSight(...this.sight);
  }
  get spreadPx() { return 5 + this.spreadCur * 900; }
  equip() {
    super.equip();
    const opt = getEquippedAttachment(this.kind, 'optic');
    this.opticId = opt ? opt.id : 'iron';
    if (this.ctx && this.ctx.hud) {
      this.ctx.hud.setCrosshairMode(this.opticId === 'reflex' ? 'reflex' : '');
    }
  }
  addAmmo(n) { this.reserve = Math.min(this.reserve + n, this.maxReserve); }
  startReload() {
    if (this.reloading || this.mag >= this.magSize || this.reserve <= 0) return;
    this.reloading = true; this.reloadT = 0; this.racked = false;
    if (this.ctx.player && this.ctx.player.did) this.ctx.player.did.reload++;
    if (this.reloadType === 'shells') audio.shell(); else if (this.reloadType === 'cylinder') audio.cylinder(); else if (this.reloadType === 'crank') audio.crank(); else audio.reload();
  }
  update(dt, st) {
    this.fireT -= dt; if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.flash.visible = false; }
    // moving and flying bloom the shot; aiming down the sights steadies most of that, the scope nearly all of it
    const base = st.aim ? this.adsSpread : this.spread; let moveAdd = Math.min(st.speed, 24) * this.moveSpread + (st.grounded ? 0 : 0.01) + (st.sliding ? 0.008 : 0);
    if (st.aim) moveAdd *= this.scope ? 0.03 : 0.3;
    this.spreadCur = damp(this.spreadCur, base + moveAdd, 7, dt);
    const p = this.root.position, r = this.root.rotation;
    if (this.pumpT > 0) {
      this.pumpT -= dt; const t = 1 - this.pumpT / this.cycleDur; const s = Math.sin(Math.min(1, t * 1.15) * Math.PI);
      if (this.foreEnd) this.foreEnd.position.z = this.foreEndZ + s * 0.16;
      if (this.boltH) { this.boltH.position.z = this.boltZ + s * 0.2; this.boltH.rotation.z = -s * 1.1; }
      r.x += s * 0.12; r.z += s * 0.15; p.y -= s * 0.02;
      if (t > 0.45 && !this.pumped) { this.pumped = true; audio.pump(); this._ejectShell(); this.recoilRot.kick(-1.5, 0, 1); }
      if (this.pumpT <= 0) { this.pumped = false; this.needPump = false; if (this.foreEnd) this.foreEnd.position.z = this.foreEndZ; if (this.boltH) { this.boltH.position.z = this.boltZ; this.boltH.rotation.z = 0; } }
    }
    if (this.reloading) {
      this.reloadT += dt * (1 / getReloadDurationMultiplier());
      if (this.reloadType === 'mag') {
        const dur = this.reloadDur; const t = this.reloadT;
        if (t < dur * 0.35) { const f = t / (dur * 0.35); p.y -= f * 0.12; r.x -= f * 0.25; r.z += f * 0.15; }
        else if (t < dur * 0.7) { const f = (t - dur * 0.35) / (dur * 0.35); p.y -= (1 - f * 0.5) * 0.12; r.x -= (1 - f * 0.3) * 0.25; }
        else { const f = (t - dur * 0.7) / (dur * 0.3); p.y -= (1 - f) * 0.06; r.x -= (1 - f) * 0.17; r.z += (1 - f) * 0.15; }
        if (t >= dur) {
          const need = this.magSize - this.mag, take = Math.min(need, this.reserve);
          this.mag += take; this.reserve -= take; this.reloading = false;
        }
      } else if (this.reloadType === 'cylinder') {
        const dur = this.reloadDur; const t = this.reloadT;
        if (t < dur * 0.3) { const f = t / (dur * 0.3); r.z -= f * 0.6; p.x += f * 0.04; }
        else if (t < dur * 0.75) { r.z -= 0.6; p.x += 0.04; }
        else { const f = (t - dur * 0.75) / (dur * 0.25); r.z -= (1 - f) * 0.6; p.x += (1 - f) * 0.04; }
        if (t >= dur) {
          const need = this.magSize - this.mag, take = Math.min(need, this.reserve);
          this.mag += take; this.reserve -= take; this.reloading = false;
        }
      } else if (this.reloadType === 'crank') {
        const dur = this.reloadDur; const t = this.reloadT;
        this.setString(clamp(t / (dur * 0.85), 0, 1));
        if (this.crankG) this.crankG.rotation.x = (t / dur) * TAU * 3;
        if (t >= dur) {
          const need = this.magSize - this.mag, take = Math.min(need, this.reserve);
          this.mag += take; this.reserve -= take; this.reloading = false;
          if (this.boltMesh) this.boltMesh.visible = this.mag > 0;
        }
      } else if (this.reloadType === 'shells') {
        const dur = this.reloadDur;
        if (this.reloadT >= dur) {
          this.reloadT = 0; this.mag++; this.reserve--;
          audio.shell();
          if (this.mag >= this.magSize || this.reserve <= 0 || (st.fire && this.mag > 0)) {
            this.reloading = false;
            this.pumpT = this.cycleDur; this.pumped = false; this.needPump = false;
          }
        }
      }
    }
    if (st.reloadPressed && this.mag < this.magSize && this.reserve > 0 && !this.reloading && this.pumpT <= 0) { this.startReload(); return; }
    const wantFire = this.auto ? st.fire : st.firePressed;
    if (wantFire && this.fireT <= 0 && this.pumpT <= 0 && !st.blockFire) {
      if (this.mag <= 0) { if (st.firePressed) { audio.empty(); this.startReload(); } }
      else { if (this.reloading) { this.reloading = false; if (this.handL) this.handL.position.copy(this.handLPos); } this.fire(st); }
    }
  }
  fire(st) {
    const ctx = this.ctx, P = ctx.player; this.fireT = this.interval; this.mag--;
    const spreadNow = this.spreadCur; this.spreadCur = Math.min(this.spreadCur + this.spreadKick, this.spreadMax);
    let hits = 0;
    for (let i = 0; i < this.pellets; i++) if (this.fireRay(P.eye, P.aimDir(spreadNow))) hits++;
    // fx
    const silenced = isWeaponSilenced(this.kind);
    if (!silenced) {
      this.flash.visible = true; this.flashT = 0.045; this.flash.rotation.z = rand(0, TAU); this.flash.scale.setScalar(this.flashScale * rand(0.8, 1.4));
      ctx.effects.strokeBurst(_v, INK.ORANGE, 4 + this.pellets, 6 * this.flashScale, { life: 0.08, size: 0.03, gravity: 0, drag: 8 });
    }
    this.muzzle.getWorldPosition(_v); _v2.copy(P.forward);
    ctx.effects.smoke(_v, _v2, this.kind === 'shotgun' ? 5 : 2);
    if (this.shell && this.reloadType !== 'shells') this._ejectShell();
    if (this.cycleDur) { this.pumpT = this.cycleDur + 0.12; this.pumped = false; if (this.reloadType === 'shells') this.needPump = true; }
    const rMul = getGunsmithStat(this.kind, 'recoilMul') ?? 1.0;
    const k = this.modelKick; this.recoil.kick(rand(-k[0], k[0]) * rMul, rand(k[1] * 0.4, k[1]) * rMul, k[2] * rMul); this.recoilRot.kick(k[3] * rMul, rand(-k[4], k[4]) * rMul, rand(-k[5], k[5]) * rMul);
    P.recoil((this.camKick[0] * (st.aim ? 0.7 : 1) + rand(0, this.camKick[0] * 0.3)) * rMul, rand(-this.camKick[1], this.camKick[1]) * rMul); P.kickFov(this.fovKick);
    if (silenced) playSilencedShotSound(); else audio[this.sound]();
    ctx.input.rumble(0.15 + this.fovKick * 0.08, 0.5, 40 + this.fovKick * 15); ctx.effects.shakeAmt += 0.02 + this.fovKick * 0.02;
    if (hits > 0 && this.kind === 'shotgun') ctx.game.hitstop(0.03, 0.3);
    if (this.mag === 0 && this.reloadType === 'mag') setTimeout(() => { if (this.mag === 0 && !this.reloading) this.startReload(); }, 250);
  }
  fireRay(origin, dir) {
    const ctx = this.ctx; const hitE = ctx.enemies.raycast(origin, dir, 300); let hitW = ctx.world.raycast(origin, dir, 300, SEE_THROUGH); let end, hit = false;
    const dMul = getGunsmithStat(this.kind, 'damageMul') ?? 1.0;
    const critBonus = getGunsmithStat(this.kind, 'critMulBonus') ?? 0;
    // a crate in mid-air has no collider, so it gets its own test; if it is nearer than the wall it stands in for it
    const hitM = ctx.raycastProps ? ctx.raycastProps(origin, dir, hitW ? hitW.dist : 300) : null;
    if (hitM && (!hitW || hitM.dist < hitW.dist)) hitW = { dist: hitM.dist, point: hitM.point, normal: hitM.normal, box: { data: { prop: hitM.prop } } };
    // other players in a versus match are targets too; the closest thing along the ray wins
    const hitP = ctx.raycastPlayers ? ctx.raycastPlayers(origin, dir, 300) : null;
    if (hitP && (!hitE || hitP.dist < hitE.dist) && (!hitW || hitP.dist < hitW.dist)) {
      end = hitP.point; const crit = hitP.part === 'head'; const pv = this.pvp || [this.damage, this.headMul, this.falloff]; let d = pv[0] * dMul * (crit ? (pv[1] + critBonus) : 1);
      if (pv[2]) d *= clamp(1 - (hitP.dist - pv[2][0]) / (pv[2][1] - pv[2][0]), pv[2][2], 1);
      ctx.hitPlayer(hitP.player, d, { point: hitP.point, dir, part: hitP.part, source: this.kind, crit, dist: hitP.dist }); hit = true;
    } else if (hitW && hitW.box && hitW.box.data.breakable && (!hitE || hitW.dist < hitE.dist) && ctx.breakHit) {
      end = hitW.point; ctx.breakHit(hitW.box.data.breakable, this.damage * dMul, hitW.point, dir); hit = true;
    } else if (hitW && hitW.box && hitW.box.data.prop && (!hitE || hitW.dist < hitE.dist) && ctx.propHit) {
      end = hitW.point; ctx.propHit(hitW.box.data.prop, this.damage * dMul, hitW.point, dir); ctx.effects.bulletImpact(hitW.point, hitW.normal, INK.BLUE); hit = true;
    } else if (hitE && (!hitW || hitE.dist < hitW.dist)) {
      end = hitE.point; const crit = hitE.part === 'head';
      ctx.enemies.damage(hitE.enemy, this.damage * dMul * (crit ? (this.headMul + critBonus) : 1), { point: hitE.point, dir, part: hitE.part, source: this.kind, crit }); hit = true;
    } else if (hitW) {
      end = hitW.point; ctx.effects.bulletImpact(hitW.point, hitW.normal, INK.BLUE); if (Math.random() < 0.25) audio.ricochet(hitW.point);
    }
    else end = origin.clone().addScaledVector(dir, 300);
    this.muzzle.getWorldPosition(_v); ctx.effects.tracer(_v, end, INK.BLUE, this.tracer, 0.05);
    if (ctx.onShot) ctx.onShot(end);
    return hit;
  }
  _ejectShell(spread = 1) {
    if (!this.shell) return; const P = this.ctx.player; this.ejectPt.getWorldPosition(_v);
    _v2.copy(P.right).multiplyScalar(rand(1.5, 2.5) * spread).addScaledVector(P.forward, rand(-0.5, 0.5)); _v2.y += rand(1.5, 2.8);
    this.ctx.effects.shell(_v, _v2, this.shell[1], this.shell[0]);
  }
}

export class Rifle extends Gun {
  constructor(ctx) { super(ctx, 'rifle'); }
  build() {
    const g = this.root, mat = this.mat, dark = this.dark;
    bx(0.09, 0.12, 0.5, 0, 0, 0, mat, g); bx(0.075, 0.085, 0.36, 0, 0, -0.42, mat, g);
    cyl(0.018, 0.42, 0, 0.02, -0.75, dark, g);
    // Attachments Gunsmith : Silencieux Tipp-Ex
    const isSilenced = isWeaponSilenced('rifle');
    if (isSilenced) {
      cyl(0.034, 0.22, 0, 0.02, -1.06, mat, g, 'z', 10);
      cyl(0.036, 0.04, 0, 0.02, -1.16, dark, g, 'z', 10);
    }
    // Chargeur Tambour vs Standard
    const hasDrum = getEquippedAttachment('rifle', 'mag')?.id === 'drum';
    if (hasDrum) {
      this.magMesh = cyl(0.075, 0.09, 0, -0.16, -0.06, dark, g, 'x', 12);
    } else {
      this.magMesh = bx(0.06, 0.2, 0.1, 0, -0.16, -0.06, mat, g); this.magMesh.rotation.x = 0.15;
    }
    this.magY = -0.16;
    bx(0.07, 0.11, 0.3, 0, -0.01, 0.4, mat, g); const grip = bx(0.05, 0.14, 0.06, 0, -0.13, 0.12, mat, g); grip.rotation.x = 0.3;
    // Optique : Point Bleu Reflex ou Lunette ACOG vs Mire standard
    const opt = getEquippedAttachment('rifle', 'optic')?.id;
    if (opt === 'reflex') {
      bx(0.055, 0.05, 0.07, 0, 0.115, -0.05, dark, g);
      bx(0.042, 0.038, 0.005, 0, 0.12, -0.05, this.gleam, g);
    } else if (opt === 'acog') {
      cyl(0.038, 0.22, 0, 0.13, -0.05, dark, g, 'z', 10);
      cyl(0.046, 0.04, 0, 0.13, -0.15, mat, g, 'z', 10);
    } else {
      frame(0.075, 0.07, 0.012, 0.03, 0, 0.12, -0.05, mat, g); bx(0.03, 0.018, 0.05, 0, 0.062, -0.05, dark, g);
      sph(0.0012, 0, 0.12, -0.05, this.red, g, 5);
    }
    // ---- surface ----
    const kn = this.knurl, st = this.steel, gl = this.gleam;
    ribs(g, st, 6, 0.26, 0.078, 0.012, 0, 0.048, -0.42);            // évents du garde-main
    ribs(g, st, 5, 0.2, 0.012, 0.07, 0.04, -0.01, -0.42, 0.012);    // et sur son flanc droit
    bx(0.006, 0.05, 0.13, 0.047, 0.025, 0.06, st, g);               // fenêtre d'éjection
    bx(0.03, 0.02, 0.05, 0.05, 0.03, 0.16, st, g);                  // levier d'armement
    groove(g, gl, 0.46, 0, 0.062, 0.02);                            // filet brillant sur le dessus
    screw(g, st, 0.046, -0.02, 0.2); screw(g, st, 0.046, -0.02, -0.16);
    if (!hasDrum) ribs(g, st, 4, 0.07, 0.062, 0.15, 0, -0.16, -0.06, 0.01);
    checker(g, kn, 0.045, 0.11, 4, 7, 0, -0.196, 0.128, 0.3);       // quadrillage de poignée
    checker(g, kn, 0.05, 0.1, 4, 6, 0, 0.048, 0.4);                 // et sur le busc
    hand(mat, 0.02, -0.15, 0.13, g, [0.5, -0.6, 1]); this.handL = hand(mat, -0.05, -0.08, -0.4, g, [-0.35, -0.9, 0.9]); this.handLPos = this.handL.position.clone();
    const mZ = isSilenced ? -1.18 : -0.98;
    this.muzzle = new THREE.Object3D(); this.muzzle.position.set(0, 0.02, mZ); g.add(this.muzzle);
    this.ejectPt = new THREE.Object3D(); this.ejectPt.position.set(0.06, 0.02, 0.02); g.add(this.ejectPt);
    this.flash = makeFlash(g, 0, 0.02, mZ, 1);
  }
}
export class Shotgun extends Gun {
  constructor(ctx) { super(ctx, 'shotgun'); this.basePos.set(0.2, -0.19, -0.34); }
  build() {
    const g = this.root, mat = this.mat, dark = this.dark;
    bx(0.09, 0.13, 0.42, 0, 0, 0.05, mat, g); cyl(0.021, 0.92, 0, 0.05, -0.62, dark, g); cyl(0.019, 0.72, 0, -0.02, -0.5, mat, g);
    this.foreEnd = bx(0.078, 0.085, 0.27, 0, 0.01, -0.46, mat, g); this.foreEndZ = -0.46;
    const stock = bx(0.07, 0.12, 0.34, 0, -0.04, 0.42, mat, g); stock.rotation.x = 0.08; const grip = bx(0.05, 0.13, 0.06, 0, -0.13, 0.16, mat, g); grip.rotation.x = 0.35;
    sph(0.013, 0, 0.095, -1.0, this.red, g, 6); bx(0.03, 0.025, 0.02, 0, 0.085, -0.02, dark, g);
    // ---- surface ----
    const kn = this.knurl, st = this.steel, gl = this.gleam;
    ribs(g, st, 9, 0.62, 0.05, 0.05, 0, 0.075, -0.62, 0.016);       // protège-main ajouré
    ribs(g, st, 7, 0.22, 0.082, 0.09, 0, 0.01, -0.46, 0.013);       // rainures de la pompe
    for (const k of [-1, 1]) groove(g, st, 0.3, k * 0.03, -0.03, 0.42);   // veinage de la crosse
    groove(g, gl, 0.34, 0, 0.075, 0.06);
    bx(0.006, 0.04, 0.1, 0.047, 0.0, 0.02, st, g);                  // fenêtre de chargement
    bx(0.02, 0.02, 0.05, 0.043, -0.005, 0.02, this.brass, g);       // une douille engagée
    screw(g, st, 0.046, -0.03, 0.18);
    checker(g, kn, 0.045, 0.1, 4, 6, 0, -0.196, 0.168, 0.35);
    hand(mat, 0.02, -0.16, 0.17, g, [0.5, -0.6, 1]); this.handL = hand(mat, -0.04, -0.06, -0.45, g, [-0.35, -0.9, 0.9]); this.handLPos = this.handL.position.clone();
    this.handL.userData.foreEnd = true;
    this.muzzle = new THREE.Object3D(); this.muzzle.position.set(0, 0.05, -1.09); g.add(this.muzzle);
    this.ejectPt = new THREE.Object3D(); this.ejectPt.position.set(0.06, 0.03, 0.05); g.add(this.ejectPt);
    this.flash = makeFlash(g, 0, 0.05, -1.09, 1);
  }
}
export class Revolver extends Gun {
  constructor(ctx) { super(ctx, 'revolver'); this.basePos.set(0.19, -0.2, -0.3); }
  build() {
    const g = this.root, mat = this.mat, dark = this.dark;
    bx(0.045, 0.09, 0.2, 0, 0, 0, mat, g); cyl(0.02, 0.3, 0, 0.035, -0.24, dark, g); bx(0.03, 0.03, 0.26, 0, 0.005, -0.22, mat, g);
    this.cylGroup = new THREE.Group(); this.cylGroup.position.set(0, 0.0, -0.02); g.add(this.cylGroup);
    const c = cyl(0.05, 0.11, 0, 0, 0, mat, this.cylGroup, 'z', 6); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; cyl(0.012, 0.115, Math.cos(a) * 0.032, Math.sin(a) * 0.032, 0, dark, this.cylGroup, 'z', 5); }
    const grip = bx(0.045, 0.14, 0.055, 0, -0.1, 0.07, dark, g); grip.rotation.x = 0.4; bx(0.02, 0.045, 0.035, 0, 0.05, 0.1, mat, g).rotation.x = -0.4;
    bx(0.01, 0.03, 0.02, 0, 0.075, -0.34, this.red, g); bx(0.012, 0.025, 0.015, -0.014, 0.06, 0.08, mat, g); bx(0.012, 0.025, 0.015, 0.014, 0.06, 0.08, mat, g);
    // ---- surface ----
    const kn = this.knurl, st = this.steel, gl = this.gleam;
    // cannelures entre les chambres : ce qui fait lire un barillet comme un barillet
    for (let i = 0; i < 6; i++) { const a = (i + 0.5) / 6 * TAU; bx(0.014, 0.014, 0.1, Math.cos(a) * 0.041, Math.sin(a) * 0.041, 0, st, this.cylGroup); }
    band(this.cylGroup, st, 0.052, 0, 0, -0.05);                    // collerette avant du barillet
    groove(g, gl, 0.24, 0, 0.05, -0.22);                            // bande brillante sur le pont
    cyl(0.012, 0.24, 0, -0.012, -0.24, st, g, 'z', 6);              // tige d'éjecteur
    screw(g, st, 0.024, 0.01, 0.05, 0.011); screw(g, st, 0.024, -0.03, 0.0, 0.011);
    checker(g, kn, 0.04, 0.1, 4, 6, 0, -0.168, 0.075, 0.4);         // plaquette quadrillée
    ribs(g, kn, 4, 0.03, 0.022, 0.04, 0, 0.055, 0.1, 0.008);        // chien moleté
    hand(mat, 0.0, -0.13, 0.08, g, [0.45, -0.55, 1]); this.handL = hand(mat, -0.05, -0.17, 0.02, g, [-0.4, -0.7, 1]); this.handLPos = this.handL.position.clone();
    this.muzzle = new THREE.Object3D(); this.muzzle.position.set(0, 0.035, -0.4); g.add(this.muzzle);
    this.ejectPt = new THREE.Object3D(); this.ejectPt.position.set(-0.05, 0.02, 0); g.add(this.ejectPt);
    this.flash = makeFlash(g, 0, 0.035, -0.4, 1);
  }
}

export class Sniper extends Gun {
  constructor(ctx) { super(ctx, 'sniper'); this.basePos.set(0.21, -0.19, -0.36); }
  build() {
    const g = this.root, mat = this.mat, dark = this.dark;
    bx(0.085, 0.115, 0.6, 0, 0, 0.05, mat, g);
    cyl(0.024, 1.25, 0, 0.02, -0.92, dark, g); cyl(0.032, 0.16, 0, 0.02, -1.5, dark, g);
    this.magMesh = bx(0.055, 0.16, 0.14, 0, -0.14, -0.06, mat, g); this.magY = -0.14;
    const stock = bx(0.075, 0.13, 0.44, 0, -0.02, 0.5, mat, g); stock.rotation.x = 0.04;
    bx(0.05, 0.14, 0.07, 0, -0.13, 0.2, mat, g).rotation.x = 0.3;
    bx(0.06, 0.05, 0.16, 0, 0.07, 0.42, mat, g);
    // scope: tube, rings, and a red cross the ADS view lines up with
    cyl(0.052, 0.56, 0, 0.135, -0.1, mat, g); cyl(0.066, 0.07, 0, 0.135, -0.36, mat, g); cyl(0.062, 0.07, 0, 0.135, 0.14, mat, g);
    for (const z of [-0.24, 0.02]) { const r = bx(0.03, 0.09, 0.035, 0, 0.085, z, dark, g); }
    const cross = new THREE.Group(); cross.position.set(0, 0.135, -0.38); g.add(cross);
    bx(0.09, 0.006, 0.004, 0, 0, 0, this.red, cross); bx(0.006, 0.09, 0.004, 0, 0, 0, this.red, cross);
    // bolt handle on the right, worked after every shot
    this.boltH = bx(0.026, 0.026, 0.16, 0.07, 0.05, 0.16, dark, g); this.boltZ = 0.16;
    sph(0.032, 0.07, 0.05, 0.24, dark, g, 6);
    // bipod
    const bl = bx(0.02, 0.26, 0.02, -0.07, -0.13, -0.78, dark, g); bl.rotation.z = 0.35;
    const br = bx(0.02, 0.26, 0.02, 0.07, -0.13, -0.78, dark, g); br.rotation.z = -0.35;
    // ---- surface ----
    const kn = this.knurl, st = this.steel, gl = this.gleam;
    ribs(g, st, 5, 0.12, 0.07, 0.07, 0, 0.02, -1.5, 0.014);         // fentes du frein de bouche
    cyl(0.03, 0.05, 0, 0.19, -0.1, st, g, 'y', 8);                  // tourelle de hausse
    cyl(0.028, 0.05, 0.058, 0.135, -0.1, st, g, 'x', 8);            // tourelle de dérive
    ribs(g, st, 6, 0.05, 0.062, 0.062, 0, 0.19, -0.1, 0.008);       // molettes crantées
    for (const z of [-0.36, 0.14]) for (const k of [-1, 1]) screw(g, st, k * 0.05, 0.185, z, 0.01);
    ribs(g, kn, 5, 0.09, 0.032, 0.032, 0.07, 0.05, 0.24, 0.009);    // levier de culasse moleté
    groove(g, gl, 0.9, 0, 0.045, -0.75);                            // filet brillant du canon
    for (const k of [-1, 1]) groove(g, st, 0.4, k * 0.032, -0.02, 0.5);   // veinage de la crosse
    bx(0.055, 0.02, 0.16, 0, 0.085, 0.44, st, g);                   // appui-joue
    screw(g, st, 0.045, -0.08, -0.78, 0.011);                       // charnière du bipied
    checker(g, kn, 0.045, 0.1, 4, 6, 0, -0.196, 0.208, 0.3);
    hand(mat, 0.02, -0.16, 0.24, g, [0.5, -0.6, 1]); this.handL = hand(mat, -0.05, -0.09, -0.5, g, [-0.35, -0.9, 0.9]); this.handLPos = this.handL.position.clone();
    const isSniperSilenced = isWeaponSilenced('sniper');
    if (isSniperSilenced) {
      cyl(0.042, 0.28, 0, 0.02, -1.72, dark, g, 'z', 10);
    }
    const sMuzzleZ = isSniperSilenced ? -1.86 : -1.6;
    this.muzzle = new THREE.Object3D(); this.muzzle.position.set(0, 0.02, sMuzzleZ); g.add(this.muzzle);
    this.ejectPt = new THREE.Object3D(); this.ejectPt.position.set(0.06, 0.04, 0.06); g.add(this.ejectPt);
    this.flash = makeFlash(g, 0, 0.02, sMuzzleZ, 1);
  }
}

// ---- crossbow: the one weapon that fires something the world can see travelling ----
// A bolt is a real projectile: it leaves the rail, drops on the way, and stays in whatever it
// hits. Aim is taken from the crosshair and the shaft is then pointed at that spot from the
// muzzle, so what leaves the bow lines up with what you were looking at.
export class Crossbow extends Gun {
  constructor(ctx) { super(ctx, 'crossbow'); this.basePos.set(0.2, -0.18, -0.36); }
  equip() {
    super.equip();
    this.root.visible = true;
    if (this.boltMesh) this.boltMesh.visible = this.mag > 0;
  }
  unequip() {
    super.unequip();
    this.root.visible = false;
  }
  build() {
    const g = this.root, mat = this.mat, dark = this.dark;
    // the tiller: compact spine avoiding camera clipping
    bx(0.058, 0.05, 0.94, 0, 0, -0.26, mat, g);
    bx(0.085, 0.025, 0.58, 0, 0.045, -0.42, mat, g);
    bx(0.02, 0.025, 0.58, 0, 0.065, -0.42, mat, g);
    // compact tactical stock ending well in front of the camera
    bx(0.065, 0.07, 0.26, 0, 0.012, 0.22, mat, g).rotation.x = 0.05;
    bx(0.07, 0.13, 0.08, 0, -0.06, 0.31, mat, g).rotation.x = 0.12;
    bx(0.045, 0.12, 0.06, 0, -0.11, 0.14, mat, g).rotation.x = 0.32;
    bx(0.025, 0.05, 0.07, 0, -0.05, 0.07, dark, g);
    // the prod: recurved limbs positioned to not block the sight picture
    const prod = new THREE.Group(); prod.position.set(0, 0.03, -0.62); g.add(prod);
    for (const s of [-1, 1]) {
      bx(0.2, 0.032, 0.055, s * 0.11, 0.002, 0.012, dark, prod).rotation.z = s * 0.09;
      bx(0.18, 0.027, 0.048, s * 0.28, 0.03, -0.016, dark, prod).rotation.z = s * 0.3;
      bx(0.12, 0.022, 0.042, s * 0.42, 0.088, -0.046, dark, prod).rotation.z = s * 0.62;
    }
    bx(0.08, 0.065, 0.09, 0, 0.035, -0.62, mat, g);
    // the string
    this.tipX = 0.46; this.tipZ = -0.69; this.stringZ = -0.19; this.stringTravel = 0.36;
    this.stringG = new THREE.Group(); this.stringG.position.set(0, 0.075, this.stringZ); g.add(this.stringG);
    this.halfR = new THREE.Group(); this.stringG.add(this.halfR); bx(1, 0.013, 0.013, 0.5, 0, 0, dark, this.halfR);
    this.halfL = new THREE.Group(); this.stringG.add(this.halfL); bx(1, 0.013, 0.013, -0.5, 0, 0, dark, this.halfL);
    bx(0.045, 0.038, 0.05, 0, 0, 0, dark, this.stringG);
    // the bolt
    this.boltMesh = new THREE.Group(); this.boltMesh.position.set(0, 0.05, -0.36); g.add(this.boltMesh);
    cyl(0.012, 0.52, 0, 0, 0, dark, this.boltMesh);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.08, 6), dark); tip.rotation.x = -Math.PI / 2; tip.position.z = -0.32; this.boltMesh.add(tip);
    for (const a of [-0.25, 0.25]) { const f = new THREE.Mesh(new THREE.PlaneGeometry(0.02, 0.05), dark); f.position.z = 0.2; f.rotation.z = a; this.boltMesh.add(f); }
    // the crank
    this.crankG = new THREE.Group(); this.crankG.position.set(0.055, 0, 0.25); g.add(this.crankG);
    cyl(0.045, 0.02, 0, 0, 0, dark, this.crankG); bx(0.02, 0.09, 0.02, 0, 0.05, 0.02, dark, this.crankG);
    // elevated reflex sight with clearly visible crisp red dot reticle
    bx(0.02, 0.028, 0.05, 0, 0.115, -0.08, dark, g);
    frame(0.07, 0.06, 0.005, 0.012, 0, 0.175, -0.08, mat, g);
    sph(0.004, 0, 0.175, -0.08, this.red, g, 8);
    // surface
    const kn = this.knurl, st = this.steel, gl = this.gleam;
    for (const k of [-1, 1]) groove(g, st, 0.8, k * 0.02, 0.026, -0.24);
    groove(g, gl, 0.56, 0, 0.062, -0.42);
    band(this.stringG, st, 0.025, 0, 0, 0, 'z');
    screw(g, st, 0.03, 0.0, 0.25, 0.01);
    hand(mat, 0.02, -0.15, 0.14, g, [0.5, -0.6, 1]);
    this.handL = hand(mat, -0.03, -0.045, -0.36, g, [-0.3, -0.95, 0.85]); this.handLPos = this.handL.position.clone();
    this.muzzle = new THREE.Object3D(); this.muzzle.position.set(0, 0.08, -0.66); g.add(this.muzzle);
    this.ejectPt = new THREE.Object3D(); g.add(this.ejectPt);
    this.flash = makeFlash(g, 0, 0.08, -0.66, 0.001);
    this.setString(1);
  }
  // 0 = string let go and lying forward, 1 = drawn back onto the nut. Both halves keep their far
  // ends on the prod tips, so the deeper the draw the sharper the V.
  setString(draw) {
    if (!this.stringG) return;
    const z = this.stringZ - this.stringTravel * (1 - draw); this.stringG.position.z = z;
    const dz = z - this.tipZ, len = Math.hypot(this.tipX, dz), ang = Math.atan2(dz, this.tipX);
    this.halfR.rotation.y = ang; this.halfL.rotation.y = -ang;
    this.halfR.scale.x = len; this.halfL.scale.x = len;
  }
  fire(st) {
    const ctx = this.ctx, P = ctx.player; this.fireT = this.interval; this.mag--;
    // where the crosshair lands is the target; the shaft is then aimed there from the rail
    const aim = P.aimDir(this.spreadCur);
    const look = ctx.world.raycast(P.eye, aim, 300, SEE_THROUGH);
    if (look) _v2.copy(look.point); else _v2.copy(P.eye).addScaledVector(aim, 300);
    this.muzzle.getWorldPosition(_v);
    _v3.subVectors(_v2, _v); if (_v3.lengthSq() < 1e-6) _v3.copy(aim); _v3.normalize();
    P.bolts.spawn(_v, _v3, { damage: this.damage, headMul: this.headMul, pvp: this.pvp, speed: this.boltSpeed, gravity: this.boltGravity, mine: true });
    if (P.onBolt) P.onBolt({ p: _v.toArray().map((v) => +v.toFixed(2)), d: _v3.toArray().map((v) => +v.toFixed(3)) });
    // the string snaps forward and the groove empties
    this.setString(0); if (this.boltMesh) this.boltMesh.visible = false;
    ctx.effects.strokeBurst(_v, INK.BLACK, 3, 3, { life: 0.09, size: 0.022, gravity: 0, drag: 9 });
    const k = this.modelKick; this.recoil.kick(rand(-k[0], k[0]), rand(k[1] * 0.4, k[1]), k[2]); this.recoilRot.kick(k[3], rand(-k[4], k[4]), rand(-k[5], k[5]));
    P.recoil(this.camKick[0] * (st.aim ? 0.7 : 1), rand(-this.camKick[1], this.camKick[1])); P.kickFov(this.fovKick);
    audio.crossbow(); ctx.input.rumble(0.25, 0.35, 55); ctx.effects.shakeAmt += 0.012;
    if (ctx.onShot) ctx.onShot(_v2);
    if (this.mag === 0) setTimeout(() => { if (this.mag === 0 && !this.reloading) this.startReload(); }, 200);
  }
}

// ---- bolts in flight, and bolts left standing in the page ----
// A bolt steps forward each frame and asks the world what it crossed on the way, so a fast shaft
// can never tunnel through a wall. Only the bolt you fired yourself deals damage; someone else's,
// relayed over the network, is there to be seen.
const BOLT_LIFE = 6, BOLT_STUCK = 11;
const _b1 = new THREE.Vector3(), _b2 = new THREE.Vector3(), _bf = new THREE.Vector3(0, 0, -1);
export class BoltManager {
  constructor(ctx) {
    this.ctx = ctx; this.live = []; this.stuck = [];
    this.shaft = makeInkMaterial({ ink: INK.BLACK });
    this.head = makeInkMaterial({ ink: INK.RED });
    this.fletch = makeInkMaterial({ ink: INK.RED, fill: true, side: THREE.DoubleSide });
  }
  _mesh() {
    const g = new THREE.Group();
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.72, 6), this.shaft); s.rotation.x = Math.PI / 2; g.add(s);
    const h = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.22, 6), this.head); h.rotation.x = -Math.PI / 2; h.position.z = -0.45; g.add(h);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.05, 6), this.head); collar.rotation.x = Math.PI / 2; collar.position.z = -0.33; g.add(collar);
    for (const a of [0, Math.PI / 2]) { const f = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.19), this.fletch); f.position.z = 0.3; f.rotation.z = a; g.add(f); }
    return g;
  }
  spawn(pos, dir, o = {}) {
    const mesh = this._mesh(); mesh.position.copy(pos); mesh.quaternion.setFromUnitVectors(_bf, dir); this.ctx.scene.add(mesh);
    this.live.push({ mesh, pos: pos.clone(), vel: dir.clone().multiplyScalar(o.speed || 115), gravity: o.gravity ?? 9, life: BOLT_LIFE, ink: 0,
      damage: o.damage || 110, headMul: o.headMul || 2.5, pvp: o.pvp || null, mine: !!o.mine });
  }
  clear() {
    for (const b of this.live) this.ctx.scene.remove(b.mesh);
    for (const s of this.stuck) this.ctx.scene.remove(s.mesh);
    this.live.length = 0; this.stuck.length = 0;
  }
  update(dt) {
    const ctx = this.ctx;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const b = this.live[i]; b.life -= dt; b.vel.y -= b.gravity * dt;
      _b1.copy(b.pos); b.pos.addScaledVector(b.vel, dt);
      _b2.subVectors(b.pos, _b1); const len = _b2.length();
      if (len > 1e-6) {
        _b2.divideScalar(len); b.mesh.quaternion.setFromUnitVectors(_bf, _b2);
        if (this._trace(b, _b1, _b2, len)) { ctx.scene.remove(b.mesh); this.live.splice(i, 1); continue; }
      }
      b.mesh.position.copy(b.pos);
      // a bolt leaves a line behind it, the way anything drawn on this paper would
      b.ink++; if (b.ink % 2 === 0 && ctx.effects) ctx.effects.tracer(_b1, b.pos, INK.BLACK, 0.014, 0.26);
      if (b.life <= 0) { ctx.scene.remove(b.mesh); this.live.splice(i, 1); }
    }
    for (let i = this.stuck.length - 1; i >= 0; i--) {
      const s = this.stuck[i]; s.t -= dt;
      if (s.t <= 0) { ctx.scene.remove(s.mesh); this.stuck.splice(i, 1); }
    }
  }
  // what the shaft crossed this step, nearest first; true means the bolt is spent
  _trace(b, from, dir, len) {
    const ctx = this.ctx, reach = len + 0.18;
    const hitE = b.mine ? ctx.enemies.raycast(from, dir, reach) : null;
    let hitW = ctx.world.raycast(from, dir, reach, SEE_THROUGH);
    const hitM = ctx.raycastProps ? ctx.raycastProps(from, dir, hitW ? hitW.dist : reach) : null;
    if (hitM && (!hitW || hitM.dist < hitW.dist)) hitW = { dist: hitM.dist, point: hitM.point, normal: hitM.normal, box: { data: { prop: hitM.prop } } };
    const hitP = (b.mine && ctx.raycastPlayers) ? ctx.raycastPlayers(from, dir, reach) : null;
    if (hitP && (!hitE || hitP.dist < hitE.dist) && (!hitW || hitP.dist < hitW.dist)) {
      const crit = hitP.part === 'head'; const pv = b.pvp || [b.damage, b.headMul, null];
      ctx.hitPlayer(hitP.player, pv[0] * (crit ? pv[1] : 1), { point: hitP.point, dir, part: hitP.part, source: 'crossbow', crit, dist: hitP.dist });
      audio.boltStick(hitP.point); return true;
    }
    if (hitE && (!hitW || hitE.dist < hitW.dist)) {
      const crit = hitE.part === 'head';
      ctx.enemies.damage(hitE.enemy, b.damage * (crit ? b.headMul : 1), { point: hitE.point, dir, part: hitE.part, source: 'crossbow', crit });
      audio.boltStick(hitE.point); return true;
    }
    if (hitW) {
      if (hitW.box && hitW.box.data.breakable && ctx.breakHit) ctx.breakHit(hitW.box.data.breakable, b.damage, hitW.point, dir);
      else if (hitW.box && hitW.box.data.prop && ctx.propHit) ctx.propHit(hitW.box.data.prop, b.damage, hitW.point, dir);
      else this._stick(hitW.point, dir);
      if (ctx.effects) ctx.effects.bulletImpact(hitW.point, hitW.normal, INK.BLACK);
      audio.boltStick(hitW.point); return true;
    }
    return false;
  }
  // a spent bolt is left standing in the page for a while, then quietly taken away
  _stick(point, dir) {
    if (this.stuck.length > 40) { this.ctx.scene.remove(this.stuck[0].mesh); this.stuck.shift(); }
    const mesh = this._mesh(); mesh.quaternion.setFromUnitVectors(_bf, dir);
    mesh.position.copy(point).addScaledVector(dir, -0.24); this.ctx.scene.add(mesh);
    this.stuck.push({ mesh, t: BOLT_STUCK });
  }
}

export class Katana extends ViewModel {
  constructor(ctx) {
    super(ctx); this.name = 'RÈGLE EN ACIER 30CM'; this.hint = 'tranchant millimétré · parade tactique et contre'; this.kind = 'katana';
    this.basePos.set(0.27, -0.25, -0.4); this.baseRot.set(0.75, 0.15, -0.35); this.aimPos.copy(this.basePos);
    this.slashT = 0; this.slashDur = 0.27; this.combo = 0; this.comboT = 0; this.blocking = false; this.blockT = 0; this.blockAmt = 0; this.hitDone = false; this.cooldown = 0; this.damage = 75;
    // guard pose: the sword simply comes in close to the face, held upright
    this.blockPos = new THREE.Vector3(0.21, -0.31, -0.36); this.blockRot = new THREE.Vector3(1.40, 0.30, 1.24); this.deflectKick = 0;
    this.parrySwing = 0; this.parryDir = 1; this.bloodLevel = 0;
    this.build();
  }
  build() {
    const mat = makeInkMaterial({ ink: INK.BLUE }), dark = makeInkMaterial({ ink: INK.BLACK }); const g = this.root;
    const kSt = surf('steel'), kGl = surf('gleam');
    // Le corps droit et plat de la règle en acier graduée
    this.blade = bx(0.008, 0.042, 1.05, 0, 0, -0.52, kSt, g);
    // Trou d'accroche circulaire à l'extrémité de la règle
    cyl(0.012, 0.01, 0, 0, -1.0, dark, g, 'y', 10);
    // Tranchant supérieur biseauté qui reflète la lumière
    bx(0.01, 0.004, 1.05, 0, 0.021, -0.52, kGl, g);
    // Graduations millimétriques et centimétriques gravées sur l'acier
    for (let i = 0; i < 30; i++) {
      const z = -0.05 - i * 0.031;
      const isCm = i % 5 === 0;
      const tickH = isCm ? 0.016 : 0.009;
      bx(0.01, tickH, 0.003, 0, 0.02 - tickH / 2, z, dark, g);
    }
    // Gouttière centrale de rigidité de la règle
    groove(g, dark, 0.9, 0, 0.0, -0.52, 0.003);
    // Poignée renforcée à la base de préhension
    bx(0.014, 0.046, 0.28, 0, 0, 0.12, dark, g);
    for (let i = 0; i < 6; i++) {
      bx(0.018, 0.048, 0.014, 0, 0, 0.02 + i * 0.045, kSt, g);
    }
    hand(mat, 0.0, -0.005, 0.05, g, [0.5, -0.5, 1]); hand(mat, 0.0, -0.005, 0.2, g, [-0.4, -0.7, 1]);
    this.tip = new THREE.Object3D(); this.tip.position.set(0, 0, -1.05); g.add(this.tip);
    // Blood clings to the flat of the blade. Each streak is a ragged sliver built in the plane of
    // the steel and inset inside its silhouette, so nothing ever hangs off an edge.
    const blood = makeInkMaterial({ ink: INK.RED, fill: true, side: THREE.DoubleSide });
    const BH = 0.0168, BX = 0.0067;                 // blade half height, and the face to sit on
    this.smears = [];
    const spec = [
      [-0.34, 0.30, 0.00, 1], [-0.70, 0.26, 0.18, -1], [-0.95, 0.17, 0.40, 1],
      [-0.52, 0.22, 0.58, -1], [-0.20, 0.20, 0.74, 1], [-0.84, 0.20, 0.88, -1],
    ];
    for (let i = 0; i < spec.length; i++) {
      const [zc, len, at, side] = spec[i];
      const sh = new THREE.Shape(); const n = 12;
      // top edge of the streak: ragged, always inside the blade
      sh.moveTo(-len / 2, -BH * 0.92);
      for (let k = 0; k <= n; k++) {
        const t = k / n, x = -len / 2 + len * t;
        const taper = Math.sin(Math.PI * Math.min(1, t * 1.15));
        sh.lineTo(x, -BH * 0.92 + BH * 1.84 * (0.30 + 0.70 * taper * (0.55 + 0.45 * Math.abs(Math.sin(t * 7 + i * 2.1)))));
      }
      sh.lineTo(len / 2, -BH * 0.92); sh.closePath();
      const geo = new THREE.ShapeGeometry(sh, 2);
      geo.rotateY(Math.PI / 2);                     // lay it into the plane of the blade
      const m = new THREE.Mesh(geo, blood);
      m.position.set(side * BX, 0, zc); m.visible = false;
      g.add(m);
      this.smears.push({ mesh: m, at, base: len, side });
    }
  }
  get spreadPx() { return 4; }
  startSlash(st) {
    this.slashT = this.slashDur; this.hitDone = false; this.combo++; this.comboT = 0.9; this.cooldown = this.slashDur + 0.06;
    audio.katanaSwing(); this.ctx.player.kickFov(2);
    if (st.sprinting || !st.grounded) this.ctx.player.lunge(5.5);
    const P = this.ctx.player, s = this.combo % 2 === 0 ? -1 : 1; const up = _v2.set(0, 1, 0);
    for (let i = 0; i < 9; i++) {
      const a = (-1.1 + 2.2 * i / 8) * s; const b = a + 0.12 * s;
      const pa = P.eye.clone().addScaledVector(P.forward, 1.3).addScaledVector(P.right, Math.cos(a) * 0.9 * s).addScaledVector(up, Math.sin(a) * 0.55 - 0.1);
      const pb = P.eye.clone().addScaledVector(P.forward, 1.3).addScaledVector(P.right, Math.cos(b) * 0.9 * s).addScaledVector(up, Math.sin(b) * 0.55 - 0.1);
      this.ctx.effects.tracer(pa, pb, INK.BLUE, 0.03 - 0.002 * i, 0.12 + i * 0.01);
    }
  }
  update(dt, st) {
    this.cooldown -= dt; this.comboT -= dt; if (this.comboT <= 0) this.combo = 0; this.deflectKick = Math.max(0, this.deflectKick - dt * 6);
    this.parrySwing = Math.max(0, this.parrySwing - dt * 4.5);
    this.updateBlood(dt, st);
    // guard is up only while the aim trigger is held and you are not swinging
    const wantBlock = st.aim && !st.fire && this.slashT <= 0 && this.cooldown <= 0;
    if (wantBlock && !this.blocking) this.blockT = 0;
    this.blocking = wantBlock; if (this.blocking) this.blockT += dt;
    this.blockAmt = damp(this.blockAmt, this.blocking ? 1 : 0, 16, dt);
    const p = this.root.position, r = this.root.rotation;
    // Blend the whole pose to an absolute target. Adding an offset instead does not work here:
    // the shared animator already scales the base rotation down by the aim amount, so the same
    // offset landed on a different rotation depending on how far into the guard you were.
    if (this.blockAmt > 0.001) {
      const t = this.blockAmt;
      p.lerp(this.blockPos, t);
      r.x = lerp(r.x, this.blockRot.x, t); r.y = lerp(r.y, this.blockRot.y, t); r.z = lerp(r.z, this.blockRot.z, t);
    }
    // a parry is a small flick of the wrist, nothing that throws the pose around
    if (this.parrySwing > 0) {
      const e = Math.sin(Math.min(1, this.parrySwing) * Math.PI);
      r.z += this.parryDir * e * 0.42; r.y += this.parryDir * e * 0.16;
      p.x += this.parryDir * e * 0.035;
    }
    if (this.slashT > 0) {
      this.slashT -= dt; const t = clamp(1 - this.slashT / this.slashDur, 0, 1); const e = easeInOut(t); const s = this.combo % 2 === 0 ? -1 : 1;
      r.z += s * (1.3 - 2.7 * e); r.x += 0.7 - 1.5 * e; r.y += s * (-0.35 + 0.8 * e);
      p.x += s * (0.2 - 0.45 * e); p.y += 0.14 - 0.24 * e; p.z -= 0.12 * Math.sin(t * Math.PI);
      if (!this.hitDone && t > 0.32) { this.hitDone = true; this.doHit(st, s); }
    } else if ((st.firePressed || (st.fire && this.combo > 0)) && this.cooldown <= 0 && !st.blockFire) this.startSlash(st);
    if (st.meleePressed && this.slashT <= 0 && this.cooldown <= 0) this.startSlash(st);
  }
  doHit(st, s) {
    const ctx = this.ctx, P = ctx.player;
    const hits = ctx.enemies.inArc(P.eye, P.forward, 3.0, Math.cos(0.95));
    _v2.copy(P.forward); _v.set(-P.forward.z, 0, P.forward.x).multiplyScalar(s * 0.7); _v2.add(_v).y -= 0.35; _v2.normalize();
    let any = false;
    for (const h of hits) { any = true; const point = h.enemy.center.clone(); point.y += rand(-0.2, 0.4); ctx.enemies.damage(h.enemy, this.damage, { point, dir: _v2.clone(), part: 'torso', source: 'katana', crit: false, slashDir: s }); }
    if (ctx.playersInArc) for (const t of ctx.playersInArc(P.eye, P.forward, 3.0, Math.cos(0.95))) { any = true; ctx.hitPlayer(t, 55, { point: t.center.clone(), dir: _v2.clone(), part: 'torso', source: 'katana', crit: false }); }
    if (ctx.cutRopes && ctx.cutRopes(P.eye, P.forward, 3.4)) any = true;
    if (ctx.breakablesInArc) for (const br of ctx.breakablesInArc(P.eye, P.forward, 3.2, Math.cos(1.0))) { any = true; ctx.breakHit(br, this.damage, br.pos.clone(), _v2.clone()); }
    if (ctx.propsInArc) for (const pr of ctx.propsInArc(P.eye, P.forward, 3.2, Math.cos(1.0))) { any = true; ctx.batProp(pr, _v2.clone()); }
    // a swing only cuts; bullets are turned aside by the raised guard, never by a slash
    if (any) { audio.katanaHit(); ctx.game.hitstop(0.07, 0.12); ctx.effects.shakeAmt += 0.12; ctx.input.rumble(0.7, 0.4, 90); this.recoil.kick(0, 0, 1.5); }
  }
  onDeflect(perfect) {
    this.parrySwing = 1; this.parryDir = -this.parryDir;
    this.recoilRot.kick(perfect ? -3.5 : -2, this.parryDir * 2, this.parryDir * 2.5); this.recoil.kick(this.parryDir * 0.15, 0.15, 1.2);
  }
  // The blade picks up ink as it kills and slowly sheds it again, so a good run shows on the steel.
  addBlood(amount) { this.bloodLevel = clamp(this.bloodLevel + amount, 0, 1); }
  updateBlood(dt, st) {
    this.bloodLevel = Math.max(0, this.bloodLevel - dt * 0.05);
    const lv = this.bloodLevel;
    for (let i = 0; i < this.smears.length; i++) {
      const sm = this.smears[i]; const on = lv > sm.at;
      sm.mesh.visible = on;
      // grow along the blade and fill out in height as it soaks, never past the steel
      if (on) { const f = clamp((lv - sm.at) / 0.28, 0.2, 1); sm.mesh.scale.set(1, 0.35 + 0.65 * f, 0.4 + 0.6 * f); }
    }
  }
}

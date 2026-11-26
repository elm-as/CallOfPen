// Game bootstrap: solo waves, free-for-all lobbies, checkpoints, scoring, screens and the loop.
// Online play is peer-to-peer: one player's browser hosts the lobby and keeps score, every
// player runs their own body, and each one tells the others what it did.
import * as THREE from 'three';
import { InkRenderer, INK, makeInkMaterial } from './render.js';
import { World } from './physics.js';
import { Input } from './input.js';
import { buildLevel, LEVELS, DEV_LEVELS, ALL_LEVELS } from './level.js';
import { Props } from './props.js';
import { NavGrid } from './nav.js';
import { Effects } from './effects.js';
import { EnemyManager, BOSSES } from './enemies.js';
import { Player } from './player.js';
import { RemotePlayer, encodeLocal } from './players.js';
import { Net, PROTO } from './net.js';
import { HUD, controlsHTML } from './hud.js';
import { TouchControls } from './touch.js';
import { STORY, STORY_END, resolvePoint, goalDone, goalProgress, stagePressure } from './story.js';
import { TUTO, TUTO_END, goalDone as tGoalDone, goalProgress as tGoalProgress, resolvePoint as tPoint, stagePoint as tStart } from './tutorial.js';
import { TUTO_STOPS } from './level.js';
import { audio } from './audio.js';
import { rand, choose, clamp } from './util.js';
import { medals } from './cod-medals.js';
import { killstreaks } from './cod-streaks.js';
import { renderPerksMenuHTML, setActivePerk, hasPerk } from './cod-perks.js';
import { renderGunsmithMenuHTML, setActiveGunsmithWeapon, equipAttachment } from './cod-gunsmith.js';
import { getRandomDeathQuote } from './cod-quotes.js';
import { ArmorSystem } from './cod-armor.js';
import { SmokeSystem } from './cod-smoke.js';

const canvas = document.getElementById('c');
const R = new InkRenderer(canvas);
const world = new World();
// test features (maps still being worked on) open up with a code typed on the main menu
const DEV_CODE = 'evdevops';
let devMode = localStorage.getItem('doodle_dev') === '1';
const visibleLevels = () => (devMode ? ALL_LEVELS : LEVELS);
// any map the game can build is a valid choice from a host, whether or not this player has unlocked it
const knownMap = (k) => (ALL_LEVELS.some((m) => m.key === k) ? k : 'warzone-xl');
let mapKey = knownMap(localStorage.getItem('doodle_map') || 'warzone-xl');
if (!visibleLevels().some((m) => m.key === mapKey)) mapKey = 'warzone-xl';
// A kilometre-wide map builds its fine nav one 64 m chunk at a time, on demand; the small maps
// keep the whole-grid build they have always had. Both come out of the same NavGrid.
const makeNav = (lv) => new NavGrid(world, lv.bounds, lv.navCell || 1, { lazy: !!lv.lazyNav, maxChunks: lv.navMaxChunks }).build();
// paper look plus how fast hatching and outlines thin out - a big map pushes the horizon back
const applyLook = (lv) => { R.setStyle(lv.style); R.setFade(...(lv.fade || [14, 110, 30, 220])); };
let level = buildLevel(R.scene, world, mapKey, { arena: false });
let nav = makeNav(level);
let loadedKey = mapKey, arenaLoaded = false;
audio.setTune('district'); applyLook(level);
// the map in play: solo uses the picked map, a match uses the host's choice; a rebuild wipes broken props
function setLevel(key, on, force = false) {
  if (!force && key === loadedKey && on === arenaLoaded) return; loadedKey = key; arenaLoaded = on;
  for (const m of level.meshes) { R.scene.remove(m); if (m.geometry) m.geometry.dispose(); if (m.traverse) m.traverse((o) => { if (o !== m && o.geometry) o.geometry.dispose(); }); }
  level.animated.length = 0; world.clear();
  level = buildLevel(R.scene, world, key, { arena: on }); nav = makeNav(level); props.attach(level);
  ctx.level = level; ctx.nav = nav; if (window.__game) { window.__game.level = level; window.__game.nav = nav; }
  audio.setTune('district'); applyLook(level);
}
const setArena = (on) => setLevel(knownMap(net.active ? (lobby.map || mapKey) : mapKey), on);
const input = new Input(canvas);
const hud = new HUD(document.getElementById('hud'));
const effects = new Effects(R.scene, world);
const ctx = { scene: R.scene, camera: R.camera, world, level, nav, input, hud, effects, audio, renderer: R };
const props = new Props(ctx); props.attach(level);
// dès que le navigateur dit ce qui est imprimé sur les touches, l'aide et les astuces le reprennent
input.onLayout = (m) => { hud.setLayout(m); if (game.state === 'start') showStart(); };
if (input.layout) hud.setLayout(input.layout);

// ---------------- commandes tactiles ----------------
// Rien n'existe tant qu'un doigt n'a pas touché l'écran : un portable à écran tactile garde
// donc son clavier et sa souris jusqu'à ce que son propriétaire en décide autrement.
const touch = new TouchControls(input, hud.root); input.touchPad = touch;
input.onTouchStart = () => {
  touch.build(); touch.setVisible(true); hud.root.classList.add('touch'); hud.setTouch(true);
  input.exitLock();                       // au doigt, le pointeur ne se verrouille jamais
  if (game.state === 'play' && game.menu) resume();
  goFullscreen();
};
// le plein écran gagne la barre d'adresse, qui vaut une bonne bande de terrain sur un téléphone
function goFullscreen() {
  const el = document.documentElement;
  if (document.fullscreenElement || !el.requestFullscreen) return;
  fsWanted = true;
  try { const p = el.requestFullscreen({ navigationUI: 'hide' }); if (p && p.catch) p.catch(() => {}); } catch (e) { /* refusé, tant pis */ }
  if (screen.orientation && screen.orientation.lock) { try { const q = screen.orientation.lock('landscape'); if (q && q.catch) q.catch(() => {}); } catch (e) { /* idem */ } }
}
// tenu à la verticale, il n'y a pas la place : on demande de tourner l'appareil
const rotate = document.createElement('div');
rotate.className = 'rotate-hint';
rotate.innerHTML = 'tourne ton téléphone<br>à l’horizontale';
document.body.appendChild(rotate);
function checkOrientation() {
  const portrait = input.touch && window.innerHeight > window.innerWidth * 1.05;
  document.body.classList.toggle('touch-portrait', portrait);
}
let fsWanted = false;
window.addEventListener('pointerdown', () => {
  if (!input.touch || document.fullscreenElement) return;
  if (game.state === 'play' || fsWanted) goFullscreen();
}, { capture: true });
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) fsWanted = false; checkOrientation(); });
window.addEventListener('resize', checkOrientation);
window.addEventListener('orientationchange', checkOrientation);

// ---------------- persistent bits ----------------
let best = Number(localStorage.getItem('doodle_best') || 0);
let musicWanted = localStorage.getItem('doodle_music') !== '0';
let checkpoint = Number(localStorage.getItem('doodle_checkpoint') || 0);
// jusqu'où le scénario a été mené : l'index du chapitre le plus loin atteint
let storyReached = Math.min(Number(localStorage.getItem('doodle_story') || 0), STORY.length - 1);
let tutoDone = localStorage.getItem('doodle_tuto') === '1';
let myName = (localStorage.getItem('doodle_name') || '').slice(0, 14) || 'doodle' + Math.floor(Math.random() * 90 + 10);
const settings = {
  sens: Number(localStorage.getItem('doodle_sens') || 100),
  fov: Number(localStorage.getItem('doodle_fov') || 85),
  invert: localStorage.getItem('doodle_invert') === '1',
  trackpad: localStorage.getItem('doodle_trackpad') === '1'
};
function applySettings() {
  input.mouseSens = 0.0022 * settings.sens / 100; input.padSensX = 3.4 * settings.sens / 100; input.padSensY = 2.6 * settings.sens / 100; input.invertY = settings.invert;
  input.trackpad = settings.trackpad; hud.setTrackpad(settings.trackpad);
  if (typeof player !== 'undefined' && player) player.baseFov = settings.fov;
  localStorage.setItem('doodle_sens', String(settings.sens)); localStorage.setItem('doodle_fov', String(settings.fov)); localStorage.setItem('doodle_invert', settings.invert ? '1' : '0'); localStorage.setItem('doodle_trackpad', settings.trackpad ? '1' : '0');
}
// ---------------- game state ----------------
const FFA_TARGET = 20, FFA_TIME = 600, RESPAWN = 2.5;
let matchLeft = FFA_TIME, clockT = 0, clockRunning = false;
const mmss = (t) => { t = Math.max(0, Math.ceil(t)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
const game = ctx.game = {
  state: 'start', mode: 'solo', menu: false, time: 0, hitstopT: 0, hitstopScale: 1, wave: 0, score: 0, combo: 0, comboT: 0, kills: 0, intermission: 0, queue: [], spawnT: 0, maxAlive: 6, deathT: 0,
  focus: { active: false, t: 0, chain: 0, target: null, dash: null, arm: 0, ready: false }, katanaStreak: 0, boss: null, respawnT: 0, matchT: 0, over: null, overT: 0,
  hitstop(d, s) { this.hitstopT = Math.max(this.hitstopT, d); this.hitstopScale = s; },
  addScore(pts, label) { const mult = 1 + Math.min(this.combo, 9) * 0.25; const p = Math.round(pts * mult); this.score += p; if (label) hud.kill(label, p); hud.setScore(this.score, this.combo); },
  onPlayerDeath() { endFocus(); onLocalDeath(); },
};
const online = () => game.mode === 'ffa';
// La coop est en réseau comme le chacun-pour-soi, mais elle se joue sur la carte du scénario avec
// des ennemis : tout ce qui touche à la mort, à la réapparition et au réseau vaut pour les deux,
// tout ce qui touche à l'arène et au score de duel ne vaut que pour le premier.
const coop = () => game.mode === 'coop';
const netGame = () => game.mode === 'ffa' || game.mode === 'coop';
const enemies = ctx.enemies = new EnemyManager(ctx);
const player = ctx.player = new Player(ctx);
player.name = myName;
player.baseFov = settings.fov;
const net = new Net();
const remote = new Map();      // peer id -> RemotePlayer
const lobby = { players: new Map(), hostId: null, isPublic: true, status: '', code: '', map: null, gen: 0, next: null, token: null, coop: false, stage: 0 };
const scores = new Map();      // peer id -> { name, kills, deaths }
let menuTab = null;          // 'controls' | 'settings' | 'chapters' | 'map' | null
let screen = 'main';           // which start-screen panel is showing: main | online | lobby
window.__game = { ctx, game, player, enemies, nav, world, level, hud, effects, input, net, remote, lobby, scores, props, setLevel };

medals.init(hud.el.codMedals);
killstreaks.init(ctx);
killstreaks.bindDOM(hud.el.codRadar, hud.el.codStreaks, hud.el.codNuke);
const armor = ctx.armor = new ArmorSystem(ctx);
player.armor = armor;
armor.bindDOM(hud.el.codArmor);
const smoke = ctx.smoke = new SmokeSystem(ctx);
smoke.bindDOM(hud.el.smokeOverlay);
hud.onSlotClick = (idx) => player.switchTo(idx);
hud.el.codStreaks.addEventListener('click', (e) => {
  const slot = e.target.closest('.streak-slot');
  if (slot && slot.dataset.streak) killstreaks.activateStreak(slot.dataset.streak);
});
window.addEventListener('keydown', (e) => {
  if (game.state === 'play' && !game.menu) {
    if (e.code === 'KeyT') {
      const next = killstreaks.readyStreaks[0];
      if (next) killstreaks.activateStreak(next.id);
    } else if (e.code === 'Digit6') killstreaks.activateStreak('mortar');
    else if (e.code === 'Digit7') killstreaks.activateStreak('nuke');
  }
});

// anything a bullet or a blade can hit besides enemies
ctx.targets = () => [player, ...remote.values()];
ctx.canHurt = (t) => online() && t !== player;
ctx.raycastPlayers = (o, d, maxDist) => {
  let best = null;
  for (const t of remote.values()) {
    if (!t.alive || !ctx.canHurt(t)) continue;
    for (let i = 0; i < t.hit.length; i++) {
      const c = t.hitSpheres[i], r = t.hit[i][1];
      _v.subVectors(c, o); const tca = _v.dot(d); if (tca < 0 || tca > maxDist) continue;
      const d2 = _v.lengthSq() - tca * tca; if (d2 > r * r) continue;
      const tt = tca - Math.sqrt(r * r - d2); if (tt < 0) continue;
      if (!best || tt < best.dist) best = { player: t, part: t.hit[i][0], dist: tt, point: new THREE.Vector3(o.x + d.x * tt, o.y + d.y * tt, o.z + d.z * tt) };
    }
    // a raised katana sits in front of the chest: a ray that reaches it before the body is turned aside
    if (t.blocking) {
      _bc.set(t.center.x + t.forward.x * 0.5, t.center.y + 0.3, t.center.z + t.forward.z * 0.5); const r = 0.42;
      _v.subVectors(_bc, o); const tca = _v.dot(d);
      if (tca > 0 && tca <= maxDist) { const d2 = _v.lengthSq() - tca * tca; if (d2 <= r * r) { const tt = tca - Math.sqrt(r * r - d2); if (tt >= 0 && (!best || best.player !== t || tt < best.dist)) best = { player: t, part: 'blade', dist: tt, point: new THREE.Vector3(o.x + d.x * tt, o.y + d.y * tt, o.z + d.z * tt) }; } }
    }
  }
  return best;
};
const _bc = new THREE.Vector3();
ctx.playersInArc = (pos, dir, range, cosHalf) => { const out = []; for (const t of remote.values()) { if (!t.alive || !ctx.canHurt(t)) continue; _v.subVectors(t.center, pos); const d = _v.length(); if (d > range + 0.3) continue; if (d > 0.3 && _v.normalize().dot(dir) < cosHalf) continue; if (!world.hasLineOfSight(pos, t.center)) continue; out.push(t); } return out; };
ctx.hitPlayer = (t, dmg, info) => {
  if (!ctx.canHurt(t) || !t.alive) return;
  // a raised katana facing you parries a slash outright and turns some bullets aside
  // the bullet met the blade itself: it glances off, and now and then comes straight back at you
  if (info.part === 'blade') {
    effects.strokeBurst(info.point, INK.ORANGE, 8, 6, { life: 0.22, size: 0.035 }); audio.shieldHit(t.center);
    const ret = Math.random() < 0.4;
    if (ret) {
      effects.tracer(info.point, player.eye, INK.RED, 0.03, 0.08); hud.tip('RENVOYÉ', 0.9); input.rumble(0.5, 0.4, 90);
      player.lastHitBy = t.id; player.lastHit = { from: t.center.toArray(), crit: false, amount: dmg * 0.6, src: 'deflect' }; player.takeDamage(dmg * 0.6, t.center);
    } else hud.tip('DÉVIÉ', 0.7);
    net.sendTo(t.id, 'parry', { ret, by: net.id });
    return;
  }
  const facing = t.blocking ? _v.subVectors(player.center, t.center).normalize().dot(t.forward) : -1;
  const frontHit = /^(head|torso|arm|fore)/.test(info.part || '');
  // a slash is only parried by a guard that just came up and faces you
  if (facing > 0.6 && frontHit && info.source === 'katana' && t.parryWindow) { effects.strokeBurst(info.point, INK.ORANGE, 10, 6, { life: 0.25, size: 0.04 }); audio.shieldHit(t.center); game.hitstop(0.08, 0.15); player.weapons[player.katanaIndex].cooldown = Math.max(player.weapons[player.katanaIndex].cooldown, 0.6); input.rumble(0.6, 0.3, 90); hud.tip('PARÉ', 0.9); return; }
  effects.blood(info.point, info.dir, clamp(0.4 + dmg / 80, 0.4, 1.6), { ink: INK.RED }); hud.hitmarker(predictKill(t, dmg), info.crit); audio.hitEnemy(t.center); t.flash();
  if (info.source === 'katana') player.weapons[player.katanaIndex].addBlood(0.4);   // the blade keeps what it took
  net.sendTo(t.id, 'pdmg', { amount: Math.round(dmg), from: player.center.toArray().map((v) => +v.toFixed(1)), by: net.id, crit: !!info.crit, src: info.source });
};
// The victim decides its own death, and hearing about it takes a round trip. When our own sums say
// a hit was lethal (their last snapshot's health, minus what we have done since, no spawn shield),
// the kill marker and sound play right away; the feed line and the score follow with the confirmation.
const predicted = new Map();
function predictKill(t, dmg) {
  const fresh = t.lastSeen && performance.now() - t.lastSeen < 900;
  if (!fresh || t.shielded || t.hp <= 0) return false;
  if (dmg < t.hp - 0.5) { t.hp -= dmg; return false; }
  t.hp = 0; predicted.set(t.id, performance.now()); audio.kill(true); return true;
}
// a slash through another player's rope cuts it: their client drops the hook
const _rp = new THREE.Vector3(), _rq = new THREE.Vector3();
ctx.cutRopes = (eye, dir, range) => {
  let cut = false;
  for (const r of remote.values()) {
    if (!r.alive || !r.grappling) continue;
    _rp.set(r.body.pos.x + r.right.x * 0.35, r.body.pos.y + 1.25, r.body.pos.z + r.right.z * 0.35);
    for (let i = 0; i <= 14; i++) {
      _rq.lerpVectors(_rp, r.gPoint, i / 14).sub(eye); const t = _rq.dot(dir); if (t < 0.3 || t > range) continue;
      const lat = Math.sqrt(Math.max(0, _rq.lengthSq() - t * t)); if (lat > 0.9) continue;
      _rq.add(eye); effects.strokeBurst(_rq, INK.ORANGE, 10, 5, { life: 0.25, size: 0.035 }); net.sendTo(r.id, 'cut', {}); hud.tip('CORDE COUPÉE', 0.9); cut = true; break;
    }
  }
  return cut;
};
const _v = new THREE.Vector3();
// breakable props: bullets, blades and blasts break them, and everyone in a match sees it go
ctx.breakHit = (br, dmg, point, dir) => {
  if (!br.alive) return; br.hp -= dmg;
  if (br.hp <= 0) breakProp(br, dir, true); else { effects.strokeBurst(point, br.ink, 5, 4, { life: 0.2, size: 0.03 }); audio.shieldHit(point); }
};
ctx.breakablesInArc = (pos, dir, range, cosHalf) => level.breakables.filter((br) => { if (!br.alive) return false; _v.subVectors(br.pos, pos); const d = _v.length(); return d < range + 0.5 && (d < 0.4 || _v.divideScalar(d).dot(dir) > cosHalf); });
ctx.blastBreakables = (c, R) => { for (const br of level.breakables) if (br.alive && br.pos.distanceTo(c) < R * 0.9) breakProp(br, br.pos.clone().sub(c).normalize(), true); };
// loose props get shoved instead of broken; the one who shoved tells the others
ctx.propHit = (p, dmg, point, dir) => props.hit(p, dmg, point, dir);
ctx.raycastProps = (o, d, maxDist) => props.raycast(o, d, maxDist);
ctx.blastProps = (c, R) => props.blast(c, R);
ctx.propsInArc = (pos, dir, range, cosHalf) => props.inArc(pos, dir, range, cosHalf);
ctx.batProp = (p, dir) => props.bat(p, dir);
props.onKick = (p) => { if (net.active && inMatch()) net.broadcast('pk', props.pack(p)); };
props.onRest = (p) => { if (net.active && inMatch()) net.broadcast('pr', props.pack(p)); };
function breakProp(br, dir, local, quiet = false) {
  if (!br.alive) return; br.alive = false; world.removeBox(br.box);
  if (tuto() && T.running) {
    const g = lessonOf().goal;
    const want = g.group === 'crates' ? 'caisse' : 'cible';
    const okArm = !g.weapon || player.weapon.kind === g.weapon;
    // les cibles hautes ne comptent que pour la leçon des cibles hautes
    const far = (level.targets && level.targets.far || []).some((t) => Math.abs(t[2] - br.pos.z) < 2 && Math.abs(t[0] - br.pos.x) < 2);
    const grpOk = g.group === 'far' ? far : g.group === 'range' ? !far : true;
    if (br.kind === want && okArm && grpOk) T.broken++;
  }
  const g = br.group, pos = br.pos; const d = dir && dir.lengthSq() > 0.01 ? dir.clone().normalize() : new THREE.Vector3(rand(-1, 1), 1, rand(-1, 1)).normalize();
  if (quiet) { R.scene.remove(g); return; }
  g.updateMatrixWorld(true);
  for (const child of [...g.children]) {
    child.updateWorldMatrix(true, false); R.scene.attach(child);
    const v = d.clone().multiplyScalar(rand(2, 6)); v.x += rand(-3, 3); v.z += rand(-3, 3); v.y += rand(2.5, 6.5);
    effects.debris(child, child.position, v, new THREE.Vector3(rand(-9, 9), rand(-9, 9), rand(-9, 9)), { radius: 0.14, blood: false, life: rand(6, 9) });
  }
  R.scene.remove(g);
  const up = new THREE.Vector3(0, 1, 0);
  if (br.kind === 'pinata') {
    for (const ink of [INK.PINK, INK.ORANGE, INK.GREEN]) effects.strokeBurst(pos, ink, 16, 7, { life: 0.7, size: 0.05 });
    effects.explosion(pos, 2.5, INK.PINK); if (!net.active || net.isHost) for (let i = 0; i < 2; i++) spawnPickup('health', pos.clone().add(new THREE.Vector3(rand(-1.2, 1.2), 0, rand(-1.2, 1.2))));
    if (game.mode === 'solo') game.addScore(25, 'PIÑATA');
  } else if (br.kind === 'cactus') { effects.blood(pos, d, 1.4, { ink: INK.GREEN }); effects.bloodPool(new THREE.Vector3(pos.x, 0, pos.z), 1.1, INK.GREEN); }
  else if (br.kind === 'nest') { effects.strokeBurst(pos, INK.ORANGE, 14, 5, { life: 0.4, size: 0.04 }); effects.strokeBurst(pos, INK.BLACK, 30, 4, { life: rand(1.2, 2.2), size: 0.022, gravity: -1.5, drag: 0.6, stretch: 0.03 }); }
  else if (br.kind === 'bamboo') { effects.strokeBurst(pos, INK.GREEN, 18, 6, { life: 0.5, size: 0.035, gravity: 6 }); effects.strokeBurst(pos, INK.BLACK, 6, 4, { life: 0.3, size: 0.03 }); }
  else if (br.kind === 'urn') { effects.strokeBurst(pos, INK.ORANGE, 16, 6, { life: 0.4, size: 0.04, gravity: 10 }); effects.bloodPool(new THREE.Vector3(pos.x, 0, pos.z), 0.9, INK.ORANGE); effects.smoke(pos, up, 2); }
  else { effects.strokeBurst(pos, br.ink, 12, 5, { life: 0.35, size: 0.04 }); effects.smoke(pos, up, 3); }
  audio.smash(pos, br.kind === 'barrel' || br.kind === 'crate' || br.kind === 'cactus' || br.kind === 'crateB' || br.kind === 'totem' || br.kind === 'bamboo');
  if (local && net.active) net.broadcast('brk', { id: br.id });
}
// every ray a gun fires this tick is sent to the others, who draw it as a tracer from the shooter's gun
const shotQueue = [];
ctx.onShot = (end) => { if (net.active && inMatch()) shotQueue.push(+end.x.toFixed(1), +end.y.toFixed(1), +end.z.toFixed(1)); };
const TRACER_THICK = { rifle: 0.02, shotgun: 0.014, sniper: 0.03 };
const _sm = new THREE.Vector3(), _se = new THREE.Vector3();

// ---------------- pickups ----------------
const pickups = []; let pickupId = 1;
const pmat = { ammo: makeInkMaterial({ ink: INK.BLUE }), health: makeInkMaterial({ ink: INK.GREEN }), cap: makeInkMaterial({ ink: INK.BLACK }), shell: makeInkMaterial({ ink: INK.ORANGE }) };
function makePickup(kind) {
  const g = new THREE.Group();
  if (kind === 'ammo') { g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.5, 10), pmat.ammo)); const c = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.16, 8), pmat.cap); c.position.y = 0.33; g.add(c); const l = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.02), pmat.cap); l.position.set(0, 0, 0.24); g.add(l); }
  else if (level.key === 'warzone') {
    const boxG = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.32, 0.36), pmat.shell);
    const cr1 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.04), pmat.health); cr1.position.z = 0.19;
    const cr2 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.04), pmat.health); cr2.position.z = 0.19;
    g.add(boxG, cr1, cr2);
  }
  else { g.add(new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.2, 0.2), pmat.health), new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.6, 0.2), pmat.health)); }
  return g;
}
function spawnPickup(kind, pos, id = null) {
  const m = makePickup(kind); m.position.copy(pos); m.position.y += 0.6; R.scene.add(m);
  const p = { id: id ?? pickupId++, kind, mesh: m, base: m.position.y, t: rand(0, 6), life: 45 }; pickups.push(p);
  if (net.isHost) net.send('pickup', { id: p.id, kind, pos: pos.toArray() });
  return p;
}
function clearPickups() { for (const p of pickups.slice()) removePickup(p); }
function removePickup(p) { R.scene.remove(p.mesh); const i = pickups.indexOf(p); if (i >= 0) pickups.splice(i, 1); }
function collectPickup(p) {
  if (p.kind === 'ammo') { player.addAmmoAll(0.4); player.grenades = Math.min(player.maxGrenades, player.grenades + 1); hud.kill('+MUNITIONS · +GRENADE', 0); } else { player.hp = Math.min(player.maxHp, player.hp + 35); hud.kill(level.key === 'warzone' ? 'MEDIKIT · +35 PV' : '+35 PV', 0); }
  audio.pickup(); effects.strokeBurst(p.mesh.position, p.kind === 'ammo' ? INK.BLUE : INK.GREEN, 12, 4, { life: 0.3 });
}
function updatePickups(dt) {
  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i]; p.t += dt; p.mesh.position.y = p.base + Math.sin(p.t * 2.5) * 0.12; p.mesh.rotation.y += dt * 1.8;
    if (player.alive && p.mesh.position.distanceTo(player.center) < 1.5) {
      collectPickup(p); removePickup(p);
      if (net.active) net.send(net.isHost ? 'taken' : 'take', { id: p.id });
      continue;
    }
    if (!net.active || net.isHost) { p.life -= dt; if (p.life <= 0) { removePickup(p); if (net.isHost) net.send('taken', { id: p.id }); } }
  }
}
let pickupClock = 0;
function updateArenaPickups(dt) {
  if (!net.isHost) return; pickupClock -= dt;
  if (pickupClock <= 0 && pickups.length < 10) { pickupClock = 7; spawnPickup('ammo', choose(level.pickups)); }
}

// ---------------- le brouillon : le tutoriel ----------------
// Une leçon = un intitulé, une chose à réussir, et rien d'autre à l'écran. Les étapes qui se
// valident par un geste ne posent pas de marqueur au sol : il n'y aurait rien à suivre.
const tuto = () => game.mode === 'tuto';
const T = { i: 0, point: null, broken: 0, kills: 0, running: false, base: null, spawned: false };

function lessonOf() { return TUTO[T.i]; }
function showLessonCard() {
  const st = lessonOf();
  game.menu = true; game.state = 'pause'; hud.setGameplayVisible(false); input.exitLock();
  hud.showScreen(`<div class="story-card"><div class="chap">LEÇON ${T.i + 1} / ${TUTO.length}</div>
    <h1>${esc(st.title)}</h1><p>${st.say((a) => hud.key(a))}</p><p>${esc(st.text)}</p>
    <div class="go" id="storyGo">CLIQUE OÙ TU VEUX (ou appuie sur ${hud.key('confirm')}) POUR ESSAYER</div></div>`);
}
function enterLesson(i, card = true) {
  T.i = clamp(i, 0, TUTO.length - 1); const st = lessonOf();
  enemies.clear(); effects.clear(); endFocus();
  enemies.mods.speed = 1; enemies.mods.damage = 1; hud.setModifier(''); hud.setTimer('');
  game.queue = []; game.boss = null; hud.setBoss(null, null);
  T.point = tPoint(st, TUTO_STOPS); T.broken = 0; T.kills = 0; T.running = true; T.spawned = false;
  const sp = tStart(st, TUTO_STOPS);
  player.reset(new THREE.Vector3(sp.x, sp.y, sp.z)); player.hp = player.maxHp;
  player.grenades = player.maxGrenades; player.addAmmoAll(1);
  if (i > 0) localStorage.setItem('doodle_tuto_at', String(i));
  if (card) showLessonCard();
  else { hud.hideScreen(); hud.setGameplayVisible(true); game.menu = false; game.state = 'play'; }
}
function beginTutorial(i = 0) {
  game.mode = 'tuto'; setArena(false); setLevel('tuto', false); resetGame();
  audio.init(); audio.resume(); if (musicWanted && !audio.musicPlaying) audio.musicOn(true);
  game.state = 'play'; enterLesson(i, true);
}
function completeLesson() {
  T.running = false; game.addScore(120, null); audio.waveClear();
  const st = lessonOf();
  if (st.last) { tutorialFinished(); return; }
  hud.message(st.title, 'compris', 1.8);
  setTimeout(() => { if (tuto() && (game.state === 'play' || game.state === 'pause')) enterLesson(T.i + 1, true); }, 1500);
}
function tutorialFinished() {
  tutoDone = true; localStorage.setItem('doodle_tuto', '1'); localStorage.removeItem('doodle_tuto_at');
  game.state = 'over'; game.overT = 0; game.menu = true; input.exitLock(); enemies.clear();
  hud.setGameplayVisible(false); hud.setObjective('', '', '');
  hud.showScreen(`<div class="story-card"><h1>${TUTO_END.title}</h1>${TUTO_END.text.map((t) => `<p>${esc(t)}</p>`).join('')}
    <div class="go">CLIQUE POUR REVENIR AU MENU</div></div>`);
}
function updateTutorial(dt) {
  if (!T.running) return;
  const st = lessonOf(), goal = st.goal;
  // ce que l'étape a le droit de faire apparaître
  if (st.spawn && !T.spawned) {
    T.spawned = true;
    if (st.spawn === 'dummy') {
      // un tireur posé, qui fait mal juste assez pour qu'une parade se sente
      enemies.mods.damage = 0.35;
      const d = level.dummy || { x: 0, y: 2, z: -80 };
      const e = enemies.spawn('grunt', new THREE.Vector3(d.x, d.y, d.z));
      e.hp = e.maxHp = 4000; e.T = { ...e.T, stationary: true };
    } else if (st.spawn === 'wave') {
      for (let k = 0; k < 5; k++) game.queue.push(k < 3 ? 'grunt' : 'rusher');
    }
  }
  if (game.queue.length && enemies.alive < 4) {
    T.spawnT = (T.spawnT || 0) - dt;
    if (T.spawnT <= 0) { T.spawnT = 1.4; const t = game.queue.shift(); enemies.spawn(t, pickSpawn(t)); }
  }
  const snap = { pos: player.body.pos, point: T.point, did: player.did, broken: T.broken, kills: T.kills, weapon: player.weapon.kind };
  hud.setWaveLabel('LEÇON'); hud.setWave(T.i + 1, TUTO.length);
  hud.setObjective('LEÇON ' + (T.i + 1) + ' / ' + TUTO.length, st.title, tGoalProgress(goal, snap));
  if (tGoalDone(goal, snap)) completeLesson();
}

// ---------------- scénario ----------------
// Une seule longue mission qui descend la page. main.js ne connaît pas l'histoire : il tient
// l'instantané de ce qui s'est passé dans l'étape en cours et demande à story.js si ça suffit.
const story = () => game.mode === 'story' || game.mode === 'coop';
let stgT = 0;
const S = { i: 0, point: null, wavesDone: 0, kills: 0, bossDead: false, holdT: 0, pos: null,
            spawnT: 0, batch: 0, bossSpawned: false, bossT: 0, running: false, cardT: 0 };

function stageOf() { return STORY[S.i]; }
function storyCardHTML(stage, kind) {
  const lines = stage.text.map((t) => `<p>${esc(t)}</p>`).join('');
  return `<div class="story-card"><div class="chap">${esc(stage.chapter)}</div><h1>${esc(stage.title)}</h1>${lines}
    <div class="go" id="storyGo">CLIQUE OÙ TU VEUX (ou appuie sur ${hud.key('confirm')}) POUR ${kind === 'retry' ? 'RECOMMENCER' : 'CONTINUER'}</div></div>`;
}
function showStoryCard(kind = 'next') {
  // 'pause' plutôt que 'play' : la boucle ne met à jour le monde que pendant qu'on joue,
  // donc le texte se lit sans que la vague suivante se forme dans le dos du joueur
  game.menu = true; game.state = 'pause'; hud.setGameplayVisible(false);
  hud.showScreen(storyCardHTML(stageOf(), kind)); input.exitLock();
}
// Prépare l'étape : la bonne carte, le joueur à son départ, le point d'objectif résolu.
function enterStage(i, showCard = true) {
  S.i = clamp(i, 0, STORY.length - 1);
  const stage = stageOf();
  setLevel(stage.map, false);
  audio.setTune('district');
  enemies.clear(); effects.clear(); clearPickups(); endFocus();
  enemies.mods.speed = 1; enemies.mods.damage = 1; hud.setModifier('');
  game.queue = []; game.intermission = 0; game.boss = null; hud.setBoss(null, null); hud.setTimer('');
  player.reset(level.playerStart); player.hp = player.maxHp;
  S.point = (stage.goal.kind === 'reach' || stage.goal.kind === 'hold') ? resolvePoint(stage.goal, level) : null;
  S.wavesDone = 0; S.kills = 0; S.bossDead = false; S.holdT = 0; S.spawnT = 2.5;
  S.batch = 0; S.bossSpawned = false; S.bossT = 2.2; S.running = true;
  for (let k = 0; k < 6; k++) spawnPickup(k < 4 ? 'ammo' : 'health', choose(level.pickups));
  if (i > storyReached) { storyReached = i; localStorage.setItem('doodle_story', String(i)); }
  if (showCard) showStoryCard('next');
  else { hud.hideScreen(); hud.setGameplayVisible(true); game.menu = false; }
}
function beginStory(i) {
  game.mode = 'story'; setArena(false); resetGame(); game.state = 'play';
  audio.init(); audio.resume(); if (musicWanted && !audio.musicPlaying) audio.musicOn(true);
  enterStage(i, true);
}
function completeStage() {
  S.running = false; game.addScore(600 + 300 * S.i, null); audio.waveClear();
  const stage = stageOf();
  if (stage.last) { storyFinished(); return; }
  hud.message(stage.title + ' — TERMINÉ', 'la page continue', 2.4);
  setTimeout(() => { if (game.mode === 'story' && (game.state === 'play' || game.state === 'pause')) enterStage(S.i + 1, true); }, 1800);
}
function storyFinished() {
  game.state = 'over'; game.overT = 0; game.menu = true; input.exitLock(); enemies.clear();
  localStorage.setItem('doodle_story', String(STORY.length - 1));
  hud.setGameplayVisible(false); hud.setObjective('', '', '');
  const lines = STORY_END.text.map((t) => `<p>${esc(t)}</p>`).join('');
  hud.showScreen(`<div class="story-card"><h1>${STORY_END.title}</h1>${lines}
    <div class="stats">score <b>${game.score}</b> · <b>${game.kills}</b> éliminations</div>
    <div class="go">CLIQUE POUR REVENIR AU MENU</div></div>`);
}
// La pression : les ennemis ordinaires arrivent en continu, sauf pendant une étape à vagues
// où ils viennent par paquets, et sauf face à un boss où ils se font rares.
function updateStory(dt) {
  if (!S.running) return;
  const stage = stageOf(), goal = stage.goal, pr = stagePressure(stage);
  S.pos = player.body.pos;
  if (goal.kind === 'hold' && S.point) {
    const dx = S.pos.x - S.point.x, dy = S.pos.y - S.point.y, dz = S.pos.z - S.point.z;
    if (dx * dx + dy * dy + dz * dz <= goal.r * goal.r) S.holdT += dt;
  }
  if (goal.kind === 'boss') {
    S.bossT -= dt;
    if (!S.bossSpawned && S.bossT <= 0) {
      S.bossSpawned = true;
      const e = enemies.spawn(goal.type, pickSpawn(goal.type));
      game.boss = e; hud.setBoss(e.T.name, 1); audio.bossRoar(player.center);
      hud.message(e.T.name, 'il arrive', 2.6);
    }
  } else if (goal.kind === 'waves') {
    if (!game.queue.length && enemies.alive === 0) {
      if (S.batch > 0) S.wavesDone++;
      if (S.wavesDone < goal.n) {
        S.batch++; const n = 8 + S.i * 2 + S.batch * 3;
        for (let k = 0; k < n; k++) game.queue.push(storyPick());
        hud.message('VAGUE ' + S.batch, 'tiens bon', 2);
        audio.wave();
      }
    }
    if (game.queue.length && enemies.alive < pr.max) {
      S.spawnT -= dt;
      if (S.spawnT <= 0) { S.spawnT = 0.8; const t = game.queue.shift(); enemies.spawn(t, pickSpawn(t)); }
    }
  }
  // le fond de pression, présent dans toutes les étapes qui ne sont pas des vagues
  if (goal.kind !== 'waves') {
    S.spawnT -= dt;
    if (S.spawnT <= 0 && enemies.alive < pr.max) {
      S.spawnT = rand(pr.every[0], pr.every[1]);
      const t = storyPick(); enemies.spawn(t, pickSpawn(t));
    }
  }
  hud.setWaveLabel('CHAPITRE'); hud.setWave(S.i + 1, enemies.alive + game.queue.length);
  if (coop() && net.isHost) {
    stgT -= dt;
    if (stgT <= 0) { stgT = 0.35; net.broadcast('stg', { i: S.i, prog: goalProgress(goal, S), pt: S.point, left: enemies.alive + game.queue.length }); }
  }
  hud.setObjective(stage.chapter, stage.objective, goalProgress(goal, S));
  if (goalDone(goal, S)) completeStage();
}
// De quoi est faite la pression, selon l'avancée dans l'histoire
function storyPick() {
  const pool = [['grunt', 10], ['rusher', 6]];
  if (S.i >= 1) pool.push(['bomber', 3], ['sniper', 4]);
  if (S.i >= 3) pool.push(['flyer', 4]);
  if (S.i >= 4) pool.push(['heavy', 4]);
  if (S.i >= 5) pool.push(['shield', 4]);
  const total = pool.reduce((a, r) => a + r[1], 0); let r = Math.random() * total;
  for (const c of pool) { r -= c[1]; if (r <= 0) return c[0]; }
  return 'grunt';
}
// Le marqueur d'objectif : un anneau au sol qu'on voit d'où qu'on soit
let objMark = null;
function updateObjectiveMark() {
  if (!objMark) {
    objMark = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.14, 6, 20), makeInkMaterial({ ink: INK.ORANGE }));
    objMark.rotation.x = Math.PI / 2; objMark.visible = false; R.scene.add(objMark);
  }
  const pt = tuto() ? (T.running ? T.point : null) : (story() && S.running ? S.point : null);
  const on = !!pt && game.state === 'play';
  objMark.visible = on;
  if (!on) return;
  objMark.position.set(pt.x, pt.y + 0.6 + Math.sin(game.time * 2) * 0.25, pt.z);
  objMark.rotation.z = game.time * 0.9;
  const g = tuto() ? lessonOf().goal : stageOf().goal;
  objMark.scale.setScalar((g.r && g.r < 20 ? g.r : 6) / 3.2);
}

// ---------------- coop : l'hôte possède les ennemis, les autres les regardent ----------------
// enemies.js sait déjà tout faire — mirror, snapshot, interpolation, killMirror. Il ne manquait
// que le transport. L'hôte annonce chaque apparition, diffuse un instantané dix fois par seconde
// et annonce chaque mort ; un client qui touche un ennemi le signale à l'hôte, qui seul décide.
let esT = 0;
function coopHostSetup() {
  enemies.mirror = false;
  enemies.onSpawn = (e) => { if (coop() && net.isHost) net.broadcast('esp', { i: e.id, t: e.type, p: e.body.pos.toArray().map((v) => +v.toFixed(2)) }); };
  enemies.projectiles.onFire = (pr) => { if (coop() && net.isHost) net.broadcast('epf', { i: pr.id, p: pr.pos.toArray().map((v) => +v.toFixed(2)), v: pr.vel.toArray().map((v) => +v.toFixed(2)), d: pr.dmg, k: pr.ink, t: pr.thick, b: pr.blast }); };
  enemies.onClientHit = null;
}
function coopClientSetup() {
  enemies.mirror = true; enemies.onSpawn = null; enemies.projectiles.onFire = null;
  // je vois le coup partir chez moi, mais c'est l'hôte qui décide de ses effets
  enemies.onClientHit = (e, amount, info) => {
    net.send('ehit', { i: e.id, a: Math.round(amount), part: info.part || 'torso', src: info.source || 'rifle', crit: !!info.crit,
      p: info.point ? info.point.toArray().map((v) => +v.toFixed(2)) : null,
      d: info.dir ? info.dir.toArray().map((v) => +v.toFixed(2)) : null });
  };
}
function coopNetTick(dt) {
  if (!coop() || !net.active) return;
  if (net.isHost) {
    esT -= dt;
    if (esT <= 0) { esT = 0.1; const snap = enemies.snapshot(); if (snap.length) net.sendFast('es', snap); }
  }
}
net.on('esp', (d) => { if (!coop() || net.isHost || !d) return; enemies.spawn(d.t, new THREE.Vector3().fromArray(d.p), d.i); });
net.on('es', (arr) => { if (!coop() || net.isHost || !Array.isArray(arr)) return; enemies.applySnapshot(arr, performance.now() / 1000); });
net.on('ekl', (d) => { if (!coop() || net.isHost || !d) return; enemies.killMirror(d.i, { source: d.src, crit: !!d.crit, dir: d.d || [0, 1, 0], part: d.part || 'torso' }); });
net.on('epf', (d) => {
  if (!coop() || net.isHost || !d) return;
  const pos = new THREE.Vector3().fromArray(d.p), vel = new THREE.Vector3().fromArray(d.v); const sp = vel.length() || 1;
  enemies.projectiles.fire(pos, vel.divideScalar(sp), sp, d.d, null, d.k, d.t, d.b, d.i);
});
// un client m'annonce un impact : je l'applique pour de vrai, l'instantané fera le reste
net.on('ehit', (d, from) => {
  if (!coop() || !net.isHost || !d) return;
  const e = enemies.byId.get(d.i); if (!e || !e.alive) return;
  enemies.damage(e, d.a, { part: d.part, source: d.src, crit: !!d.crit,
    point: d.p ? new THREE.Vector3().fromArray(d.p) : null,
    dir: d.d ? new THREE.Vector3().fromArray(d.d) : null, by: from });
});
// l'étape en cours, pour que tout le monde lise le même objectif
net.on('stg', (d) => {
  if (!coop() || net.isHost || !d) return;
  if (d.i !== S.i || !S.running) { S.i = d.i; S.running = true; if (level.key !== STORY[d.i].map) { setLevel(STORY[d.i].map, false); player.reset(level.playerStart); } }
  S.point = d.pt || null;
  hud.setWaveLabel('CHAPITRE'); hud.setWave(d.i + 1, d.left | 0);
  hud.setObjective(STORY[d.i].chapter, STORY[d.i].objective, d.prog || '');
});

// ---------------- solo waves ----------------
const ROSTER = [
  { t: 'grunt', from: 1, w: 10 }, { t: 'rusher', from: 2, w: 6 }, { t: 'bomber', from: 3, w: 3 },
  { t: 'sniper', from: 3, w: 4 }, { t: 'flyer', from: 4, w: 4 }, { t: 'heavy', from: 5, w: 4 }, { t: 'shield', from: 6, w: 4 },
];
const MODIFIERS = [
  { name: '', apply: () => { enemies.mods.speed = 1; enemies.mods.damage = 1; } },
  { name: 'CAFÉINÉS · ils vont vite', apply: () => { enemies.mods.speed = 1.35; enemies.mods.damage = 0.85; } },
  { name: 'ENCRE ÉPAISSE · ils frappent plus fort', apply: () => { enemies.mods.speed = 0.9; enemies.mods.damage = 1.4; } },
  { name: 'NUÉE · plus nombreux, plus fins', apply: () => { enemies.mods.speed = 1.15; enemies.mods.damage = 0.9; } },
];
const tips = () => [
  `maintiens <b>${hud.key('grapple')}</b> pour te treuiller · retape pour lâcher en plein vol`,
  `bloque avec <b>${hud.key('block')}</b> et une partie de leurs balles leur revient`,
  'les éliminations en l’air rapportent plus · quitte le sol',
  `<b>${hud.key('grenade')}</b> lance une grenade · les caisses t’en redonnent`,
  `réappuie sur <b>${hud.key('jump')}</b> en l’air pour un double saut`,
];
const bossFor = (n) => BOSSES[(Math.floor(n / 5) - 1) % BOSSES.length];
const enemyName = (t) => ({ boss: 'LE GRIBOUILLEUR', eraser: 'LA GOMME', inkblot: 'LA TACHE', dragon: 'LE DRAGON' })[t] || t.toUpperCase();
function startWave(n) {
  game.wave = n; game.queue = []; game.spawnT = 2; game.intermission = 0; game.boss = null; hud.setBoss(null, null);
  const boss = n > 0 && n % 5 === 0;
  const allowed = boss || n < 4 ? 1 : n < 6 ? 3 : MODIFIERS.length; const mod = MODIFIERS[Math.floor(Math.random() * allowed)];
  mod.apply(); enemies.mods.damage = 1 + (n - 1) * 0.04; hud.setModifier(mod.name);
  const swarm = mod.name.startsWith('NUÉE');
  // the crowd on screen and the wave size both keep growing with the wave number
  game.maxAlive = Math.min(4 + Math.floor(n * 0.9) + (swarm ? 3 : 0), (swarm ? 22 : 18) + Math.floor(n / 3));
  let count = Math.round(Math.min(5 + n * 2.0, 32 + n) * (swarm ? 1.35 : 1));
  if (boss) { count = 7 + n; game.maxAlive += 2 + Math.floor(n / 5); game.queue.push(bossFor(n)); }
  const pool = ROSTER.filter((r) => n >= r.from).map((r) => ({ t: r.t, w: r.w * Math.min(1, 0.3 + 0.25 * (n - r.from)) }));
  const total = pool.reduce((a, r) => a + r.w, 0);
  for (let i = 0; i < count; i++) { let r = Math.random() * total, t = pool[0].t; for (const c of pool) { r -= c.w; if (r <= 0) { t = c.t; break; } } game.queue.push(t); }
  if (boss) { hud.message('VAGUE ' + n, enemyName(bossFor(n)) + ' ARRIVE', 3); audio.bossRoar(player.center); }
  else hud.message('VAGUE ' + n, n === 1 ? 'ils rampent hors de la page' : mod.name || choose(['encre plus fort', 'continue de gribouiller', 'quitte le sol', 'balance-toi', 'renvoie-leur leurs balles']), 2.6);
  audio.wave();
  if (n <= tips().length) hud.tip(tips()[n - 1], 7);
  player.grenades = Math.min(player.maxGrenades, player.grenades + 1);
  for (let i = 0; i < 7; i++) spawnPickup(i < 5 ? 'ammo' : 'health', choose(level.pickups));
  if (n >= 5 && n % 5 === 0 && n > checkpoint) { checkpoint = n; localStorage.setItem('doodle_checkpoint', String(n)); hud.kill('POINT DE REPRISE · VAGUE ' + n, 0); }
}
function pickSpawn(type) {
  const spots = type === 'sniper' ? level.snipers : level.spawns; const pp = player.body.pos;
  if (type === 'flyer') { const a = Math.random() * Math.PI * 2, r = 22 + Math.random() * 10; return new THREE.Vector3(clamp(pp.x + Math.cos(a) * r, level.bounds.minX + 4, level.bounds.maxX - 4), pp.y + 12 + Math.random() * 6, clamp(pp.z + Math.sin(a) * r, level.bounds.minZ + 4, level.bounds.maxZ - 4)); }
  if (BOSSES.includes(type)) {
    const fits = (sp) => !world.overlapsAABB({ x: sp.x - 1.1, y: sp.y + 0.1, z: sp.z - 1.1 }, { x: sp.x + 1.1, y: sp.y + 5.2, z: sp.z + 1.1 });
    const open = spots.filter((sp) => fits(sp)); const far = open.filter((sp) => sp.distanceTo(pp) > 20);
    if (far.length) return choose(far).clone(); if (open.length) return choose(open).clone();
    for (let i = 0; i < 200; i++) { const a = Math.random() * Math.PI * 2, r = 22 + Math.random() * 18; const B = level.bounds; const c = new THREE.Vector3(clamp(pp.x + Math.cos(a) * r, B.minX + 4, B.maxX - 4), 0, clamp(pp.z + Math.sin(a) * r, B.minZ + 4, B.maxZ - 4)); c.y = world.groundBelow(c.x, 30, c.z, 40); if (c.y > -3 && fits(c)) return c; }
    return level.playerStart.clone();
  }
  const spawnFar = Math.max(75, Math.min(260, (level.bounds.maxX - level.bounds.minX) * 0.4));
  let cands = spots.filter((s) => { const d = s.distanceTo(pp); return d > 26 && d < spawnFar; });
  if (cands.length < 2) cands = spots.filter((s) => s.distanceTo(pp) > 22);
  const hidden = cands.filter((s) => !world.hasLineOfSight(player.eye, new THREE.Vector3(s.x, s.y + 1.2, s.z)));
  return (choose(hidden.length ? hidden : cands.length ? cands : spots)).clone();
}
function updateWaves(dt) {
  if (game.intermission > 0) {
    game.intermission -= dt; hud.setTimer('vague suivante dans ' + Math.ceil(game.intermission));
    if (game.intermission <= 0) { hud.setTimer(''); startWave(game.wave + 1); }
    return;
  }
  if (game.queue.length && enemies.alive < game.maxAlive) {
    game.spawnT -= dt;
    if (game.spawnT <= 0) {
      game.spawnT = Math.max(0.7, 2.9 - game.wave * 0.13); const t = game.queue.shift(); const e = enemies.spawn(t, pickSpawn(t));
      if (e.T.boss) { const mul = 1 + 0.35 * Math.floor((game.wave - 5) / 15); e.hp = e.maxHp = Math.round(e.T.hp * mul); }
    }
  }
  if (!game.queue.length && enemies.alive === 0) {
    game.intermission = 8; hud.message('VAGUE ' + game.wave + ' TERMINÉE', 'reprends ton souffle · +' + 200 * game.wave, 2.5);
    game.addScore(200 * game.wave, null); audio.waveClear(); player.hp = Math.min(player.maxHp, player.hp + 40);
  }
  hud.setWave(game.wave, enemies.alive + game.queue.length);
}
enemies.onKill = (e, info, over) => {
  game.kills++; game.combo++; game.comboT = 3.5;
  const dist = player.eye.distanceTo(e.center);
  medals.recordKill({ ...info, dist }, e);
  killstreaks.recordKill();
  let label = e.T.name, pts = e.T.score;
  if (info.crit) { label = 'TÊTE'; pts += 60; }
  if (info.source === 'katana') { label = over ? 'TRANCHÉ' : 'FAUCHÉ'; pts += 50; }
  if (info.source === 'focus') { label = 'EXÉCUTÉ'; pts += 150; }
  if (info.source === 'katana' || info.source === 'focus') { game.katanaStreak++; player.weapons[player.katanaIndex].addBlood(0.42); if (game.katanaStreak >= KATANA_CHARGE_KILLS) enterFocus(); }
  else if (info.source !== 'blast') game.katanaStreak = 0;
  if (info.source === 'deflect') { label = 'RETOUR EXPÉDITEUR'; pts += 120; }
  if (info.source === 'fall') label = 'TOMBÉ DE LA PAGE';
  else if (!player.body.onGround && info.source !== 'deflect') { label += ' · EN VOL'; pts += 40; }
  game.addScore(pts, label); audio.kill(!!info.crit || e.T.boss);
  if (armor && Math.random() < 0.65) armor.addReserves(1);
  if (story() && S.running) { S.kills++; if (e.T.boss) S.bossDead = true; }
  if (tuto() && T.running) T.kills++;
  if (coop() && net.isHost) net.broadcast('ekl', { i: e.id, src: info.source || 'rifle', crit: !!info.crit, part: info.part || 'torso',
    d: (info.dir || new THREE.Vector3(0, 1, 0)).toArray().map((v) => +v.toFixed(2)) });
  if (hasPerk('scavenger')) {
    spawnPickup('ammo', e.body.pos);
    if (Math.random() < 0.5) spawnPickup('health', e.body.pos);
  } else {
    const r = Math.random(); if (r < 0.5) spawnPickup('ammo', e.body.pos); else if (r < 0.62) spawnPickup('health', e.body.pos);
  }
};
enemies.onBoss = (e) => { if (!e.alive) { hud.setBoss(null, null); game.boss = null; } else { game.boss = e; hud.setBoss(e.T.name, e.hp / e.maxHp); } };
player.onThrow = (d) => { if (net.active) net.broadcast('nade', d); };
player.onBolt = (d) => { if (net.active) net.broadcast('bolt', d); };
player.onYank = (d) => { if (net.active && d && d.id) net.sendTo(d.id, 'yank', { from: d.from }); };

// ---------------- focus slash (solo only) ----------------
const FOCUS_TIME = 2.6, FOCUS_SCALE = 0.26, FOCUS_RANGE = 24, FOCUS_MAX_CHAIN = 2, FOCUS_ARM = 0.18, DASH_SPEED = 46, KATANA_CHARGE_KILLS = 3;
const _fv = new THREE.Vector3();
function focusCandidate() {
  let best = null, bestScore = -1;
  for (const e of enemies.enemies) {
    if (!e.alive || e.state === 'spawn') continue;
    _fv.subVectors(e.center, player.eye); const d = _fv.length(); if (d > FOCUS_RANGE || d < 0.5) continue;
    const aim = _fv.divideScalar(d).dot(player.forward); if (aim < 0.4) continue;
    if (!world.hasLineOfSight(player.eye, e.center)) continue;
    const score = aim * 3 - d / FOCUS_RANGE; if (score > bestScore) { bestScore = score; best = e; }
  }
  return best;
}
function enterFocus() {
  if (netGame() || game.focus.chain >= FOCUS_MAX_CHAIN || !focusCandidate()) return;
  const fresh = !game.focus.active;
  game.focus.active = true; game.focus.t = FOCUS_TIME; game.focus.chain++; game.focus.arm = FOCUS_ARM; game.focus.ready = false;
  if (fresh) { audio.focusIn(); hud.tip(`<b>FRAPPE PRÊTE</b> · maintiens ${hud.key('focus')} pour foncer`, 2.2); }
}
function endFocus() { if (!game.focus.active && !game.focus.dash) return; game.focus.active = false; game.focus.target = null; game.focus.chain = 0; game.focus.dash = null; game.katanaStreak = 0; player.dashLock = false; hud.setFocusMark(null); }
function startFocusDash(target) { game.focus.dash = { target, t: 0, trail: player.center.clone(), lastTrail: 0 }; player.dashLock = true; player.body.vel.set(0, 0, 0); audio.dash(); player.kickFov(5); input.rumble(0.5, 0.4, 120); hud.setFocusMark(null); }
function marchBody(b, nx, nz, dist) {
  let moved = 0;
  for (let step = Math.min(0.22, dist); moved + 1e-4 < dist;) { const s2 = Math.min(step, dist - moved); b.pos.x += nx * s2; b.pos.z += nz * s2; if (world.overlapsBody(b)) { b.pos.y += 0.65; if (world.overlapsBody(b)) { b.pos.y -= 0.65; b.pos.x -= nx * s2; b.pos.z -= nz * s2; return moved; } } moved += s2; }
  return moved;
}
function updateFocusDash(dt) {
  const d = game.focus.dash; if (!d) return true;
  const target = d.target; d.t += dt;
  if (!target.alive || d.t > 1.2) { endDash(false); return true; }
  const b = player.body; const dx = target.body.pos.x - b.pos.x, dz = target.body.pos.z - b.pos.z; const flat = Math.hypot(dx, dz); const nx = dx / (flat || 1), nz = dz / (flat || 1);
  player.yaw = Math.atan2(-dx, -dz); _fv.subVectors(target.center, player.eye); player.pitch = clamp(Math.atan2(_fv.y, Math.hypot(_fv.x, _fv.z)), -1.2, 1.2);
  const want = Math.max(0, flat - 1.1); const moved = marchBody(b, nx, nz, Math.min(DASH_SPEED * dt, want));
  const aimY = target.body.pos.y + (target.T.flying ? 0.2 : 0); const dy = aimY - b.pos.y;
  if (Math.abs(dy) > 0.05) { const y = b.pos.y; b.pos.y += clamp(dy, -DASH_SPEED * dt, DASH_SPEED * dt); if (world.overlapsBody(b)) { b.pos.y = y; d.stuckY = (d.stuckY || 0) + dt; } else d.stuckY = 0; }
  d.lastTrail += dt; if (d.lastTrail > 0.02) { d.lastTrail = 0; effects.tracer(d.trail, player.center, INK.BLUE, 0.045, 0.28); d.trail.copy(player.center); effects.strokeBurst(player.center, INK.BLUE, 2, 5, { life: 0.22, size: 0.03 }); }
  const reach = Math.hypot(flat, Math.max(0, Math.abs(dy) - 0.6));
  if (reach <= 1.5) { focusExecute(target); return true; }
  if (moved < 1e-4 && want > 0.05 && (d.stuckY || 0) > 0.08) { endDash(true); return true; }
  return false;
}
function endDash(blocked) { player.dashLock = false; game.focus.dash = null; player.body.vel.set(0, 0, 0); if (blocked) { player.weapons[player.katanaIndex].startSlash(player._weaponState(false, false, 0)); audio.katanaSwing(); hud.tip('bloqué · le dash n’est pas allé au bout', 1.2); } }
function focusExecute(target) {
  player.dashLock = false; game.focus.dash = null; player.body.vel.set(0, 0, 0);
  player.weapons[player.katanaIndex].startSlash(player._weaponState(false, false, 0));
  _fv.subVectors(target.center, player.eye); const dir = _fv.clone().normalize(); const chainBefore = game.focus.chain;
  enemies.damage(target, 100000, { point: target.center.clone(), dir, part: 'head', source: 'focus', crit: true });
  audio.focusSlash(); game.hitstop(0.1, 0.08); effects.shakeAmt += 0.35; input.rumble(0.9, 0.7, 140); player.kickFov(6); player.hp = Math.min(player.maxHp, player.hp + 6);
  if (game.focus.chain === chainBefore) game.focus.t = Math.min(game.focus.t, 0.35);
  game.focus.target = null; hud.setFocusMark(null);
}
function updateFocus(dt) {
  const f = game.focus; if (!f.active) return;
  if (f.dash) { updateFocusDash(dt); return; }
  f.t -= dt; f.arm -= dt; if (f.t <= 0 || !player.alive) { endFocus(); return; }
  const combo = (input.down('aim') && input.down('fire')) || input.down('dash'); if (!combo) f.ready = true;
  const target = focusCandidate(); f.target = target;
  if (!target) { hud.setFocusMark(null); return; }
  _fv.copy(target.center).project(R.camera);
  if (_fv.z < 1) hud.setFocusMark((_fv.x * 0.5 + 0.5) * window.innerWidth, (-_fv.y * 0.5 + 0.5) * window.innerHeight); else hud.setFocusMark(null);
  if (combo && f.ready && f.arm <= 0) { input.consume('fire'); startFocusDash(target); }
}

// ---------------- free for all: spawning, death, scoring ----------------
const HOW = { rifle: 'rifle', shotgun: 'shotgun', sniper: 'sniper', katana: 'katana', grenade: 'grenade', deflect: 'their own bullet' };
const howWord = (src) => HOW[src] || null;
const spawnSpots = () => (level.arenaSpawns && level.arenaSpawns.length ? level.arenaSpawns : level.spawns);
function arenaSpawn() {
  const spots = spawnSpots(); const others = [...remote.values()].filter((r) => r.alive && r.root && r.root.visible);
  const scored = spots.map((s) => ({ s, d: others.reduce((a, r) => Math.min(a, r.body.pos.distanceTo(s)), 999) }));
  scored.sort((a, b) => b.d - a.d);
  return choose(scored.slice(0, Math.min(3, scored.length))).s.clone();
}
// a spot for a late joiner: the one farthest from everybody already in the match
function farthestSpawnIndex() {
  const spots = spawnSpots(); const bodies = [player, ...remote.values()].filter((r) => r.alive); let best = 0, bd = -1;
  spots.forEach((s, i) => { const d = bodies.reduce((a, r) => Math.min(a, r.body.pos.distanceTo(s)), 999); if (d > bd) { bd = d; best = i; } });
  return best;
}
function onLocalDeath() {
  medals.reset();
  killstreaks.resetOnDeath();
  if (!netGame()) { game.state = 'dying'; game.deathT = 0; return; }
  const killer = player.lastHitBy || null; const h = player.lastHit || {};
  const dir = h.from ? player.center.clone().sub(new THREE.Vector3().fromArray(h.from)).normalize().toArray().map((v) => +v.toFixed(2)) : null;
  const how = killer ? howWord(h.src) : null;
  net.broadcast('pdead', { killer, dir, over: !!(h.crit || h.amount >= 90 || h.src === 'katana'), how, crit: !!h.crit });
  if (net.isHost) tallyDeath(net.id, killer);
  game.respawnT = RESPAWN; game.state = 'dying'; game.deathT = 0;
  const kn = killer && scores.get(killer) ? scores.get(killer).name : null;
  hud.kill(kn ? 'gommé par ' + kn + (how ? ' · ' + how + (h.crit ? ' en pleine tête' : '') : '') : 'gommé', 0);
}
function respawnLocal() {
  if (smoke) smoke.reset();
  player.reset(arenaSpawn()); player.name = myName; player.lastHitBy = null; player.lastHit = null; game.state = 'play'; player.shieldT = 2; hud.tip('protection à l’apparition · 2 s', 1.6);
  effects.strokeBurst(player.center, INK.BLUE, 24, 6, { life: 0.5, size: 0.03 }); audio.spawn(player.center);
}
function tallyDeath(victim, killer) {
  const v = scores.get(victim); if (v) v.deaths++;
  if (killer && killer !== victim) { const k = scores.get(killer); if (k) k.kills++; }
  sendScores(); checkWin();
}
function sendScores() { const rows = [...scores.entries()].map(([id, s]) => ({ id, ...s })); net.send('score', rows); applyScores(rows); }
function applyScores(rows) { scores.clear(); for (const r of rows) scores.set(r.id, { name: r.name, kills: r.kills, deaths: r.deaths }); refreshScoreHud(); }
function sortedScores() { return [...scores.entries()].sort((a, b) => b[1].kills - a[1].kills || a[1].deaths - b[1].deaths); }
function refreshScoreHud() {
  if (!online()) return;
  const rows = sortedScores(); const top = rows.slice(0, 3); const myIdx = rows.findIndex(([id]) => id === net.id);
  if (myIdx >= 3) top.push(rows[myIdx]);
  hud.setPvpScore(top.map(([id, sc]) => `<div class="row${id === net.id ? ' me' : ''}"><span class="rank">${rows.findIndex(([x]) => x === id) + 1}.</span><span>${esc(sc.name)}${id === net.id ? ' (you)' : ''}</span><b>${sc.kills}</b></div>`).join('') + `<div class="target">first to ${FFA_TARGET}</div>`);
  hud.setModifier('');
  if (!hud.el.board.hidden) hud.setBoard(boardHTML());
}
function boardHTML(title = 'CHACUN POUR SOI') {
  const rows = sortedScores();
  return `<h3>${title}</h3>${rows.map(([id, s]) => `<div class="${id === net.id ? 'me' : ''}"><span>${s.name}${id === net.id ? ' (you)' : ''}</span><span>${s.kills} kills · ${s.deaths} deaths</span></div>`).join('')}<div class="foot">first to ${FFA_TARGET} · ${mmss(matchLeft)} left · lobby ${String(net.aliasCode || net.code || '').replace(/-\d+$/, '')}</div>`;
}
function checkWin() {
  if (!net.isHost || !online() || game.over) return;
  let winner = null;
  for (const [id, s] of scores) if (s.kills >= FFA_TARGET) winner = { id, name: s.name };
  if (winner) { net.send('end', winner); endMatch(winner); }
}
function endMatch(winner) {
  game.over = winner; game.overT = 0; game.state = 'over'; endFocus(); input.exitLock(); hud.setBoard(null);
  const title = winner.id === net.id ? 'GAGNÉ' : (winner.name || 'quelqu’un') + ' GAGNE';
  hud.setGameplayVisible(false); hud.showScreen(`<h1>${title}</h1><div class="scoreboard">${sortedScores().map(([id, s]) => `<div class="${id === net.id ? 'me' : ''}"><span>${s.name}</span><span>${s.kills} K · ${s.deaths} D</span></div>`).join('')}</div><div class="go" id="overGo">retour au salon dans un instant…</div>`);
}

// ---------------- networking ----------------
function addRemote(id, name) {
  if (remote.has(id)) { const r = remote.get(id); r.name = name; return r; }
  const rp = new RemotePlayer(ctx, id, name, 0, INK.RED);
  rp.onDamage = (t, amount, fromPos) => {
    // en coop personne ne se tire dessus, mais l'hôte doit pouvoir transmettre ce qu'un ennemi
    // vient de faire à un coéquipier : c'est lui seul qui simule les ennemis
    if (coop()) { if (net.isHost && t.alive) net.sendTo(t.id, 'pdmg', { amount: Math.round(amount), from: fromPos ? fromPos.toArray().map((v) => +v.toFixed(1)) : null, by: null, src: 'enemy' }); return; }
    if (!ctx.canHurt(t) || !t.alive) return; hud.hitmarker(predictKill(t, amount), false); net.sendTo(t.id, 'pdmg', { amount: Math.round(amount), from: fromPos ? fromPos.toArray().map((v) => +v.toFixed(1)) : null, by: net.id, src: 'grenade' }); };
  remote.set(id, rp); return rp;
}
function removeRemote(id) { const r = remote.get(id); if (r) { r.dispose(); remote.delete(id); } lobby.players.delete(id); scores.delete(id); peerStats.delete(id); net.unlink(id); }
function lobbyRows() { return [...lobby.players.entries()].map(([id, p]) => ({ id, name: p.name, v: p.v || 1 })); }
function broadcastLobby() { lobby.next = pickSuccessor(); net.send('lobby', { players: lobbyRows(), hostId: net.id, isPublic: lobby.isPublic, coop: !!lobby.coop, stage: lobby.stage | 0, map: lobby.map || mapKey, shown: net.aliasCode || net.code, next: lobby.next, gen: lobby.gen || 0 }); renderLobby(); }
// who takes over if this host vanishes: the player best connected to everyone else (most direct
// links open, lowest ping), the earliest joiner on a tie. Everyone hears the choice with the roster.
const peerStats = new Map();
function pickSuccessor() {
  if (!net.isHost) return lobby.next || null;
  const ids = [...lobby.players.keys()].filter((id) => id !== net.id); if (!ids.length) return null;
  const order = lobby.order || ids; const rank = (id) => { const i = order.indexOf(id); return i < 0 ? 999 : i; };
  const key = (id) => { const st = peerStats.get(id) || {}; return { links: st.links ?? -1, rtt: st.rtt ?? 9 }; };
  ids.sort((a, b) => { const A = key(a), B = key(b); return (B.links - A.links) || (A.rtt - B.rtt) || (rank(a) - rank(b)); });
  return ids[0];
}
net.on('stat', (d, from) => { if (net.isHost && d) peerStats.set(from, { links: Number(d.links) || 0, rtt: typeof d.rtt === 'number' ? d.rtt : null }); });
const inMatch = () => ['play', 'dying', 'over'].includes(game.state);
net.onPeerLeave = (id) => { const nm = (lobby.players.get(id) || {}).name; removeRemote(id); broadcastLobby(); if (inMatch()) { hud.kill((nm || 'quelqu’un') + ' est parti', 0); sendScores(); } };
net.onDisconnect = () => { if (lobby.order && lobby.order.some((id) => id !== lobby.hostId)) migrateHost(); else leaveOnline('l’hôte a quitté le salon'); };
// ---- host transfer: when the host goes, the earliest-joined player left takes over on a generation
// code (the old code is slow to free up on the signalling server); everyone else rejoins there
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let migrating = false;
async function migrateHost() { if (migrating) return; migrating = true; try { await _migrateHost(); } finally { migrating = false; } }
async function _migrateHost() {
  const oldHost = lobby.hostId, myId = net.id; const gen = (lobby.gen || 0) + 1; const token = lobby.token || net.token || null;
  const base = (lobby.code || net.code || '').replace(/-\d+$/, '');
  const alive = (lobby.order || []).filter((id) => id !== oldHost && lobby.players.has(id));
  // the host's own pick goes first, then everyone in joining order; each waits their turn to take over,
  // so if the first choice has gone too the next one steps up instead of everybody giving up
  const cands = [lobby.next, ...alive].filter((id, i, a) => id && id !== oldHost && lobby.players.has(id) && a.indexOf(id) === i);
  const myRank = cands.indexOf(myId); if (!cands.length || !base || myRank < 0) { leaveOnline('l’hôte a quitté le salon'); return; }
  const wasInMatch = inMatch();
  if (oldHost) { const r = remote.get(oldHost); if (r) r.dispose(); remote.delete(oldHost); lobby.players.delete(oldHost); scores.delete(oldHost); }
  const started = performance.now(); let msgT = 0;
  const say = () => { if (performance.now() - msgT < 2500) return; msgT = performance.now(); hud.message('HÔTE PARTI', myRank === 0 ? 'tu es hôte maintenant · tiens bon' : 'connexion au nouvel hôte · ça ne prend que quelques secondes', 3); };
  const deadline = started + 45000; let hosting = false, joined = false, hostTried = false;
  while (!hosting && !joined && performance.now() < deadline) {
    say();
    if (!hostTried && performance.now() - started >= myRank * 7000) {
      hostTried = true;
      try { const r = await net.hostGen(base, gen, token, lobby.isPublic); lobby.gen = r.gen; hosting = true; break; } catch (e) { /* someone else took over, or signalling is down: keep looking for them */ }
    }
    try { await net.join(base, { name: myName, prev: myId }, { token, gens: [gen, gen + 1, gen + 2, gen + 3, gen + 4, gen + 5], timeout: 6000 }); joined = true; }
    catch (e) { await sleep(900); }
  }
  if (hosting) {
    const mine = lobby.players.get(myId) || { name: myName }; mine.v = PROTO; lobby.players.delete(myId); lobby.players.set(net.id, mine);
    const ms = scores.get(myId); scores.delete(myId); if (ms) scores.set(net.id, ms);
    lobby.hostId = net.id; lobby.code = net.code; lobby.token = net.token; lobby.order = [net.id, ...alive.filter((id) => id !== myId)]; lobby.next = null; peerStats.clear(); net.accepting = true; game.clockStarted = clockRunning || matchLeft < FFA_TIME;
    net.onAlias = () => { broadcastLobby(); hud.kill('code du salon ' + base + ' est de retour', 0); }; net.claimAlias(base);
    hud.message('TU ES L’HÔTE MAINTENANT', 'les autres reviennent', 2.5);
    if (game.state === 'over') { /* the results stay up; the host timer now runs here */ } else if (wasInMatch) { if (game.state !== 'play' && game.state !== 'dying') game.state = 'play'; refreshScoreHud(); } else { game.state = 'lobby'; screen = 'lobby'; showStart(); }
    broadcastLobby(); return;
  }
  if (!joined) { leaveOnline('lost the match when the host left'); return; }
  lobby.code = net.code; lobby.token = net.token; hud.message('DE RETOUR', 'connecté au nouvel hôte', 1.6); if (!wasInMatch) { game.state = 'lobby'; screen = 'lobby'; showStart(); }
}
net.on('refused', (d) => leaveOnline(d.reason));
net.hostName = myName;
net.onPeerJoin = (from, meta) => {
  const name = String(meta && meta.name || 'doodle').slice(0, 14);
  if (meta && meta.prev && meta.prev !== from) { const sc = scores.get(meta.prev); if (sc) { scores.delete(meta.prev); scores.set(from, sc); } const r = remote.get(meta.prev); if (r) r.dispose(); remote.delete(meta.prev); lobby.players.delete(meta.prev); if (lobby.order) lobby.order = lobby.order.filter((id) => id !== meta.prev); }
  lobby.players.set(from, { name, v: meta && meta.v || 1 }); addRemote(from, name); broadcastLobby();
  if (game.state === 'play' || game.state === 'dying') { if (!scores.has(from)) scores.set(from, { name, kills: 0, deaths: 0 }); net.sendTo(from, 'start', { late: true, spawn: farthestSpawnIndex(), map: lobby.map || mapKey, broken: level.breakables.filter((b) => !b.alive).map((b) => b.id), props: props.state() }); sendScores(); hud.kill(name + ' joined', 0); }
};
net.on('lobby', (d) => {
  lobby.hostId = d.hostId; lobby.isPublic = !!d.isPublic; lobby.code = net.code; lobby.shown = d.shown || net.code; if (d.map) lobby.map = knownMap(d.map); lobby.order = d.players.map((p) => p.id); lobby.players.clear();
  lobby.next = d.next || null; if (d.gen != null) lobby.gen = d.gen; lobby.token = net.token;
  lobby.coop = !!d.coop; lobby.stage = d.stage | 0;
  for (const p of d.players) lobby.players.set(p.id, { name: p.name, v: p.v || 1 });
  // direct links to everyone on the new game; the old game's players are reached through the host
  net.setRoster(lobby.order, d.players.filter((p) => !(p.v >= 2)).map((p) => p.id));
  for (const p of d.players) if (p.id !== net.id) addRemote(p.id, p.name);
  for (const id of [...remote.keys()]) if (!lobby.players.has(id)) removeRemote(id);
  if (inMatch()) { for (const p of d.players) if (!scores.has(p.id)) scores.set(p.id, { name: p.name, kills: 0, deaths: 0 }); refreshScoreHud(); }
  renderLobby();
});
net.on('leave', (d) => { const nm = (lobby.players.get(d.id) || {}).name; removeRemote(d.id); if (inMatch()) hud.kill((nm || 'quelqu’un') + ' est parti', 0); renderLobby(); });
net.on('start', (d) => { if (net.isHost) return; if (d.coop) { startCoop(!!d.late, d.stage | 0); return; } if (d.map) lobby.map = knownMap(d.map); startMatch(!!d.late, d.spawns ? d.spawns[net.id] : d.spawn); if (d.broken) for (const id of d.broken) { const br = level.breakables[id]; if (br) breakProp(br, null, false, true); } if (d.props) props.applyState(d.props); });
net.on('pk', (d) => props.applyKick(d)); net.on('pr', (d) => props.applyRest(d));
// Anyone can start. A request that reaches the host on its results screen ends the results early;
// one that arrives mid-match deals the asker in if they are not playing (their snapshots would show);
// every request is answered, so the asker never sits on "asking the host" for good.
net.on('startreq', (d, from) => {
  if (!net.isHost) return;
  if (game.state === 'lobby') { hostStart(); return; }
  if (game.state === 'over') { net.send('backtolobby', {}); toLobbyScreen(); hostStart(); return; }
  if (game.state === 'play' || game.state === 'dying') {
    const r = remote.get(from);
    if (!r || !r.lastSeen || performance.now() - r.lastSeen > 3000) { if (!scores.has(from)) { const p = lobby.players.get(from); scores.set(from, { name: p ? p.name : 'doodle', kills: 0, deaths: 0 }); } net.sendTo(from, 'start', { late: true, spawn: farthestSpawnIndex(), map: lobby.map || mapKey, broken: level.breakables.filter((b) => !b.alive).map((b) => b.id), props: props.state() }); sendScores(); }
    else net.sendTo(from, 'startack', { why: 'the match is already on' });
    return;
  }
  net.sendTo(from, 'startack', { why: 'the host is busy · try again in a moment' });
});
let startAsk = 0;
net.on('startack', (d) => { startAsk++; if (game.state === 'lobby') setStatus(d && d.why || ''); });
function askToStart() {
  net.send('startreq', {}); setStatus('on demande à l’hôte de lancer…'); const ask = ++startAsk;
  setTimeout(() => { if (ask === startAsk && game.state === 'lobby' && net.active && !net.isHost) setStatus('pas de réponse de l’hôte · réessaie, ou QUITTE et reviens'); }, 6000);
}
net.on('end', (d) => endMatch(d));
net.on('backtolobby', () => { if (!net.isHost) toLobbyScreen(); });
net.on('pickup', (d) => { if (!net.isHost) spawnPickup(d.kind, new THREE.Vector3().fromArray(d.pos), d.id); });
net.on('taken', (d) => { const p = pickups.find((x) => x.id === d.id); if (p) removePickup(p); });
net.on('take', (d) => { if (!net.isHost) return; const p = pickups.find((x) => x.id === d.id); if (p) { removePickup(p); net.send('taken', { id: d.id }); } });
net.on('ps', (d, from) => { const r = remote.get(from); if (r) { r.push(d, performance.now() / 1000); r.lastSeen = performance.now(); } });
net.on('pdmg', (d) => {
  if (!player.alive || game.state !== 'play' || player.shieldT > 0) return; player.lastHitBy = d.by || null; player.lastHit = { from: d.from || null, crit: !!d.crit, amount: d.amount, src: d.src };
  player.takeDamage(d.amount, d.from ? new THREE.Vector3().fromArray(d.from) : null);
});
net.on('pdead', (d, from) => {
  const r = remote.get(from); const vn = r ? r.name : 'quelqu’un'; const kn = d.killer && scores.get(d.killer) ? scores.get(d.killer).name : null;
  if (r) { r.ragdoll(d.dir ? new THREE.Vector3().fromArray(d.dir) : null, !!d.over); audio.enemyDie(r.center); }
  const how = d.how ? ' · ' + d.how + (d.crit ? ' en pleine tête' : '') : '';
  if (d.killer === net.id) { game.kills++; game.addScore(100, 'GOMMÉ ' + vn + how); if (armor) armor.addReserves(1); const pt = predicted.get(from); predicted.delete(from); if (!pt || performance.now() - pt > 2500) audio.kill(true); if (d.how === 'katana') player.weapons[player.katanaIndex].addBlood(0.35); }
  else hud.kill(kn ? kn + ' a gommé ' + vn + how : vn + ' est tombé de la page', 0);
  if (net.isHost) tallyDeath(from, d.killer);
});
net.on('nade', (d) => player.throwGrenade(d));
// someone else's bolt: drawn on my screen, but their client is the one that scored the hit
net.on('bolt', (d) => { if (d && d.p && d.d) player.bolts.spawn(new THREE.Vector3().fromArray(d.p), new THREE.Vector3().fromArray(d.d), { mine: false }); });
net.on('brk', (d) => { const br = level.breakables[d.id]; if (br) breakProp(br, null, false); });
net.on('parry', (d) => { audio.shieldHit(player.center); input.rumble(0.35, 0.3, 60); effects.strokeBurst(player.eye.clone().addScaledVector(player.forward, 0.5), INK.ORANGE, 8, 5, { life: 0.2, size: 0.03 }); hud.kill(d.ret ? 'RETOUR EXPÉDITEUR' : 'DÉVIÉ', d.ret ? 25 : 0); });
net.on('shots', (d, from) => {
  const r = remote.get(from); if (!r || !r.root || !r.alive) return;
  _sm.set(r.body.pos.x + r.right.x * 0.3 + r.forward.x * 0.8, r.body.pos.y + 1.35 + r.forward.y * 0.8, r.body.pos.z + r.right.z * 0.3 + r.forward.z * 0.8);
  const th = TRACER_THICK[d.k] || 0.02; const e = d.e || [];
  for (let i = 0; i + 2 < e.length; i += 3) { _se.set(e[i], e[i + 1], e[i + 2]); effects.tracer(_sm, _se, INK.BLUE, th, 0.06); }
  r.flash(); audio.remoteShot(d.k, _sm);
});
// the hook caught me: my own client is the one that moves my body, so the pull is applied here
net.on('yank', (d) => {
  if (!player.alive || !d || !d.from) return;
  const src = new THREE.Vector3().fromArray(d.from);
  const dir = src.clone().sub(player.center); const dist = dir.length(); if (dist < 0.01) return; dir.divideScalar(dist);
  player.detachGrapple(false);
  player.body.vel.copy(dir).multiplyScalar(clamp(dist * 1.5, 9, 24)); player.body.vel.y = clamp(dist * 0.45, 4, 8); player.body.onGround = false;
  effects.strokeBurst(player.center, INK.ORANGE, 12, 5, { life: 0.28, size: 0.035 });
  audio.grappleHit(); input.rumble(0.7, 0.5, 130); hud.tip('tu es au bout de sa corde', 1.1);
});
net.on('cut', () => { if (player.grapple.state !== 'idle') { player.detachGrapple(false); effects.strokeBurst(player.center, INK.ORANGE, 8, 4, { life: 0.25, size: 0.03 }); hud.tip('ta corde a été coupée', 1.3); input.rumble(0.5, 0.3, 80); } });
net.on('score', (rows) => { if (!net.isHost) applyScores(rows); });
net.on('fell', (d, from) => { if (!net.isHost) return; const sc = scores.get(from); if (sc) { sc.kills = Math.max(0, sc.kills - 1); sendScores(); net.send('feed', { text: sc.name + ' est tombé de la page · -1' }); hud.kill(sc.name + ' est tombé de la page · -1', 0); } });
net.on('feed', (d) => hud.kill(String(d.text || ''), 0));
player.onFall = () => {
  if (!online() || !inMatch()) return;
  hud.kill('tombé de la page · -1 élimination', 0);
  if (net.isHost) { const sc = scores.get(net.id); if (sc) { sc.kills = Math.max(0, sc.kills - 1); sendScores(); net.send('feed', { text: sc.name + ' est tombé de la page · -1' }); } }
  else net.send('fell', {});
};
net.on('clock', (d) => { if (!net.isHost) { matchLeft = d.left; clockRunning = !!d.on; } });

// ---- idle players: a warning, then out; a lobby with nobody active in it shuts down ----
const IDLE_FLAG = 30, IDLE_MATCH = 150, IDLE_LOBBY = 300, IDLE_WARN = 20;
let idleWarned = false, idleCheckT = 0;
function idleUpdate(dt) {
  if (!net.active) { idleWarned = false; return; }
  idleCheckT -= dt; if (idleCheckT > 0) return; idleCheckT = 1;
  const limit = inMatch() ? IDLE_MATCH : IDLE_LOBBY; const idle = input.idleSeconds;
  const othersActive = [...remote.values()].some((r) => !r.idle);
  // a host that still has active players stays; kicking it would end their match
  const canDrop = !net.isHost || !othersActive;
  if (idle > limit - IDLE_WARN && !idleWarned && canDrop) { idleWarned = true; hud.message('TOUJOURS LÀ ?', 'bouge ou tu seras exclu pour inactivité', 3); audio.empty(); }
  if (idle <= limit - IDLE_WARN) idleWarned = false;
  if (idle > limit && canDrop) { const back = net.isHost ? null : String(net.aliasCode || net.code || '').replace(/-\d+$/, ''); leaveOnline(net.isHost ? 'salon fermé : tout le monde était inactif' : 'kicked for inactivity'); lobby.rejoinCode = back; if (back) showStart(); return; }
  // the host also clears out a client that has sat idle past the limit, in case its tab cannot do it itself
  if (net.isHost) for (const [id, r] of remote) if (r.idle && r.idleSince && performance.now() / 1000 - r.idleSince > limit - IDLE_FLAG + 15) { net.sendTo(id, 'kick', { reason: 'exclu pour inactivity' }); const c = net.conns.get(id); setTimeout(() => { try { c && c.close(); } catch (e) { /* ignore */ } }, 500); }
}
net.on('kick', (d) => { const back = String(net.aliasCode || net.code || '').replace(/-\d+$/, ''); leaveOnline(d && d.reason || 'kicked'); lobby.rejoinCode = back; if (back) showStart(); });
let psT = 0, statT = 0, lobbyT = 0;
function netUpdate(dt) {
  idleUpdate(dt);
  if (!net.active) return; const now = performance.now() / 1000;
  for (const r of remote.values()) r.update(dt, now);
  // a connection that died without saying so leaves a figure standing around: drop anyone silent too long
  if (inMatch() && !migrating) for (const [id, r] of remote) { if (r.lastSeen && performance.now() - r.lastSeen > 9000) { if (!net.isHost && id === net.hostId) { net.leave(); migrateHost(); break; } const nm = r.name; removeRemote(id); hud.kill(nm + ' lost connection', 0); if (net.isHost) { const c = net.conns.get(id); if (c) { try { c.close(); } catch (e) { /* ignore */ } net.conns.delete(id); } net.send('leave', { id }); broadcastLobby(); sendScores(); } } }
  // twenty snapshots a second whatever the frame rate, on the lossy lane; tracers ride along
  psT += dt; if (psT >= 0.05 && inMatch()) { psT = 0; net.sendFast('ps', encodeLocal(player, player.weaponIndex, { firing: player.firing, idle: input.idleSeconds > IDLE_FLAG, shield: player.shieldT > 0 })); }
  if (shotQueue.length) net.sendFast('shots', { k: player.weapon.kind, e: shotQueue.splice(0) });
  // every few seconds a client tells the host how well connected it is, and the host repeats the
  // roster (with its stand-in choice) so everyone agrees on who takes over if it goes
  statT += dt; if (statT >= 5) { statT = 0; if (!net.isHost) net.meanRtt().then((rtt) => { if (net.active && !net.isHost) net.send('stat', { rtt, links: net.directCount }); }); }
  if (net.isHost && inMatch()) { lobbyT += dt; if (lobbyT >= 10) { lobbyT = 0; broadcastLobby(); } }
  if (net.isHost && inMatch() && remote.size > 0) game.clockStarted = true;
  const clockOn = inMatch() && !game.over && (net.isHost ? !!game.clockStarted : clockRunning);
  if (inMatch() && !game.over) { if (clockOn) matchLeft = Math.max(0, matchLeft - dt); if (net.isHost) { clockT -= dt; if (clockT <= 0) { clockT = 2; net.send('clock', { left: Math.round(matchLeft), on: clockOn }); } } hud.setTimer(clockOn ? mmss(matchLeft) : 'clock starts when someone joins'); }
  if (net.isHost && clockOn) { game.matchT += dt; if (matchLeft <= 0) { const rows = sortedScores(); const w = rows.length ? { id: rows[0][0], name: rows[0][1].name } : { id: net.id, name: myName }; net.send('end', w); endMatch(w); } }
}
function leaveOnline(reason) {
  net.leave(); for (const id of [...remote.keys()]) removeRemote(id); lobby.players.clear(); scores.clear(); hud.setBoard(null);
  if (game.state !== 'start') { game.state = 'start'; game.mode = 'solo'; setArena(false); resetGame(); hud.setGameplayVisible(false); }
  game.menu = false; lobby.status = reason || ''; screen = 'online'; showStart();
}
// public play alternates the live maps match after match; the host can still pick one in the lobby
const ROTATION = ['warzone-xl', 'warzone', 'district'];
const nextMap = (k) => ROTATION[(ROTATION.indexOf(k) + 1) % ROTATION.length];
async function createLobby(isPublic) {
  setStatus('ouverture d’un salon…');
  try { await net.host({ isPublic }); }
  catch (err) { setStatus(friendlyError(err)); unlockButtons(); return; }
  lobby.isPublic = isPublic; lobby.map = ROTATION[0]; lobby.players.clear(); lobby.players.set(net.id, { name: myName, v: PROTO }); lobby.hostId = net.id; lobby.status = ''; lobby.token = net.token; lobby.gen = 0; lobby.next = null; peerStats.clear();
  game.state = 'lobby'; screen = 'lobby'; showStart();
}
async function joinLobby(code) {
  setStatus('connexion…'); let err = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try { await net.join(code, { name: myName }); err = null; break; }
    catch (e) { err = e; if (attempt || !/no answer|no lobby|timed out|signalling/.test(String(e && e.message))) break; setStatus('toujours pas de réponse · on refrappe à la porte…'); await sleep(1200); }
  }
  if (err) { setStatus(friendlyError(err)); unlockButtons(); return; }
  lobby.isPublic = net.isPublic; lobby.status = ''; game.state = 'lobby'; screen = 'lobby'; showStart();
}
async function quickPlay() {
  // the list on screen already knows which lobbies are up and how full: join the fullest open one
  // straight away; knocking on every slot at once is the fallback, and only then a lobby of your own
  if (listBusy) { setStatus('recherche d’un salon ouvert…'); await new Promise((r) => { const t0 = performance.now(); const iv = setInterval(() => { if (!listBusy || performance.now() - t0 > 7000) { clearInterval(iv); r(); } }, 100); }); }
  const fresh = lobbyList && performance.now() - listAt < 30000 ? lobbyList.filter((l) => !l.full).sort((a, b) => b.players - a.players) : [];
  for (const l of fresh.slice(0, 2)) {
    setStatus(`joining ${l.code}…`);
    try { await net.join(l.code, { name: myName }, { timeout: 9000 }); lobby.isPublic = net.isPublic; lobby.status = ''; game.state = 'lobby'; screen = 'lobby'; showStart(); return; }
    catch (e) { /* gone, full or unreachable: the next one, then a proper look */ }
  }
  try { await net.quickJoin({ name: myName }, setStatus); lobby.isPublic = true; lobby.status = ''; game.state = 'lobby'; screen = 'lobby'; showStart(); return; }
  catch (err) { if (!/no open public/.test(String(err.message))) { setStatus(friendlyError(err)); unlockButtons(); return; } }
  setStatus('aucun salon ouvert · on en ouvre un public pour toi…');
  await createLobby(true);
}
function friendlyError(err) {
  const m = String(err && err.message || err || ''); if (!m) return 'something went wrong';
  if (/networking library/.test(m)) return 'could not load the networking library · check your connection and reload';
  if (/timed out|signalling/.test(m)) return 'could not reach the matchmaking server · check your connection';
  if (/no lobby with that code/.test(m)) return 'no lobby with that code · check it with your friend';
  if (/no answer/.test(m)) return 'found the lobby but could not connect · one of you may be on a network that blocks it';
  if (/full/.test(m)) return 'that lobby is full · try another code';
  if (/leave the lobby/.test(m)) return 'quitte d’abord ton salon';
  return m;
}
function setStatus(t) { lobby.status = t; const el = hud.el.panel.querySelector('#status'); if (el) el.textContent = t; }

// ---------------- screens ----------------
function settingsHTML() {
  return `<div class="settings" id="settings">
    <label>sensibilité de visée <input type="range" id="setSens" min="25" max="250" step="5" value="${settings.sens}"><b id="setSensV">${settings.sens}%</b></label>
    <label>champ de vision (FOV) <input type="range" id="setFov" min="70" max="115" step="1" value="${settings.fov}"><b id="setFovV">${settings.fov}°</b></label>
    <label><input type="checkbox" id="setInv" ${settings.invert ? 'checked' : ''}> inverser l’axe vertical</label>
    <label><input type="checkbox" id="setTrack" ${settings.trackpad ? 'checked' : ''}> mode trackpad <span class="k">Maj vise · double W sprinte</span></label>
    <label><input type="checkbox" id="setMus" ${musicWanted ? 'checked' : ''}> musique <span class="k">(M)</span></label>
  </div>`;
}
function wireSettings() {
  const box = hud.el.panel.querySelector('#settings'); if (!box) return;
  box.addEventListener('click', (e) => e.stopPropagation()); box.addEventListener('keydown', (e) => e.stopPropagation());
  const sens = box.querySelector('#setSens'), out = box.querySelector('#setSensV');
  sens.addEventListener('input', () => { settings.sens = Number(sens.value); out.textContent = settings.sens + '%'; applySettings(); });
  const fovInput = box.querySelector('#setFov'), fovOut = box.querySelector('#setFovV');
  if (fovInput && fovOut) {
    fovInput.addEventListener('input', () => { settings.fov = Number(fovInput.value); fovOut.textContent = settings.fov + '°'; applySettings(); });
  }
  box.querySelector('#setInv').addEventListener('change', (e) => { settings.invert = e.target.checked; applySettings(); });
  box.querySelector('#setTrack').addEventListener('change', (e) => { settings.trackpad = e.target.checked; applySettings(); hud.setWeapon(player.weapon.name, player.weapon.hint); });
  box.querySelector('#setMus').addEventListener('change', (e) => { musicWanted = e.target.checked; localStorage.setItem('doodle_music', musicWanted ? '1' : '0'); audio.musicOn(musicWanted); });
}
function wireName(box) {
  const nb = box.querySelector('#setName'); if (!nb) return;
  nb.addEventListener('input', (e) => { myName = e.target.value.trim().slice(0, 14) || myName; localStorage.setItem('doodle_name', myName); player.name = myName; net.hostName = myName; });
}
function chaptersHTML() {
  if (storyReached < 1) return '';
  let h = '<div class="chapters">';
  for (let i = 0; i <= storyReached; i++) h += `<button type="button" data-ch="${i}"${i < storyReached ? ' class="done"' : ''}>${esc(STORY[i].title)}</button>`;
  return h + '</div>';
}
function checkpointHTML() {
  if (checkpoint < 5) return '';
  let h = '<div class="checkpoints"><span>points de reprise</span>';
  for (let w = 5; w <= checkpoint; w += 5) h += `<button type="button" data-cp="${w}">VAGUE ${w}</button>`;
  return h + '</div>';
}
function wireCheckpoints(onGo) { const box = hud.el.panel.querySelector('.checkpoints'); if (!box) return; box.addEventListener('click', (e) => { e.stopPropagation(); const b = e.target.closest('button'); if (b) onGo(Number(b.dataset.cp)); }); }
const mapName = (k) => (ALL_LEVELS.find((m) => m.key === k) || LEVELS[0]).name;
function mapHTML(sel, canPick) {
  const list = [...visibleLevels()]; if (!list.some((m) => m.key === sel)) { const m = ALL_LEVELS.find((x) => x.key === sel); if (m) list.push(m); }
  if (list.length < 2) return '';
  return `<div class="mapsel" id="mapsel"><span>map</span>${list.map((m) => `<button type="button" class="mapbtn${m.key === sel ? ' on' : ''}" data-map="${m.key}" ${canPick ? '' : 'disabled'}>${m.name}<i>${m.blurb}</i></button>`).join('')}</div>`;
}
// the code box on the main menu: the right word switches the test features on
function codeHTML() {
  if (devMode) return `<div class="codebox" id="codebox"><span>test features on · ${DEV_LEVELS.map((m) => m.name.toLowerCase()).join(' + ')} unlocked</span><button type="button" id="devOff">turn off</button></div>`;
  return `<div class="codebox" id="codebox"><input type="text" id="devCode" placeholder="enter code here" maxlength="24" autocomplete="off" spellcheck="false"></div>`;
}
// the box lives in the corner of the screen, outside the panel, so it stays out of the way
function wireCode() {
  const old = hud.el.screen.querySelector('#codebox'); if (old) old.remove();
  if (screen !== 'main') return;
  hud.el.screen.insertAdjacentHTML('beforeend', codeHTML()); const box = hud.el.screen.querySelector('#codebox'); if (!box) return;
  box.addEventListener('click', (e) => e.stopPropagation()); box.addEventListener('keydown', (e) => e.stopPropagation());
  const inp = box.querySelector('#devCode'), off = box.querySelector('#devOff');
  if (inp) inp.addEventListener('input', () => { const v = inp.value.trim().toLowerCase(); if (v === DEV_CODE) { devMode = true; localStorage.setItem('doodle_dev', '1'); showStart(); } else if (v.length >= DEV_CODE.length) inp.classList.add('nope'); else inp.classList.remove('nope'); });
  if (off) off.addEventListener('click', () => { devMode = false; localStorage.setItem('doodle_dev', '0'); if (!visibleLevels().some((m) => m.key === mapKey)) { mapKey = 'district'; localStorage.setItem('doodle_map', mapKey); } showStart(); });
}
function wireMap(onPick) { const box = hud.el.panel.querySelector('#mapsel'); if (!box) return; box.addEventListener('click', (e) => { e.stopPropagation(); const b = e.target.closest('.mapbtn'); if (b && !b.disabled) onPick(b.dataset.map); }); }
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Le menu ne montre plus que les trois façons de jouer. Chaque carte porte son propre état —
// où en est le scénario, quel est le record, ce qu'on a vu en ligne — parce que c'est cette
// information-là qu'on vient chercher. Le reste (commandes, réglages, carte, chapitres) attend
// derrière un onglet : c'était sept blocs empilés sur un seul écran.
function modeCardsHTML() {
  const started = storyReached > 0;
  const lob = lobbyList && lobbyList.length;
  return `<div class="modes">
    <button type="button" class="mode wide" id="storyBtn">
      <b>CAMPAGNE</b><i>opérations spéciales sur feuille Seyès</i>
      <em>${started ? `reprise possible · mission ${storyReached + 1} sur ${STORY.length}` : `${STORY.length} missions · infiltration`}</em>
    </button>
    <button type="button" class="mode" id="soloBtn">
      <b>SURVIE (VAGUES)</b><i>survis aux assauts d’encre</i>
      <em>${best ? 'record ' + best : 'aucun record encore'}</em>
    </button>
    <button type="button" class="mode" id="tutoBtn">
      <b>CAMP D'ENTRAÎNEMENT</b><i>formation des recrues du brouillon</i>
      <em>${tutoDone ? 'terminé · à refaire quand tu veux' : TUTO.length + ' leçons · commence par là'}</em>
    </button>
    <button type="button" class="mode alt" id="onlineBtn">
      <b>MULTIJOUEUR</b><i>chacun pour soi & coop tactique</i>
      <em>${lob ? lob + ' salon' + (lob > 1 ? 's' : '') + ' ouvert' + (lob > 1 ? 's' : '') : 'jusqu’à 10 joueurs'}</em>
    </button>
  </div>`;
}
function railHTML() {
  const tab = (id, label) => `<button type="button" data-tab="${id}"${menuTab === id ? ' class="on"' : ''}>${label}</button>`;
  return `<div class="menurail">${tab('caserne', 'caserne & atouts')}${tab('armurerie', 'armurerie')}${tab('controls', 'commandes')}${tab('settings', 'réglages')}` +
    `${visibleLevels().length > 1 ? tab('map', 'carte') : ''}` +
    `${storyReached > 0 ? tab('chapters', 'chapitres') : ''}` +
    `${checkpoint >= 5 ? tab('checkpoints', 'reprises') : ''}</div>`;
}
function menuTabHTML() {
  if (!menuTab) return '';
  const body = menuTab === 'caserne' ? renderPerksMenuHTML()
    : menuTab === 'armurerie' ? renderGunsmithMenuHTML()
    : menuTab === 'controls' ? controlsHTML(hud)
    : menuTab === 'settings' ? settingsHTML()
    : menuTab === 'map' ? mapHTML(mapKey, true)
    : menuTab === 'chapters' ? chaptersHTML()
    : checkpointHTML();
  return `<div class="menutab">${body}</div>`;
}
function mainHTML() {
  return `<a class="backhub" href="/">← FUNNY</a>
    <div class="masthead cod-masthead">
      <div class="cod-badge">TACTICAL NOTEBOOK WARFARE</div>
      <h1 class="cod-title-main">CALL OF PEN</h1>
      <h2 class="cod-title-sub">MODERN PAPER</h2>
      <div class="cod-tagline">WAR ON RULED PAPER · LA GUERRE SUR FEUILLE SEYÈS</div>
    </div>
    ${modeCardsHTML()}${railHTML()}${menuTabHTML()}`;
}
function onlineHTML() {
  return `<h1>JOUER EN LIGNE</h1><h2>chacun pour soi · premier à ${FFA_TARGET} · jusqu’à 10 joueurs</h2>
    <div class="online" id="online">
      <div class="row"><span>ton pseudo</span><input type="text" class="namebox" id="setName" maxlength="14" value="${esc(myName)}"></div>
      <div class="row"><button type="button" class="big" id="quickBtn">PARTIE RAPIDE</button><span class="hint">rejoint un salon public ouvert, ou en ouvre un pour toi</span></div>
      <div class="row split"><span>ou</span></div>
      <div class="row"><button type="button" id="createBtn">CRÉER UN SALON</button><div class="radio"><label><input type="radio" name="vis" value="public" ${lobby.isPublic ? 'checked' : ''}> public</label><label><input type="radio" name="vis" value="private" ${lobby.isPublic ? '' : 'checked'}> privé · entre amis</label></div></div>
      <div class="row"><span>un code ?</span><input type="text" id="codeBox" placeholder="CODE" maxlength="5" autocomplete="off"><button type="button" id="joinBtn">REJOINDRE</button></div>
      <div class="lobbylist" id="lobbylist"><div class="row"><span>salons publics <span class="hint" id="listAge">${listAge()}</span></span><button type="button" class="alt" id="refreshBtn">ACTUALISER</button></div><div class="rows" id="lobbyRows">${lobbyListHTML()}</div></div>
      <div class="status" id="status">${esc(lobby.status || '')}</div>
      ${lobby.rejoinCode ? `<div class="row"><button type="button" class="big" id="rejoinBtn">REVENIR DANS ${esc(lobby.rejoinCode)}</button></div>` : ''}
      <div class="row"><button type="button" class="alt" id="backBtn">RETOUR</button></div>
    </div>`;
}
function lobbyHTML() {
  const rows = lobbyRows(); const host = net.isHost; const n = rows.length;
  return `<h1>SALON</h1><h2>chacun pour soi · premier à ${FFA_TARGET} · ${n}/${net.maxPlayers} joueurs</h2>
    <div class="online" id="online">
      <div class="row"><span>code</span><span class="code">${String(net.isHost ? (net.aliasCode || net.code) : (lobby.shown || net.code) || '').replace(/-\d+$/, '')}</span></div>
      <div class="row"><span>mode</span>${host ? `<div class="radio" id="modeRadio">
        <label><input type="radio" name="cmode" value="ffa" ${lobby.coop ? '' : 'checked'}> chacun pour soi</label>
        <label><input type="radio" name="cmode" value="coop" ${lobby.coop ? 'checked' : ''}> coopération · le scénario à plusieurs</label>
      </div>` : `<span class="code">${lobby.coop ? 'COOPÉRATION' : 'CHACUN POUR SOI'}</span>`}</div>
      ${lobby.coop ? `<div class="row"><span>chapitre</span><select id="coopStage" ${host ? '' : 'disabled'}>${STORY.map((st, i) => `<option value="${i}"${i === (lobby.stage | 0) ? ' selected' : ''}>${esc(st.title)}</option>`).join('')}</select></div>` : mapHTML(lobby.map || mapKey, host)}
      <div class="hint">${lobby.isPublic ? 'ce salon est public : n’importe qui peut y entrer en partie rapide, ou taper le code' : 'salon privé : tes amis tapent ce code dans EN LIGNE → REJOINDRE'}</div>
      <div class="plist">${rows.map((p) => `<div class="${p.id === lobby.hostId ? 'host' : ''}${p.id === net.id ? ' me' : ''}"><span>${esc(p.name)}</span><span>${p.id === net.id ? 'you' : ''}</span></div>`).join('')}</div>
      <div class="row"><button type="button" class="big" id="startBtn">LANCER LA PARTIE</button><button type="button" class="alt" id="leaveBtn">QUITTER</button></div>
      <div class="status" id="status">${esc(lobby.status || '')}</div><div class="hint">tout le monde peut lancer · ${n < 2 ? 'on peut encore rejoindre en cours de partie' : n + ' joueurs'}</div>
    </div>`;
}
let lobbyList = null, listBusy = false, listAt = 0, listMisses = 0, listTimer = null;
const LIST_EVERY = 10000;
function listAge() { if (!listAt) return ''; const s = Math.round((performance.now() - listAt) / 1000); return s < 2 ? 'à l’instant' : `il y a ${s} s`; }
function lobbyListHTML() {
  if (listBusy && !lobbyList) return '<div class="hint">looking…</div>';
  if (!lobbyList) return '<div class="hint">press refresh to look for open lobbies</div>';
  if (!lobbyList.length) return '<div class="hint">clique sur PARTIE RAPIDE pour rejoindre un salon</div>';
  return lobbyList.map((l) => `<div class="lobbyrow"><span class="code">${esc(l.code)}</span><span>salon de ${esc(l.hostName || 'quelqu’un')}</span><span>${l.players}/${l.max} players${l.inMatch ? ' · in a match' : ''}</span>${l.full ? '<span class="full">FULL</span>' : `<button type="button" data-join="${esc(l.code)}">JOIN</button>`}</div>`).join('');
}
// A quiet look keeps the rows on screen while it probes and swaps in what it finds; the counts on
// screen are only as old as the last look. A probe can miss a lobby that is there (the signalling
// server is not always quick), so an empty quiet look only clears the list on the second miss.
async function refreshLobbies(quiet = false) {
  if (listBusy || net.active) return; listBusy = true; const box = hud.el.panel.querySelector('#lobbyRows'); if (box && !quiet) box.innerHTML = lobbyListHTML();
  const age = hud.el.panel.querySelector('#listAge'); if (age) age.textContent = 'looking…';
  let err = null, found = null; try { found = await net.listLobbies({ name: myName }); } catch (e) { found = []; err = e; }
  listBusy = false; listAt = performance.now();
  if (!err) { if (found.length) { lobbyList = found; listMisses = 0; } else { listMisses++; if (!quiet || listMisses >= 2 || !lobbyList) lobbyList = found; } }
  const rows = hud.el.panel.querySelector('#lobbyRows'); if (rows) rows.innerHTML = err ? `<div class="hint">impossible de regarder : ${esc(friendlyError(err))}</div>` : lobbyListHTML();
  const age2 = hud.el.panel.querySelector('#listAge'); if (age2) age2.textContent = err ? '' : listAge();
  // a first look that finds nothing gets a quiet second one soon after
  if (!quiet && !err && !found.length) setTimeout(() => { if (screen === 'online' && !net.active && hud.el.panel.querySelector('#lobbyRows')) refreshLobbies(true); }, 2500);
}
// while the online screen is up the list looks again every few seconds, so the numbers stay honest
function watchLobbyList() {
  clearInterval(listTimer); listTimer = null; if (screen !== 'online') return;
  listTimer = setInterval(() => {
    if (screen !== 'online' || net.active || !hud.el.panel.querySelector('#lobbyRows')) { clearInterval(listTimer); listTimer = null; return; }
    const age = hud.el.panel.querySelector('#listAge'); if (age && !listBusy) age.textContent = listAge();
    if (!listBusy && performance.now() - listAt >= LIST_EVERY) refreshLobbies(true);
  }, 1000);
}
function wireOnline() {
  const box = hud.el.panel.querySelector('#online'); if (!box) return;
  box.addEventListener('click', (e) => e.stopPropagation()); box.addEventListener('keydown', (e) => e.stopPropagation());
  const q = (id) => box.querySelector('#' + id); wireName(box);
  // le mode et le chapitre : seul l'hôte les change, et le salon le rediffuse aussitôt
  const modeBox = q('modeRadio');
  if (modeBox) modeBox.addEventListener('change', (e) => { lobby.coop = e.target.value === 'coop'; renderLobby(); if (net.isHost) broadcastLobby(); });
  const stageSel = q('coopStage');
  if (stageSel) stageSel.addEventListener('change', (e) => { lobby.stage = Number(e.target.value) | 0; if (net.isHost) broadcastLobby(); });
  if (q('quickBtn')) q('quickBtn').addEventListener('click', () => { lockButtons(box); quickPlay(); });
  if (q('createBtn')) q('createBtn').addEventListener('click', () => { lockButtons(box); createLobby(box.querySelector('input[name=vis]:checked').value === 'public'); });
  if (q('joinBtn')) { q('joinBtn').addEventListener('click', () => { const c = q('codeBox').value.trim().toUpperCase(); if (!c) { setStatus('tape le code que ton ami t’a donné'); return; } lockButtons(box); joinLobby(c); }); q('codeBox').addEventListener('keydown', (e) => { if (e.key === 'Enter') q('joinBtn').click(); }); }
  if (q('rejoinBtn')) q('rejoinBtn').addEventListener('click', () => { const c = lobby.rejoinCode; lobby.rejoinCode = null; lockButtons(box); joinLobby(c); });
  if (q('backBtn')) q('backBtn').addEventListener('click', () => { lobby.status = ''; lobby.rejoinCode = null; screen = 'main'; showStart(); });
  if (q('refreshBtn')) { q('refreshBtn').addEventListener('click', () => refreshLobbies()); if (!listBusy && (!lobbyList || performance.now() - listAt > 3000)) refreshLobbies(!!lobbyList); watchLobbyList(); }
  if (q('lobbyRows')) q('lobbyRows').addEventListener('click', (e) => { const b = e.target.closest('button[data-join]'); if (b) { lockButtons(box); joinLobby(b.dataset.join); } });
  wireMap((k) => { if (net.isHost) { lobby.map = k; broadcastLobby(); } });
  if (q('startBtn')) q('startBtn').addEventListener('click', () => { if (net.isHost) hostStart(); else askToStart(); });
  if (q('leaveBtn')) q('leaveBtn').addEventListener('click', () => { lobby.rejoinCode = null; leaveOnline(''); });
}
function lockButtons(box) { for (const b of box.querySelectorAll('button')) if (b.id !== 'backBtn') b.disabled = true; }
function unlockButtons() { const box = hud.el.panel.querySelector('#online'); if (box) for (const b of box.querySelectorAll('button')) b.disabled = false; }
function renderLobby() { if (game.state === 'lobby') showStart(); }
function showStart() {
  hud.setGameplayVisible(false);
  if (game.state === 'lobby') screen = 'lobby';
  const html = screen === 'lobby' ? lobbyHTML() : screen === 'online' ? onlineHTML() : mainHTML();
  hud.showScreen(html); wireCode();
  const p = hud.el.panel;
  if (screen !== 'online') watchLobbyList();
  if (screen === 'main') {
    wireSettings(); wireCheckpoints((w) => beginAtWave(w)); wireMap((k) => { mapKey = k; localStorage.setItem('doodle_map', k); showStart(); });
    const rail = p.querySelector('.menurail');
    if (rail) rail.addEventListener('click', (e) => {
      e.stopPropagation(); const b = e.target.closest('button'); if (!b) return;
      menuTab = menuTab === b.dataset.tab ? null : b.dataset.tab; showStart();
    });
    const pPanel = p.querySelector('.perks-panel');
    if (pPanel) pPanel.addEventListener('click', (e) => {
      e.stopPropagation();
      const card = e.target.closest('.perk-card');
      if (card && card.dataset.perk) {
        setActivePerk(card.dataset.perk);
        audio.switchWeapon();
        showStart();
      }
    });
    const gPanel = p.querySelector('.gunsmith-panel');
    if (gPanel) gPanel.addEventListener('click', (e) => {
      e.stopPropagation();
      const wBtn = e.target.closest('.gunsmith-weapon-btn');
      if (wBtn && wBtn.dataset.gunsmithWeapon) {
        setActiveGunsmithWeapon(wBtn.dataset.gunsmithWeapon);
        audio.switchWeapon();
        showStart();
        return;
      }
      const optBtn = e.target.closest('.gunsmith-opt-btn');
      if (optBtn && optBtn.dataset.weapon && optBtn.dataset.slot && optBtn.dataset.attach) {
        equipAttachment(optBtn.dataset.weapon, optBtn.dataset.slot, optBtn.dataset.attach);
        audio.cylinder();
        showStart();
      }
    });
    p.querySelector('#storyBtn').addEventListener('click', (e) => { e.stopPropagation(); beginStory(0); });
    p.querySelector('#tutoBtn').addEventListener('click', (e) => { e.stopPropagation(); beginTutorial(0); });
    const chaps = p.querySelector('.chapters');
    if (chaps) chaps.addEventListener('click', (e) => { e.stopPropagation(); const b = e.target.closest('button'); if (b) beginStory(Number(b.dataset.ch)); });
    p.querySelector('#soloBtn').addEventListener('click', (e) => { e.stopPropagation(); begin(); });
    p.querySelector('#onlineBtn').addEventListener('click', (e) => { e.stopPropagation(); screen = 'online'; showStart(); });
  } else wireOnline();
}
function showPause() {
  if (online()) {
    hud.showScreen(`<h1>MENU</h1><h2>chacun pour soi · salon ${String(net.aliasCode || net.code || '').replace(/-\d+$/, '')}</h2><div class="scoreboard">${sortedScores().map(([id, s]) => `<div class="${id === net.id ? 'me' : ''}"><span>${esc(s.name)}</span><span>${s.kills} K · ${s.deaths} D</span></div>`).join('')}</div>${controlsHTML(hud)}${settingsHTML()}<div class="online" id="online"><div class="row"><button type="button" class="alt" id="leaveBtn">QUITTER LA PARTIE</button></div></div><div class="go">CLIQUE OÙ TU VEUX (ou appuie sur ${hud.key('confirm')}) POUR CONTINUER</div>`);
    wireSettings(); wireOnline(); return;
  }
  hud.showScreen(`<h1>PAUSE</h1><h2>vague ${game.wave} · score ${game.score}</h2>${controlsHTML(hud)}${settingsHTML()}${menuBtnHTML()}<div class="go">CLIQUE OÙ TU VEUX (ou appuie sur ${hud.key('confirm')}) POUR REPRENDRE</div>`);
  wireSettings(); wireMenuBtn();
}
function showClickToPlay() { hud.showScreen(`<h1>PARTIE LANCÉE</h1><h2>chacun pour soi · premier à ${FFA_TARGET}</h2><div class="go">CLIQUE OÙ TU VEUX (ou appuie sur ${hud.key('confirm')}) POUR JOUER</div>`); }
function showDead() {
  if (tuto()) {
    hud.setGameplayVisible(false); hud.setObjective('', '', '');
    hud.showScreen(`<h1>RATÉ</h1><div class="story-card"><p>${esc(lessonOf().title)} — on recommence la leçon.</p></div>
      ${menuBtnHTML()}<div class="go">CLIQUE (ou appuie sur ${hud.key('confirm')}) POUR REPRENDRE</div>`);
    wireMenuBtn(); return;
  }
  if (story()) {
    hud.setGameplayVisible(false); hud.setObjective('', '', '');
    const stage = stageOf();
    hud.showScreen(`<h1>GOMMÉ</h1><div class="story-card"><div class="chap">${esc(stage.chapter)}</div>
      <p>${esc(stage.title)} — tu n’es pas allé au bout.</p>
      <div class="stats">score <b>${game.score}</b> · <b>${game.kills}</b> éliminations</div></div>
      ${menuBtnHTML()}<div class="go">CLIQUE (ou appuie sur ${hud.key('confirm')}) POUR REPRENDRE L’ÉTAPE</div>`);
    wireMenuBtn(); return;
  }
  hud.setGameplayVisible(false); const nb = game.score > best; if (nb) { best = game.score; localStorage.setItem('doodle_best', String(best)); }
  const dq = getRandomDeathQuote();
  const quoteHTML = `<div class="cod-death-quote"><p class="quote-text">« ${esc(dq.quote)} »</p><span class="quote-author">— ${esc(dq.author)}</span></div>`;
  hud.showScreen(`<h1 class="cod-dead-title">MORT AU COMBAT</h1><h2>GOMMÉ DE LA FEUILLE</h2>${quoteHTML}<div class="stats">tu as survécu à <b>${game.wave}</b> vague${game.wave <= 1 ? '' : 's'} · <b>${game.kills}</b> éliminations · score <b>${game.score}</b>${nb ? ' · <b>NOUVEAU RECORD</b>' : ` · record ${best}`}</div>${checkpointHTML()}${menuBtnHTML()}<div class="go">CLIQUE (ou appuie sur ${hud.key('confirm')}) POUR REDESSINER</div>`);
  wireCheckpoints((w) => beginAtWave(w)); wireMenuBtn();
}
function menuBtnHTML() { return '<div class="online menubtn"><div class="row"><button type="button" class="alt" id="menuBtn">MENU PRINCIPAL</button></div></div>'; }
function wireMenuBtn() { const b = hud.el.panel.querySelector('#menuBtn'); if (b) b.addEventListener('click', (e) => { e.stopPropagation(); toMainMenu(); }); }
function toMainMenu() { menuTab = null; game.state = 'start'; game.mode = 'solo'; game.menu = false; setArena(false); resetGame(); audio.reelLoop(false); input.exitLock(); hud.setGameplayVisible(false); screen = 'main'; showStart(); }
function toLobbyScreen() {
  const rotate = net.isHost && game.state === 'over'; if (rotate) lobby.map = nextMap(lobby.map || ROTATION[0]);
  net.inMatch = false; lobby.status = ''; startAsk++; for (const r of remote.values()) r.lastSeen = performance.now(); setArena(true); resetGame(); game.state = 'lobby'; game.over = null; game.menu = false; hud.setGameplayVisible(false); hud.setBoard(null); screen = 'lobby'; showStart();
  if (rotate) broadcastLobby();
}

// ---------------- run control ----------------
function resetGame() {
  if (level.breakables.some((b) => !b.alive)) setLevel(loadedKey, arenaLoaded, true); else props.reset();
  enemies.clear(); effects.clear(); for (const p of pickups) R.scene.remove(p.mesh); pickups.length = 0; pickupClock = 0;
  player.maxHp = online() ? 110 : 120; player.regenDelay = online() ? 4 : 4.5; player.regenRate = online() ? 14 : 11;   // la coop garde les valeurs solo
  player.reset(level.playerStart); player.name = myName; player.lastHitBy = null; player.lastHit = null; enemies.mods.speed = 1; enemies.mods.damage = 1; hud.setModifier(''); hud.setBoss(null, null); game.boss = null; endFocus(); game.katanaStreak = 0;
  game.score = 0; game.kills = 0; game.combo = 0; game.wave = 0; game.intermission = 0; game.queue = []; game.time = 0; game.over = null; game.matchT = 0; hud.setScore(0, 0); hud.setTimer(''); hud.setPvpScore(null); hud.setWave(1, 0); hud.setBoard(null);
}
function beginCommon() { audio.init(); audio.resume(); if (!input.usingGamepad && !input.touch) input.requestLock(); if (musicWanted && !audio.musicPlaying) audio.musicOn(true); hud.hideScreen(); hud.setGameplayVisible(true); game.menu = false; }
function begin() { game.mode = 'solo'; setArena(false); beginCommon(); if (game.state === 'start' || game.state === 'dead') { resetGame(); startWave(1); } game.state = 'play'; }
function beginAtWave(n) { game.mode = 'solo'; setArena(false); beginCommon(); resetGame(); startWave(n); game.state = 'play'; }
function jumpToWave(n) { enemies.clear(); effects.clear(); enemies.mods.speed = 1; enemies.mods.damage = 1; endFocus(); game.intermission = 0; game.queue = []; startWave(n); hud.hideScreen(); hud.setGameplayVisible(true); game.state = 'play'; game.menu = false; audio.reelLoop(false); }
function hostStart() {
  scores.clear(); for (const [id, p] of lobby.players) scores.set(id, { name: p.name, kills: 0, deaths: 0 });
  // deal everyone a different spot, shuffled so the same people do not always start together
  setArena(true); const order = spawnSpots().map((_, i) => i); for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const spawns = {}; [...lobby.players.keys()].forEach((id, i) => { spawns[id] = order[i % order.length]; });
  if (lobby.coop) { net.send('start', { coop: true, stage: lobby.stage | 0 }); startCoop(false, lobby.stage | 0); sendScores(); return; }
  net.send('start', { spawns, map: lobby.map || mapKey }); startMatch(false, spawns[net.id]); sendScores();
}
// Une partie coop : la carte du chapitre, pas l'arène, et l'hôte prend la main sur les ennemis.
function startCoop(late, stageIdx = 0) {
  net.inMatch = true; lobby.status = ''; startAsk++; game.mode = 'coop'; setArena(false); resetGame();
  for (const r of remote.values()) r.lastSeen = performance.now();
  if (!scores.size) for (const [id, p] of lobby.players) scores.set(id, { name: p.name, kills: 0, deaths: 0 });
  if (net.isHost) coopHostSetup(); else coopClientSetup();
  enemies.clear(); effects.clear(); clearPickups();
  screen = 'lobby'; beginCommon(); game.state = 'play'; player.shieldT = 2;
  if (net.isHost) enterStage(stageIdx, false);
  else { S.i = clamp(stageIdx, 0, STORY.length - 1); S.running = true; S.point = null; setLevel(STORY[S.i].map, false); player.reset(level.playerStart); }
  hud.message('COOPÉRATION', late ? 'tu rejoins une partie en cours' : STORY[S.i].title, 2.6);
  setTimeout(() => { if (game.state === 'play' && !input.pointerLocked && !input.usingGamepad && !input.touch) { game.menu = true; showClickToPlay(); } }, 250);
}
function startMatch(late, spawnIdx) {
  net.inMatch = true; lobby.status = ''; startAsk++; game.mode = 'ffa'; setArena(true); resetGame(); matchLeft = FFA_TIME; clockT = 0; game.clockStarted = false;
  // nobody sends snapshots in the lobby, so the silence clock restarts here or the sweep would drop everyone
  for (const r of remote.values()) r.lastSeen = performance.now();
  if (!scores.size) for (const [id, p] of lobby.players) scores.set(id, { name: p.name, kills: 0, deaths: 0 });
  const spots = spawnSpots(); player.reset(spawnIdx != null && spots[spawnIdx] ? spots[spawnIdx].clone() : arenaSpawn()); beginCommon(); game.state = 'play'; screen = 'lobby'; player.shieldT = 2;
  refreshScoreHud(); hud.message('CHACUN POUR SOI', late ? 'tu rejoins une partie en cours' : 'premier à ' + FFA_TARGET + ' · ' + Math.round(FFA_TIME / 60) + ' minutes · tout le monde est une cible', 3);
  hud.tip(`maintiens <b>${hud.key('score')}</b> pour le tableau des scores`, 5);
  // a match started by someone else's click cannot grab the mouse: ask for a click
  setTimeout(() => { if (game.state === 'play' && !input.pointerLocked && !input.usingGamepad && !input.touch) { game.menu = true; showClickToPlay(); } }, 250);
}
function pause() { if ((game.state !== 'play' && !(game.state === 'dying' && netGame())) || game.menu) return; if (!netGame()) game.state = 'pause'; game.menu = true; showPause(); audio.reelLoop(false); }
function resume() {
  // en scénario : une carte de récit reprend l'étape en cours, une mort la recommence
  if (tuto()) {
    game.menu = false; hud.hideScreen(); hud.setGameplayVisible(true);
    if (game.state === 'dead') enterLesson(T.i, false); else game.state = 'play';
    if (!input.usingGamepad && !input.touch) input.requestLock();
    audio.init(); audio.resume(); return;
  }
  if (story() && !coop()) {
    game.menu = false; hud.hideScreen(); hud.setGameplayVisible(true);
    if (game.state === 'dead') enterStage(S.i, false);   // mourir recommence l'étape, pas l'histoire
    game.state = 'play';
    if (!input.usingGamepad && !input.touch) input.requestLock();
    audio.init(); audio.resume(); if (musicWanted && !audio.musicPlaying) audio.musicOn(true);
    return;
  }
  if (netGame()) { game.menu = false; if (game.state === 'dying' && game.respawnT <= 0) game.respawnArm = input.lastActive; hud.hideScreen(); hud.setGameplayVisible(true); if (!input.usingGamepad) input.requestLock(); return; } begin(); }
Object.assign(window.__game, { startWave, updateWaves, begin, beginAtWave, jumpToWave, resetGame, spawnPickup, focusCandidate, enterFocus, pickSpawn, startMatch, createLobby, joinLobby, quickPlay, leaveOnline, hostStart });
touch.onFullscreen = () => { if (document.fullscreenElement) { if (document.exitFullscreen) document.exitFullscreen(); } else goFullscreen(); };
touch.onPause = () => { if (game.state === 'play' && !game.menu) pause(); else if (game.menu) resume(); };
touch.onSlot = (i) => { if (game.state === 'play' && !game.menu) player.switchTo(i); };
hud.onScreenClick = () => {
  const st = game.state;
  // la fin du scénario ramène au menu, pas au salon
  if (st === 'over' && (story() || tuto())) { toMainMenu(); return; }
  if (st === 'over') { if (net.isHost) { net.send('backtolobby', {}); toLobbyScreen(); } return; }
  if (st === 'lobby') return;
  if (st === 'start') return;
  if ((st === 'play' || st === 'dying') && game.menu) { resume(); return; }
  if (st === 'pause' || st === 'dead') resume();
};
canvas.addEventListener('click', () => { if (game.state === 'play' && !game.menu && !input.pointerLocked && !input.usingGamepad && !input.touch) input.requestLock(); });
input.onLockChange = (locked) => { if (!locked && (game.state === 'play' || (game.state === 'dying' && netGame())) && !game.menu && !input.usingGamepad && !input.touch) pause(); };
input.onDeviceChange = (pad) => { hud.setDevice(pad); hud.setWeapon(player.weapon.name, player.weapon.hint); };
window.addEventListener('pagehide', () => { if (net.active) net.leave(); });
// browsers only let audio start on a gesture; any press wakes the context if it went to sleep
for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, () => { audio.init(); audio.resume(); }, { passive: true });
hud.setDevice(input.usingGamepad); applySettings(); hud.setWeapon(player.weapon.name, player.weapon.hint); showStart();

// ---------------- loop ----------------
let last = performance.now(), boardToggle = false, lockTipT = 0.5, musicHealT = 2;
function tick(now) { requestAnimationFrame(tick); step(now); }
// browsers starve animation frames in hidden tabs; a host that alt-tabs would freeze everyone's
// match, so a coarse timer runs extra steps (never extra frame chains) while that happens
// It steps in 50 ms slices so the host's clock keeps real time instead of a fifth of it, and only
// the last slice draws, so a hidden tab does not burn the GPU.
setInterval(() => {
  if (!net.active || performance.now() - last <= 300) return;
  for (let n = 0; n < 5; n++) { const now = performance.now(); if (now - last < 50) break; step(Math.min(now, last + 50), n === 4 || now - last < 100); }
}, 250);
function step(now, draw = true) {
  // never more than 50 ms a step: a bigger jump (a tab coming back) makes the springs in the view model fly apart
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  input.update(dt);
  const st = game.state; const playing = st === 'play' || st === 'dying';
  if (st === 'start' || st === 'pause' || st === 'dead' || st === 'over') { if (input.pressed('jump') || input.pressed('confirm') || (st === 'pause' && input.pressed('pause'))) hud.onScreenClick(); }
  else if ((st === 'play' || (st === 'dying' && netGame())) && input.pressed('pause')) { if (game.menu) resume(); else { pause(); input.exitLock(); } }
  else if ((st === 'play' || st === 'dying') && game.menu && (input.pressed('jump') || input.pressed('confirm'))) resume();
  if (input.pressed('music')) { musicWanted = !musicWanted; localStorage.setItem('doodle_music', musicWanted ? '1' : '0'); audio.musicOn(musicWanted); hud.tip(musicWanted ? 'musique activée' : 'musique coupée', 1.5); }
  if (online() && playing) {
    if (input.usingGamepad && input.pressed('score')) boardToggle = !boardToggle;
    const want = ((input.down('score') && !input.usingGamepad) || boardToggle) && !game.menu; if (want !== !hud.el.board.hidden) hud.setBoard(want ? boardHTML() : null);
  } else boardToggle = false;
  if (st === 'play' && !game.menu && !input.pointerLocked && !input.usingGamepad && !input.touch) { lockTipT -= dt; if (lockTipT <= 0) { lockTipT = 2.5; hud.tip('clique sur la page pour capturer la souris', 2); } }
  let scale = 1;
  if (game.hitstopT > 0) { game.hitstopT -= dt; scale = game.hitstopScale; }
  else if (game.focus.active) scale = FOCUS_SCALE;
  const sdt = dt * scale;
  if (st === 'play' && !netGame()) updateFocus(dt); else endFocus();
  if (playing) {
    game.time += sdt; if (player.shieldT > 0) player.shieldT -= dt;
    musicHealT -= dt; if (musicHealT <= 0) { musicHealT = 2; if (musicWanted && st === 'play' && !audio.musicPlaying && audio.ctx) audio.musicOn(true); if (input.anyInput) audio.resume(); }
    { const B = level.bounds, bp = player.body.pos; if (bp.x < B.minX - 8 || bp.x > B.maxX + 8 || bp.z < B.minZ - 8 || bp.z > B.maxZ + 8 || bp.y > 150) bp.y = -100; }
    if (nav.lazy) { nav.request(player.body.pos, level.navRadius || 112); nav.update(4); }
    player.update(sdt); enemies.update(sdt); props.update(sdt); effects.update(sdt); updatePickups(sdt); netUpdate(dt); killstreaks.update(sdt); smoke.update(sdt);
    if (st === 'play' && !online() && (!coop() || net.isHost)) { if (tuto()) updateTutorial(sdt); else if (story() || coop()) updateStory(sdt); else updateWaves(sdt); }
    if (online()) updateArenaPickups(dt);
    coopNetTick(dt);
    if (game.comboT > 0) { game.comboT -= sdt; if (game.comboT <= 0) { game.combo = 0; hud.setScore(game.score, 0); } }
    if (st === 'dying') {
      game.deathT += dt;
      if (netGame()) {
        const before = Math.ceil(game.respawnT); game.respawnT -= dt; const left = Math.ceil(game.respawnT);
        if (left > 0) { if (left !== before || game.deathT <= dt) hud.message(String(left), 'de retour sur la page dans', 1.1); }
        else if (before > 0) { game.respawnArm = input.lastActive; game.promptT = 0; }
        else if (!game.menu) {
          // waiting on a press: any key, button or click brings you back; pause opens the menu instead
          game.promptT -= dt; if (game.promptT <= 0) { game.promptT = 1.4; hud.message('PRÊT', `${hud.key('confirm')} · n’importe quelle touche ou un clic pour repartir`, 1.5); }
          if (input.lastActive !== game.respawnArm && !input.pressed('pause') && !input.down('pause')) respawnLocal();
        }
      }
      else if (game.deathT > 1.7) { game.state = 'dead'; showDead(); input.exitLock(); }
    }
  } else {
    game.time += dt; if (st === 'start' || st === 'dead' || st === 'lobby' || st === 'over') player.idleCam(game.time); effects.update(dt); if (net.active) netUpdate(dt);
    if (st === 'over') { game.overT += dt; if (net.isHost && game.overT > 8) { net.send('backtolobby', {}); toLobbyScreen(); } else if (!net.isHost && game.overT > 15) { toLobbyScreen(); } }
  }
  updateObjectiveMark();
  hud.updateIdlePings(enemies.enemies, R.camera);
  if (!story() && !tuto()) { hud.setObjective('', '', ''); hud.setWaveLabel('VAGUE'); }
  for (const a of level.animated) a.update(game.time);
  audio.setListener(player.eye, player.right);
  const w = player.weapon; if (w.isGun) hud.setAmmo(w.mag, w.reserve, w.magSize, w.reloading); else hud.setKatana();
  const slotInfo = player.weapons.map((wp, i) => ({ name: wp.name, active: i === player.weaponIndex, ammo: wp.isGun ? wp.mag + '/' + wp.reserve : '∞', empty: wp.isGun && wp.mag === 0 && wp.reserve === 0 }));
  hud.setSlots(slotInfo);
  if (input.touch) touch.setSlots(slotInfo, player.weaponIndex);
  hud.setGrenades(player.grenades); hud.setGrappleStamina(player.grapStam); hud.setHealth(player.hp, player.maxHp); hud.setSpread(w.spreadPx); hud.update(dt);
  if (netGame()) hud.setFocusMeter(playing, player.grapStam, false, 'GRAPPIN');
  else hud.setFocusMeter(playing && (w.kind === 'katana' || game.katanaStreak > 0 || game.focus.active), game.focus.active ? 1 : clamp(game.katanaStreak / KATANA_CHARGE_KILLS, 0, 1), game.focus.active, 'KATANA');
  if (game.boss) { if (game.boss.alive) hud.setBoss(game.boss.T.name, game.boss.hp / game.boss.maxHp); else { hud.setBoss(null, null); game.boss = null; } }
  audio.setIntensity(clamp((enemies.alive + game.queue.length + remote.size * 2) / 12, 0, 1) * (game.intermission > 0 ? 0.25 : 1));
  if (draw) R.render(game.time, { hurt: player.hurtFx, flash: player.flashFx, slow: scale < 1 ? 1 : 0, lowHp: player.alive && player.hp < 30 ? 1 - player.hp / 30 : 0 });
}
requestAnimationFrame(tick);

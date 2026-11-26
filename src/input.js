// Unified keyboard/mouse + gamepad (PS5 DualSense / standard mapping) input.
import { clamp } from './util.js';

const KEYMAP = {
  KeyW: 'forward', KeyS: 'back', KeyA: 'left', KeyD: 'right', ArrowUp: 'forward', ArrowDown: 'back', ArrowLeft: 'left', ArrowRight: 'right',
  Space: 'jump', ShiftLeft: 'sprint', ShiftRight: 'sprint', ControlLeft: 'crouch', KeyC: 'crouch',
  KeyR: 'reload', KeyQ: 'grapple', KeyE: 'grapple', KeyF: 'melee', KeyV: 'armor',
  Digit1: 'slot1', Digit2: 'slot2', Digit3: 'slot3', Digit4: 'slot4', Digit5: 'slot5',
  Numpad1: 'slot1', Numpad2: 'slot2', Numpad3: 'slot3', Numpad4: 'slot4', Numpad5: 'slot5',
  Quote: 'slot4', Escape: 'pause', KeyP: 'pause', Backquote: 'pause', Enter: 'confirm', KeyG: 'grenade', KeyB: 'smoke', KeyZ: 'smoke', KeyX: 'dash', AltLeft: 'dash', KeyM: 'music', KeyT: 'talk', Tab: 'score',
};
const MOUSEMAP = { 0: 'fire', 2: 'aim', 1: 'grapple', 3: 'grapple', 4: 'melee' };
// Standard gamepad mapping (DualSense): 0 cross,1 circle,2 square,3 triangle,4 L1,5 R1,6 L2,7 R2,8 create,9 options,10 L3,11 R3,12-15 dpad
const PADMAP = { 0: 'jump', 1: 'crouch', 2: 'reload', 3: 'nextWeapon', 4: 'grapple', 5: 'melee', 6: 'aim', 7: 'fire', 9: 'pause', 10: 'sprint', 11: 'grenade', 12: 'grenade', 13: 'armor', 14: 'prevWeapon', 15: 'nextWeapon', 8: 'score', 17: 'confirm' };

function resolveKeyAction(code, key) {
  let a = KEYMAP[code];
  if (!a) {
    if (key === '1' || key === '&') a = 'slot1';
    else if (key === '2' || key === 'é' || key === 'É' || key === '~') a = 'slot2';
    else if (key === '3' || key === '"' || key === '#') a = 'slot3';
    else if (key === '4' || key === "'" || key === '{') a = 'slot4';
    else if (key === '5' || key === '(' || key === '[') a = 'slot5';
    else if (key === 'p' || key === 'P') a = 'pause';
  } else if (key === '4' || key === "'") {
    a = 'slot4';
  }
  return a;
}

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.state = {}; this.prev = {}; this.frameState = {};
    this.keys = {}; this.mouseBtns = {};
    this.move = { x: 0, y: 0 };
    this.look = { x: 0, y: 0 };
    this.mx = 0; this.my = 0; this.wheel = 0;
    this.mouseSens = 0.0022; this.padSensX = 3.4; this.padSensY = 2.6;
    this.usingGamepad = false; this.gamepadIndex = -1; this.padHoldTime = 0;
    this.pointerLocked = false; this.anyInput = false; this.lastPadButtons = [];
    this.onLockChange = null; this.onAnyInput = null; this.lastActive = performance.now();
    this.invertY = false; this.onDeviceChange = null;
    // trackpad mode: no comfortable right button and no spare finger for shift, so shift aims
    // and a double tap of forward is the sprint (held until you let go of forward)
    this.trackpad = false; this.tpSprint = false; this._fwdTap = 0;
    // touch: the on-screen pad writes here and update() folds it in with everything else, so no
    // part of the game has to know which of the three devices is driving it
    this.touch = false; this.touchKeys = {}; this.touchPulse = {}; this.touchSens = 0.0034; this.touchPad = null; this.onTouchStart = null;
    window.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch' || this.touch) return;
      this.touch = true; this.usingGamepad = false;
      if (this.onTouchStart) this.onTouchStart();
      if (this.onDeviceChange) this.onDeviceChange(false);
    }, { capture: true });

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.lastActive = performance.now();
      const a = resolveKeyAction(e.code, e.key);
      if (a) {
        this.keys[a] = true;
        if (this.usingGamepad && this.onDeviceChange) this.onDeviceChange(false);
        this.usingGamepad = false;
      }
      if (a === 'forward') { const t = performance.now(); if (this.trackpad && t - this._fwdTap < 320) this.tpSprint = true; this._fwdTap = t; }
      if (!e.shiftKey) this.keys.sprint = false;
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
      this.anyInput = true;
    });
    window.addEventListener('keyup', (e) => {
      const a = resolveKeyAction(e.code, e.key);
      if (a) this.keys[a] = false;
      if (a === 'forward') this.tpSprint = false;
      if (!e.shiftKey) this.keys.sprint = false;
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.keys = {}; this.mouseBtns = {}; } });
    window.addEventListener('blur', () => { this.keys = {}; this.mouseBtns = {}; });
    this.padState = {}; this.padPrev = {};
    document.addEventListener('mousemove', (e) => {
      if (!this.pointerLocked) return;
      let dx = e.movementX, dy = e.movementY;
      // guard against pointer-lock spikes
      if (Math.abs(dx) > 400) dx = 0; if (Math.abs(dy) > 400) dy = 0;
      this.mx += dx; this.my += dy; this.usingGamepad = false; this.lastActive = performance.now();
    });
    document.addEventListener('mousedown', (e) => {
      const a = MOUSEMAP[e.button]; if (a) this.mouseBtns[a] = true;
      if (this.usingGamepad && this.onDeviceChange) this.onDeviceChange(false);
      this.usingGamepad = false; this.anyInput = true; this.lastActive = performance.now();
      if (e.button === 1 || e.button === 3 || e.button === 4) e.preventDefault();
    });
    document.addEventListener('mouseup', (e) => { const a = MOUSEMAP[e.button]; if (a) this.mouseBtns[a] = false; });
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (this.onLockChange) this.onLockChange(this.pointerLocked);
    });
    window.addEventListener('gamepadconnected', (e) => { this.gamepadIndex = e.gamepad.index; });
    // Ce qui est écrit sur les touches. Les liaisons restent physiques — c'est ce qui fait que
    // ZQSD tombe juste sur un AZERTY sans rien remapper — mais l'aide et les astuces doivent
    // nommer les touches telles que le joueur les voit.
    this.layout = null; this.onLayout = null;
    if (navigator.keyboard && navigator.keyboard.getLayoutMap) {
      navigator.keyboard.getLayoutMap()
        .then((m) => { this.layout = m; if (this.onLayout) this.onLayout(m); })
        .catch(() => { /* le navigateur ne le dit pas : on gardera les libellés QWERTY */ });
    }
  }

  // browsers refuse a new pointer lock for about a second after Esc released the last one, so a
  // failed request is retried until it takes or the game stops wanting it
  requestLock() {
    this.wantLock = true; if (this.pointerLocked) return;
    const attempt = (opts) => { try { const p = this.canvas.requestPointerLock(opts); return p && p.catch ? p : Promise.resolve(); } catch (err) { return Promise.reject(err); } };
    attempt({ unadjustedMovement: true }).catch(() => attempt()).catch(() => {
      clearTimeout(this._lockRetry); this._lockRetry = setTimeout(() => { if (this.wantLock && !this.pointerLocked) this.requestLock(); }, 1200);
    });
  }
  exitLock() { this.wantLock = false; clearTimeout(this._lockRetry); if (document.pointerLockElement) document.exitPointerLock(); }

  _getPad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    if (this.gamepadIndex >= 0 && pads[this.gamepadIndex]) return pads[this.gamepadIndex];
    for (const p of pads) if (p && p.connected) { this.gamepadIndex = p.index; return p; }
    return null;
  }

  update(dt) {
    // rotate button states
    this.prev = this.state; this.state = {};
    const s = this.state;
    for (const k in this.keys) if (this.keys[k]) s[k] = true;
    for (const k in this.mouseBtns) if (this.mouseBtns[k]) s[k] = true;
    // held touch buttons, plus any that were tapped and let go inside a single frame
    for (const k in this.touchKeys) if (this.touchKeys[k]) s[k] = true;
    for (const k in this.touchPulse) if (this.touchPulse[k]) s[k] = true;
    this.touchPulse = {};
    if (this.wheel > 0) s.nextWeapon = true; else if (this.wheel < 0) s.prevWeapon = true; this.wheel = 0;
    // the trackpad swap, before the pad is read so a controller keeps its own buttons
    if (this.trackpad) {
      if (s.sprint) { s.aim = true; s.sprint = false; }
      if (this.tpSprint && s.forward) s.sprint = true; else this.tpSprint = false;
    }

    // movement from keys
    let mx = (s.right ? 1 : 0) - (s.left ? 1 : 0);
    let my = (s.forward ? 1 : 0) - (s.back ? 1 : 0);
    // look from mouse
    let lx = -this.mx * this.mouseSens, ly = -this.my * this.mouseSens; this.mx = 0; this.my = 0;

    if (this.touch && this.touchPad && this.touchPad.enabled) {
      const t = this.touchPad.sample();
      if (t.x || t.y) { mx = t.x; my = t.y; this.lastActive = performance.now(); }
      if (t.sprint) s.sprint = true;
      if (t.lx || t.ly) { lx += -t.lx * this.touchSens; ly += -t.ly * this.touchSens; this.lastActive = performance.now(); }
    }

    const pad = this._getPad(); const padS = {};
    if (pad) {
      const dz = (v) => (Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86);
      const ax = dz(pad.axes[0] || 0), ay = dz(pad.axes[1] || 0), rx = dz(pad.axes[2] || 0), ry = dz(pad.axes[3] || 0);
      let padActive = false;
      if (Math.abs(ax) > 0 || Math.abs(ay) > 0) { mx = ax; my = -ay; padActive = true; }
      if (Math.abs(rx) > 0 || Math.abs(ry) > 0) {
        padActive = true;
        const mag = Math.hypot(rx, ry);
        if (mag > 0.94) this.padHoldTime += dt; else this.padHoldTime = 0;
        const accel = 1 + clamp((this.padHoldTime - 0.25) / 0.6, 0, 1) * 0.9;
        const curve = (v) => Math.sign(v) * Math.pow(Math.abs(v), 1.8);
        lx += -curve(rx) * this.padSensX * accel * dt;
        ly += -curve(ry) * this.padSensY * accel * dt;
      } else this.padHoldTime = 0;
      for (const idx in PADMAP) {
        const b = pad.buttons[idx]; if (!b) continue;
        const pressed = b.pressed || b.value > 0.35;
        if (pressed) { s[PADMAP[idx]] = true; padS[PADMAP[idx]] = true; padActive = true; }
      }
      if (padActive) { if (!this.usingGamepad && this.onDeviceChange) this.onDeviceChange(true); this.usingGamepad = true; this.anyInput = true; this.lastActive = performance.now(); }
      this._pad = pad;
    } else this._pad = null;
    this.padPrev = this.padState; this.padState = padS;

    const ml = Math.hypot(mx, my); if (ml > 1) { mx /= ml; my /= ml; }
    this.move.x = mx; this.move.y = my;
    this.look.x = lx; this.look.y = this.invertY ? -ly : ly;
  }

  markActive() { this.anyInput = true; this.lastActive = performance.now(); }
  down(a) { return !!this.state[a]; }
  get idleSeconds() { return (performance.now() - this.lastActive) / 1000; }
  pressed(a) { return (!!this.state[a] && !this.prev[a]) || (!!this.padState[a] && !this.padPrev[a]); }
  released(a) { return !this.state[a] && !!this.prev[a]; }
  consume(a) { this.state[a] = false; }
  anyPressed() { for (const k in this.state) if (this.state[k] && !this.prev[k]) return true; return false; }

  rumble(strong = 0.5, weak = 0.5, ms = 80) {
    const pad = this._pad; if (!pad) return;
    const act = pad.vibrationActuator || (pad.hapticActuators && pad.hapticActuators[0]);
    if (!act || !act.playEffect) return;
    try { act.playEffect('dual-rumble', { duration: ms, strongMagnitude: clamp(strong, 0, 1), weakMagnitude: clamp(weak, 0, 1) }); } catch (e) { /* ignore */ }
  }
}

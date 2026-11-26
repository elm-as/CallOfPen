// On-screen controls for phones and tablets, drawn in the same pen-on-paper hand as the rest.
//
// Nothing here knows anything about the game: every control writes into the same action flags the
// keyboard and the pad already write into (input.touchKeys), plus a move vector and a look delta.
// That is why the whole port is additive — player.js, weapons.js and the rest never learn that a
// finger is driving them.
//
// Pointer events are used rather than touch events so one code path covers finger, pen and a
// touchscreen laptop, and so each control can capture its own pointer id and stop caring about
// the others. Two fingers on two controls therefore never interfere.

const STICK_R = 52;          // px the nub can travel from where the thumb landed
const STICK_DEAD = 0.14;     // below this the stick reads as centred
const SPRINT_AT = 0.85;      // push the stick this far and you are running, so there is no button

// The whole thumb pad in one table. `side`, `x`, `y` and `size` are in units of --tcb measured
// from the bottom corner named by `side`, and they are written as inline styles at build time —
// so this is the single place the layout lives, it can be checked without a browser, and moving a
// button is one number. What CSS keeps is only how a button looks.
//
// The rule the numbers obey: nothing reaches more than ~3.8 units in from its corner and nothing
// climbs past ~3.4 units, which leaves the top half and the middle of the screen free to drag on.
const BUTTONS = [
  { id: 'fire',    label: 'TIR',     cls: 'tc-fire',   side: 'right', x: 0,    y: 0.55, size: 1.45 },
  { id: 'aim',     label: 'VISER',   cls: 'tc-aim',    side: 'right', x: 1.62, y: 1.53, size: 1.0 },
  { id: 'jump',    label: 'SAUT',    cls: 'tc-jump',   side: 'right', x: 1.66, y: 0,    size: 1.08 },
  { id: 'crouch',  label: 'GLISSE',  cls: 'tc-slide',  side: 'right', x: 2.92, y: 0.2,  size: 0.86 },
  { id: 'grapple', label: 'GRAPPIN', cls: 'tc-grap',   side: 'right', x: 2.82, y: 1.17, size: 0.95 },
  { id: 'reload',  label: 'RECH.',   cls: 'tc-reload', side: 'left',  x: 0,    y: 1.5,  size: 0.8 },
  { id: 'grenade', label: 'GREN.',   cls: 'tc-nade',   side: 'left',  x: 0.88, y: 2.05, size: 0.8 },
  { id: 'melee',   label: 'RÈGLE',   cls: 'tc-melee',  side: 'left',  x: 0,    y: 2.6,  size: 0.8 },
  { id: 'armor',   label: 'BLIND.',  cls: 'tc-armor',  side: 'left',  x: 0.88, y: 1.0,  size: 0.8 },
];
// la table est exportée pour que la disposition puisse être mesurée sans navigateur
export const BUTTONS_FOR_TEST = BUTTONS;
// the inline style that puts one button where the table says
export function buttonStyle(b) {
  const u = (n) => `calc(var(--tcb) * ${n})`;
  return `${b.side}:calc(var(--pad) + ${u(b.x)});bottom:calc(var(--pad) + ${u(b.y)});width:${u(b.size)};height:${u(b.size)}`;
}

export class TouchControls {
  constructor(input, root) {
    this.input = input; this.root = root; this.enabled = false; this.built = false;
    this.stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
    this.look = { id: null, lx: 0, ly: 0 }; this._lastX = 0; this._lastY = 0;
    this.el = {};
    this.onPause = null; this.onSlot = null; this.onFullscreen = null;
    this._slotKey = '';
  }

  // Built on demand, the first time a finger actually touches the screen, so a desktop that
  // happens to report a touch digitiser never gets a thumb pad it did not ask for.
  build() {
    if (this.built) return; this.built = true;
    const d = document.createElement('div'); d.className = 'tc'; d.id = 'tc';
    d.innerHTML = `
      <div class="tc-lookzone" id="tcLook"></div>
      <div class="tc-stickzone" id="tcStick"><div class="tc-base" id="tcBase"><i class="tc-nub" id="tcNub"></i></div></div>
      <div class="tc-btns">${BUTTONS.map((b) => `<button type="button" class="tc-b ${b.cls}" style="${buttonStyle(b)}" data-a="${b.id}">${b.label}</button>`).join('')}</div>
      <div class="tc-slots" id="tcSlots"></div>
      <button type="button" class="tc-pause" id="tcPause" aria-label="pause">II</button>
      <button type="button" class="tc-fs" id="tcFs" aria-label="plein écran">⛶</button>`;
    this.root.appendChild(d);
    this.el.wrap = d;
    this.el.look = d.querySelector('#tcLook');
    this.el.stickZone = d.querySelector('#tcStick');
    this.el.base = d.querySelector('#tcBase');
    this.el.nub = d.querySelector('#tcNub');
    this.el.slots = d.querySelector('#tcSlots');

    // ---- the look area: any finger that starts here turns the camera ----
    const L = this.el.look;
    L.addEventListener('pointerdown', (e) => {
      if (this.look.id !== null) return;
      this.look.id = e.pointerId; this._lastX = e.clientX; this._lastY = e.clientY;
      L.setPointerCapture(e.pointerId); e.preventDefault();
    });
    // The delta is worked out here rather than read from movementX: a touch pointer reports
    // movementX as 0 on a good many mobile browsers, and seeding from the press means the very
    // first millimetre of a swipe already turns the camera.
    L.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.look.id) return;
      this.look.lx += e.clientX - this._lastX; this.look.ly += e.clientY - this._lastY;
      this._lastX = e.clientX; this._lastY = e.clientY;
      e.preventDefault();
    });
    const endLook = (e) => {
      if (e.pointerId !== this.look.id) return;
      this.look.id = null; this._lastX = 0; this._lastY = 0;
    };
    L.addEventListener('pointerup', endLook); L.addEventListener('pointercancel', endLook);

    // ---- the stick: it appears wherever the left thumb lands, which is where it wants to be ----
    const S = this.el.stickZone;
    S.addEventListener('pointerdown', (e) => {
      if (this.stick.id !== null) return;
      this.stick.id = e.pointerId; S.setPointerCapture(e.pointerId);
      this.stick.ox = e.clientX; this.stick.oy = e.clientY; this.stick.x = 0; this.stick.y = 0;
      const r = this.root.getBoundingClientRect();
      this.el.base.style.left = (e.clientX - r.left) + 'px';
      this.el.base.style.top = (e.clientY - r.top) + 'px';
      this.el.base.classList.add('on'); this.el.nub.style.transform = 'translate(-50%, -50%)';
      e.preventDefault();
    });
    S.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.stick.id) return;
      let dx = e.clientX - this.stick.ox, dy = e.clientY - this.stick.oy;
      const len = Math.hypot(dx, dy);
      if (len > STICK_R) { dx = dx / len * STICK_R; dy = dy / len * STICK_R; }
      this.stick.x = dx / STICK_R; this.stick.y = dy / STICK_R;
      this.el.nub.style.transform = `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px))`;
      e.preventDefault();
    });
    const endStick = (e) => {
      if (e.pointerId !== this.stick.id) return;
      this.stick.id = null; this.stick.x = 0; this.stick.y = 0;
      this.el.base.classList.remove('on');
    };
    S.addEventListener('pointerup', endStick); S.addEventListener('pointercancel', endStick);

    // ---- action buttons: each one owns its pointer, so a slide off the edge still releases ----
    for (const b of d.querySelectorAll('.tc-b')) {
      const act = b.dataset.a;
      b.addEventListener('pointerdown', (e) => {
        b.setPointerCapture(e.pointerId); b.classList.add('down');
        this.input.touchKeys[act] = true; this.input.touchPulse[act] = true; this.input.markActive();
        e.preventDefault(); e.stopPropagation();
      });
      const up = (e) => {
        b.classList.remove('down'); this.input.touchKeys[act] = false;
        // a tap-only button is released on the next frame so a single frame of "pressed" is seen
        e.preventDefault(); e.stopPropagation();
      };
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    // le plein écran se demande depuis un vrai appui : beaucoup de navigateurs mobiles refusent
    // la demande faite au tout premier contact, alors on laisse un bouton pour la reprendre
    const fs = d.querySelector('#tcFs');
    fs.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (this.onFullscreen) this.onFullscreen(); });
    this.el.fs = fs;
    const pause = d.querySelector('#tcPause');
    pause.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (this.onPause) this.onPause(); });

    this.el.slots.addEventListener('pointerdown', (e) => {
      const s = e.target.closest('[data-slot]'); if (!s) return;
      e.preventDefault(); e.stopPropagation();
      if (this.onSlot) this.onSlot(Number(s.dataset.slot));
    });

    this.setVisible(this.enabled);
  }

  // the weapon strip doubles as the switcher: tap a weapon to hold it
  setSlots(slots, active) {
    if (!this.built) return;
    const key = slots.map((s) => s.name + (s.empty ? '!' : '')).join('|') + '#' + active;
    if (key === this._slotKey) return; this._slotKey = key;
    this.el.slots.innerHTML = slots.map((s, i) =>
      `<button type="button" data-slot="${i}" class="tc-slot${i === active ? ' on' : ''}${s.empty ? ' empty' : ''}"><b>${i + 1}</b>${s.name}</button>`).join('');
  }

  setVisible(on) {
    this.enabled = on;
    if (this.built) this.el.wrap.classList.toggle('on', !!on);
    if (!on) { this.input.touchKeys = {}; this.input.touchPulse = {}; this.stick.x = 0; this.stick.y = 0; this.stick.id = null; this.look.id = null; if (this.built) this.el.base.classList.remove('on'); }
  }

  // Called once a frame by Input: hands over the stick vector, the accumulated look delta, and
  // the sprint that comes free with pushing the stick all the way.
  sample() {
    const s = this.stick; let x = s.x, y = -s.y;
    const len = Math.hypot(x, y);
    if (len < STICK_DEAD) { x = 0; y = 0; }
    else { const k = (len - STICK_DEAD) / (1 - STICK_DEAD) / len; x *= k; y *= k; }
    const out = { x, y, sprint: len > SPRINT_AT, lx: this.look.lx, ly: this.look.ly };
    this.look.lx = 0; this.look.ly = 0;
    return out;
  }
}

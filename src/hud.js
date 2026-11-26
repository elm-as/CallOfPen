// DOM heads-up display drawn in "pen" style (multiplied over the paper canvas).
import * as THREE from 'three';
import { playHitmarkerSound } from './cod-audio.js';

const _vPing = new THREE.Vector3();

export class HUD {
  constructor(root) {
    this.root = root;
    root.innerHTML = `
      <div class="scope" id="scope"><div class="mask"></div><div class="ring"></div><div class="cx"></div><div class="cy"></div><div class="dot"></div></div>
      <div class="focus-meter" id="focusmeter"><div class="fm-label">RÈGLE</div><div class="fm-tube"><div class="fm-fill" id="fmfill"></div><i class="fm-f1"></i><i class="fm-f2"></i><i class="fm-f3"></i></div><div class="fm-ready" id="fmready">FRAPPE PRÊTE</div></div>
      <div class="smoke-overlay" id="smokeOverlay"></div>
      <div class="focus-mark" id="focusmark"><i></i><i></i><i></i><i></i></div>
      <div class="crosshair" id="crosshair"><i class="ch-t"></i><i class="ch-b"></i><i class="ch-l"></i><i class="ch-r"></i><i class="ch-dot"></i></div>
      <div class="grapple-ret" id="gret"></div><div class="gstam" id="gstam" hidden><i id="gstamfill"></i></div>
      <div class="hitmarker" id="hitmarker"><i></i><i></i></div>
      <div class="dmg-ind" id="dmg"></div>
      <div class="cod-medals" id="codMedals"></div>
      <div class="cod-radar" id="codRadar" style="display:none;"><canvas width="140" height="140"></canvas><span class="radar-label">DRONE PAPIER</span></div>
      <div class="cod-nuke-banner" id="codNuke" style="display:none;"></div>
      <div class="idle-pings" id="idlePings"></div>
      <div class="hud-tl"><div class="score">SCORE <b id="score">0</b></div><div class="combo" id="combo"></div></div>
      <div class="hud-tr"><div class="wave"><span id="wavelabel">VAGUE</span> <b id="wave">1</b></div><div class="modifier" id="modifier"></div><div class="left"><b id="left">0</b> <span id="leftsuffix">ennemis restants</span></div><div class="timer" id="timer"></div><div class="pvpscore" id="pvpscore" hidden></div></div><div class="board" id="board" hidden></div>
      <div class="bossbar" id="bossbar"><div class="bossname" id="bossname"></div><div class="bar big"><div class="fill red" id="bossfill"></div></div></div>
      <div class="hud-bl">
        <div class="cod-armor-status" id="codArmor">
          <div class="armor-label-row">
            <span class="armor-title">BLINDAGE</span>
            <span class="armor-reserves" id="armorReserves">[V] 🛡️ 3</span>
          </div>
          <div class="armor-bars">
            <div class="armor-bar"><div class="armor-fill" id="armorFill0"></div></div>
            <div class="armor-bar"><div class="armor-fill" id="armorFill1"></div></div>
            <div class="armor-bar"><div class="armor-fill" id="armorFill2"></div></div>
          </div>
          <div class="armor-insert-track"><div class="armor-insert-bar" id="armorInsertProgress"></div></div>
        </div>
        <div class="health"><span>PV</span><div class="bar"><div class="fill" id="hpfill"></div></div><span id="hpnum">100</span></div>
        <div class="ammo"><b id="mag">30</b><span id="reserve">/120</span><span class="reloading" id="reloading"></span><span class="nades" id="nades" title="grenades"></span></div>
        <div class="tally" id="tally"></div>
      </div>
      <div class="hud-br">
        <div class="cod-streaks" id="codStreaks"></div>
        <div class="slots" id="slots"></div><div class="weapon" id="weapon">FUSIL</div><div class="hint" id="hint"></div>
      </div>
      <div class="objective" id="objective" hidden><i class="obj-chap" id="objchap"></i><b id="objtext"></b><span id="objprog"></span></div>
      <div class="tip" id="tip"></div>
      <div class="message"><div class="msg-main" id="msg"></div><div class="msg-sub" id="msgsub"></div></div>
      <div class="killfeed" id="killfeed"></div>
      <div class="screen" id="screen"><div class="panel" id="panel"></div></div>`;
    const q = (id) => root.querySelector('#' + id);
    this.el = { crosshair: q('crosshair'), gret: q('gret'), hitmarker: q('hitmarker'), dmg: q('dmg'), score: q('score'), combo: q('combo'), wave: q('wave'), wavelabel: q('wavelabel'), modifier: q('modifier'), left: q('left'), leftsuffix: q('leftsuffix'), idlePings: q('idlePings'), timer: q('timer'), hpfill: q('hpfill'), hpnum: q('hpnum'), mag: q('mag'), reserve: q('reserve'), reloading: q('reloading'), tally: q('tally'), weapon: q('weapon'), hint: q('hint'), slots: q('slots'), tip: q('tip'), msg: q('msg'), msgsub: q('msgsub'), killfeed: q('killfeed'), screen: q('screen'), panel: q('panel'), nades: q('nades'), scope: q('scope'), focusmark: q('focusmark'), focusmeter: q('focusmeter'), fmfill: q('fmfill'), bossbar: q('bossbar'), bossname: q('bossname'), bossfill: q('bossfill'), pvpscore: q('pvpscore'), board: q('board'), gstam: q('gstam'), gstamfill: q('gstamfill'), objective: q('objective'), objchap: q('objchap'), objtext: q('objtext'), objprog: q('objprog'), codMedals: q('codMedals'), codRadar: q('codRadar'), codStreaks: q('codStreaks'), codNuke: q('codNuke'), codArmor: q('codArmor'), smokeOverlay: q('smokeOverlay') };
    this._msgT = 0; this._scope = false; this._nades = -1; this._pad = false; this._touch = false; this._layout = null; this.onDevice = null; this._fmShow = false; this._fmFrac = -1; this._fmReady = false; this._lastTally = -1; this._lastSlots = ''; this._ads = false; this._mode = ''; this.onScreenClick = null; this._tipT = 0;
    this.onSlotClick = null;
    const triggerSlot = (e) => {
      const s = e.target.closest('.slot');
      if (s && this.onSlotClick) {
        const idx = Number(s.dataset.idx);
        if (!isNaN(idx)) this.onSlotClick(idx);
      }
    };
    this.el.slots.addEventListener('click', triggerSlot);
    this.el.slots.addEventListener('pointerdown', triggerSlot);
    this.el.screen.addEventListener('click', () => { if (this.onScreenClick) this.onScreenClick(); });
  }
  // katana charge gauge: fills with katana kills, catches fire when a focus slash is ready
  setFocusMeter(show, frac, ready, label = 'RÈGLE') {
    const m = this.el.focusmeter;
    if (show !== this._fmShow) { this._fmShow = show; m.classList.toggle('on', show); }
    if (!show) return;
    if (label !== this._fmLabel) { this._fmLabel = label; m.querySelector('.fm-label').textContent = label; }
    const f = Math.max(0, Math.min(1, frac));
    if (Math.abs(f - (this._fmFrac ?? -1)) > 0.005) { this._fmFrac = f; this.el.fmfill.style.height = (f * 100).toFixed(1) + '%'; }
    if (ready !== this._fmReady) { this._fmReady = ready; m.classList.toggle('ready', ready); }
  }
  setGrenades(n) { if (n === this._nades) return; this._nades = n; let h = ''; for (let i = 0; i < n; i++) h += '<i></i>'; this.el.nades.innerHTML = h; }
  // control labels follow whatever you touched last
  setDevice(pad) { if (pad === this._pad) return; this._pad = pad; this.root.classList.toggle('pad', pad); if (this.onDevice) this.onDevice(pad); }
  setTrackpad(on) { this._tp = on; this.root.classList.toggle('trackpad', on); }
  key(action) {
    // « se déplacer » n'est pas une touche mais quatre, et elles changent avec le clavier
    if (action === 'move' && !this._touch && !this._pad) return this.moveKeys();
    if (this._touch && TOUCH_KEYS[action]) return TOUCH_KEYS[action];
    if (this._pad) return PAD_KEYS[action] || action;
    if (this._tp && TP_KEYS[action]) return TP_KEYS[action];
    const printed = this._layout && KEY_CODES[action] ? this._layout.get(KEY_CODES[action]) : null;
    return (printed && printed.length <= 2 ? printed.toUpperCase() : printed) || KB_KEYS[action] || action;
  }
  setTouch(on) { this._touch = !!on; }
  // une Map code -> lettre imprimée, telle que le navigateur la connaît
  setLayout(map) { this._layout = map || null; }
  // les touches de déplacement telles qu'elles sont écrites sur CE clavier : ZQSD, WASD, WARS…
  moveKeys() {
    if (!this._layout) return 'WASD';
    const out = MOVE_CODES.map((c) => this._layout.get(c)).filter(Boolean);
    return out.length === 4 ? out.join('').toUpperCase() : 'WASD';
  }
  setScope(on) { if (on === this._scope) return; this._scope = on; this.el.scope.classList.toggle('on', on); }
  setFocusMark(x, y) {
    const m = this.el.focusmark;
    if (x == null) { m.classList.remove('on'); return; }
    m.classList.add('on'); m.style.transform = `translate(${x.toFixed(0)}px, ${y.toFixed(0)}px)`;
  }
  setSpread(px) { this.el.crosshair.style.setProperty('--s', px.toFixed(1) + 'px'); }
  setCrosshairMode(mode) { this._mode = mode; this._applyCross(); }
  setAds(on) { if (on === this._ads) return; this._ads = on; this._applyCross(); }
  _applyCross() { this.el.crosshair.className = 'crosshair ' + this._mode + (this._ads ? ' ads' : ''); }
  setGrappleStamina(f) { const show = f < 0.995; if (this.el.gstam.hidden === show) this.el.gstam.hidden = !show; if (show) { this.el.gstamfill.style.width = (f * 100).toFixed(0) + '%'; this.el.gstam.classList.toggle('low', f < 0.2); } }
  grappleTarget(state) { this.el.gret.className = 'grapple-ret' + (state === 1 ? ' on' : state === 2 ? ' on attached' : ''); }
  hitmarker(kill = false, crit = false) {
    const h = this.el.hitmarker;
    h.className = 'hitmarker' + (kill ? ' kill' : '') + (crit ? ' crit' : '');
    void h.offsetWidth;
    h.classList.add('show');
    playHitmarkerSound(kill, crit);
  }
  setAmmo(mag, reserve, magSize, reloading = false) {
    this.el.mag.textContent = mag; this.el.reserve.textContent = '/' + reserve; this.el.reloading.textContent = reloading ? ' rechargement…' : '';
    if (mag !== this._lastTally) { this._lastTally = mag; let s = ''; for (let i = 0; i < Math.min(mag, 40); i++) s += '<i></i>'; this.el.tally.innerHTML = s; }
  }
  setKatana() { this.el.mag.textContent = '∞'; this.el.reserve.textContent = ''; this.el.reloading.textContent = ''; if (this._lastTally !== -1) { this.el.tally.innerHTML = ''; this._lastTally = -1; } }
  setSlots(slots) {
    const key = slots.map((s) => `${s.name}|${s.active ? 1 : 0}|${s.ammo}`).join(';'); if (key === this._lastSlots) return; this._lastSlots = key;
    this.el.slots.innerHTML = slots.map((s, i) => `<div class="slot${s.active ? ' active' : ''}${s.empty ? ' empty' : ''}" data-idx="${i}"><span class="num">${i + 1}</span>${s.name}<span class="sammo">${s.ammo}</span></div>`).join('');
  }
  setHealth(hp, max) { const f = Math.max(0, hp / max); this.el.hpfill.style.width = (f * 100).toFixed(1) + '%'; this.el.hpnum.textContent = Math.ceil(hp); this.root.classList.toggle('low', f < 0.3); }
  setBoard(html) { const on = !!html; this.el.board.hidden = !on; if (on) this.el.board.innerHTML = html; }
  setPvpScore(html) { const on = !!html; this.el.pvpscore.hidden = !on; if (on) this.el.pvpscore.innerHTML = html; this.el.wave.parentElement.hidden = on; this.el.left.parentElement.hidden = on; }
  setWaveLabel(t) { if (this.el.wavelabel.textContent !== t) this.el.wavelabel.textContent = t; }
  setWave(n, left) {
    this.el.wave.textContent = n;
    this.el.left.textContent = left;
    if (this.el.leftsuffix) {
      this.el.leftsuffix.textContent = left <= 1 ? 'ennemi restant' : 'ennemis restants';
    }
  }
  setModifier(text) { this.el.modifier.textContent = text || ''; }
  // l'objectif du scénario : le chapitre, ce qu'il faut faire, et où on en est
  setObjective(chapter, text, prog) {
    const on = !!text; this.el.objective.hidden = !on; if (!on) return;
    if (this.el.objchap.textContent !== chapter) this.el.objchap.textContent = chapter || '';
    if (this.el.objtext.textContent !== text) this.el.objtext.textContent = text;
    if (this.el.objprog.textContent !== prog) this.el.objprog.textContent = prog || '';
  }
  setTimer(text) { this.el.timer.textContent = text || ''; }
  setScore(score, combo) { this.el.score.textContent = score; this.el.combo.textContent = combo > 1 ? 'combo ×' + combo : ''; }
  setWeapon(name, hint) { this.el.weapon.textContent = name; this.el.hint.textContent = hint || ''; }
  setBoss(name, frac) { if (frac == null) { this.el.bossbar.classList.remove('show'); return; } this.el.bossbar.classList.add('show'); this.el.bossname.textContent = name; this.el.bossfill.style.width = (Math.max(0, frac) * 100).toFixed(1) + '%'; }
  tip(text, dur = 5) { this.el.tip.innerHTML = text; this.el.tip.classList.add('show'); this._tipT = dur; }
  message(main, sub = '', dur = 2.2) { const m = this.el.msg; m.textContent = main; m.classList.remove('show'); void m.offsetWidth; m.classList.add('show'); this.el.msgsub.textContent = sub; this._msgT = dur; }
  kill(text, pts) {
    const d = document.createElement('div'); d.innerHTML = pts > 0 ? `${text} <span class="pts">+${pts}</span>` : text; this.el.killfeed.appendChild(d);
    setTimeout(() => d.remove(), 1700); while (this.el.killfeed.children.length > 6) this.el.killfeed.firstChild.remove();
  }
  damageFrom(angle) { const i = document.createElement('i'); i.style.transform = `rotate(${(angle * 180 / Math.PI).toFixed(1)}deg)`; this.el.dmg.appendChild(i); setTimeout(() => i.remove(), 1000); }
  showScreen(html) { this.el.panel.innerHTML = html; this.el.screen.classList.add('show'); }
  hideScreen() { this.el.screen.classList.remove('show'); }
  setGameplayVisible(v) { this.root.classList.toggle('nogame', !v); }
  update(dt) {
    if (this._msgT > 0) { this._msgT -= dt; if (this._msgT <= 0) { this.el.msg.classList.remove('show'); this.el.msgsub.textContent = ''; } }
    if (this._tipT > 0) { this._tipT -= dt; if (this._tipT <= 0) this.el.tip.classList.remove('show'); }
  }
  updateIdlePings(enemies, camera) {
    if (!this.el.idlePings) return;
    const idles = enemies ? enemies.filter((e) => e.alive && e.isIdle) : [];
    if (!idles.length) {
      if (this.el.idlePings.children.length) this.el.idlePings.innerHTML = '';
      return;
    }
    const w = window.innerWidth, h = window.innerHeight;
    let html = '';
    for (const e of idles) {
      _vPing.copy(e.center); _vPing.y += 1.8;
      const dist = Math.round(e.center.distanceTo(camera.position));
      _vPing.project(camera);
      const inFront = _vPing.z < 1;
      let x = (_vPing.x * 0.5 + 0.5) * w;
      let y = (-_vPing.y * 0.5 + 0.5) * h;
      if (!inFront) { x = w - x; y = h - y; }
      const pad = 40;
      const clampedX = Math.max(pad, Math.min(w - pad, x));
      const clampedY = Math.max(pad, Math.min(h - pad, y));
      const isEdge = clampedX !== x || clampedY !== y || !inFront;
      html += `<div class="idle-ping${isEdge ? ' edge' : ''}" style="left:${clampedX.toFixed(0)}px;top:${clampedY.toFixed(0)}px;"><div class="idle-ping-box"><div class="idle-ping-icon"></div><span class="idle-ping-dist">${dist}m</span></div></div>`;
    }
    this.el.idlePings.innerHTML = html;
  }
}

// Les liaisons sont physiques : e.code nomme l'EMPLACEMENT de la touche d'après un clavier
// QWERTY, pas la lettre imprimée dessus. Sur un AZERTY, la touche marquée A envoie donc KeyQ.
// Le jeu marchait déjà correctement — il l'affichait mal, et disait « appuie sur Q » pour une
// action posée sur la touche que ce clavier-là marque A (et où Q veut dire « pas de côté »).
// On garde donc les liaisons physiques et on demande au navigateur ce qui est écrit sur la touche.
export const KEY_CODES = { jump: 'Space', sprint: 'ShiftLeft', slide: 'KeyC', dash: 'KeyX', grapple: 'KeyQ',
  melee: 'KeyF', reload: 'KeyR', grenade: 'KeyG', pause: 'KeyP', confirm: 'Space', score: 'Tab', music: 'KeyM' };
// ce qu'on affiche si le navigateur ne sait pas répondre (Firefox, Safari) : les libellés QWERTY
export const KB_KEYS = { move: 'WASD', slots: '1-5', fire: 'clic G', aim: 'clic D', block: 'clic D', jump: 'Espace', sprint: 'Maj', slide: 'C', dash: 'X', grapple: 'Q', melee: 'F', reload: 'R', grenade: 'G', focus: 'les deux boutons souris', next: 'molette', pause: 'P', confirm: 'Espace', score: 'Tab', music: 'M' };
// les quatre touches de déplacement, dans l'ordre avant / gauche / arrière / droite
export const MOVE_CODES = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
// what changes on a trackpad
export const TP_KEYS = { aim: 'Maj', block: 'Maj', sprint: 'W W' };
// au doigt, les astuces nomment les boutons à l'écran, pas des touches
export const TOUCH_KEYS = { move: 'le stick', slots: 'la barre du bas', fire: 'TIR', aim: 'VISER', block: 'VISER', jump: 'SAUT', sprint: 'le stick à fond',
  slide: 'GLISSE', dash: 'GLISSE', grapple: 'GRAPPIN', melee: 'RÈGLE', reload: 'RECH.', grenade: 'GREN.',
  focus: 'VISER + TIR', next: 'la barre du haut', pause: 'II', confirm: 'l’écran', score: 'II' };
export const PAD_KEYS = { move: 'stick gauche', slots: '△', fire: 'R2', aim: 'L2', block: 'L2', jump: '✕', sprint: 'L3', slide: '○', dash: '○', grapple: 'L1', melee: 'R1', reload: '□', grenade: 'R3', focus: 'L2 + R2', next: '△', pause: 'Options', confirm: '✕', score: 'Create' };
export function controlsHTML(hud) {
  const k = (a) => hud.key(a);
  const mv = hud.moveKeys();
  return `
<div class="cols">
  <div><div class="colhead">SOURIS + CLAVIER</div>
    <div class="tpoff"><b>${mv}</b> se déplacer &nbsp; <b>Souris</b> viser &nbsp; <b>${k('sprint')}</b> sprinter</div>
    <div class="tpon"><b>${mv}</b> se déplacer &nbsp; <b>Souris</b> viser &nbsp; <b>double avant</b> sprinter</div>
    <div class="tpoff"><b>Clic G</b> tirer / trancher &nbsp; <b>Clic D</b> viser / bloquer</div>
    <div class="tpon"><b>Clic G</b> tirer / trancher &nbsp; <b>Maj</b> (ou clic D) viser / bloquer</div>
    <div><b>${k('jump')}</b> sauter — encore contre un mur = saut mural, encore en l’air = double saut</div>
    <div><b>${k('slide')} / Ctrl</b> glissade au sol · dash en l’air</div>
    <div><b>${k('grapple')}</b> grappin : tape pour te balancer, maintiens pour treuiller, saute pour te détacher</div>
    <div><b>${k('grapple')}</b> sur quelqu’un : tu le tires à toi</div>
    <div><b>${k('melee')}</b> coup de règle rapide &nbsp; <b>${k('reload')}</b> recharger &nbsp; <b>${k('music')}</b> musique</div>
    <div><b>${k('grenade')}</b> grenade &nbsp; <b>B</b> fumigène &nbsp; <b>V</b> insérer armure &nbsp; <b>T</b> killstreak</div>
    <div><b>Double Maj</b> Sprint Tactique (+35% vitesse) &nbsp; <b>${k('score')}</b> scores &nbsp; <b>${k('pause')}</b> pause</div>
    <div><b>Les deux boutons souris</b> frappe de règle quand la jauge est pleine</div>
    <div><b>1-5 / molette</b> armes · fusil · pompe · sniper · compas · règle en acier</div>
  </div>
  <div><div class="colhead">MANETTE PS5</div>
    <div><b>Stick G</b> se déplacer &nbsp; <b>Stick D</b> viser &nbsp; <b>L3</b> sprint &nbsp; <b>double L3</b> sprint tactique</div>
    <div><b>R2</b> tirer / trancher &nbsp; <b>L2</b> viser / bloquer</div>
    <div><b>✕</b> sauter &nbsp; <b>○</b> glissade · dash aérien</div>
    <div><b>L1</b> grappin (maintiens pour treuiller, ✕ pour te détacher)</div>
    <div><b>L2 + R2</b> frappe de règle quand la jauge est pleine</div>
    <div><b>R1</b> coup de règle rapide, puis retour à ton arme</div>
    <div><b>□</b> recharger &nbsp; <b>△</b> arme suivante</div>
    <div><b>R3 / croix haut</b> grenade &nbsp; <b>croix bas</b> insérer plaques d'armure</div>
    <div><b>Create</b> tableau des scores &nbsp; <b>Options</b> pause</div>
  </div>
</div>`;
}

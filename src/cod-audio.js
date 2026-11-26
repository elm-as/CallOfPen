// Procedural WebAudio sound effects for Call of Pen: Modern Paper (Call of Duty feel).
import { audio } from './audio.js';

/**
 * Joue le son emblématique de hitmarker Call of Duty (clic tranchant et gratifiant).
 * @param {boolean} [isKill=false] - Indique si le tir a éliminé la cible.
 * @param {boolean} [isCrit=false] - Indique un tir critique à la tête.
 */
export function playHitmarkerSound(isKill = false, isCrit = false) {
  if (!audio.ctx) return;
  const ctx = audio.ctx;
  const t0 = ctx.currentTime;

  // Clic métallique sec haute fréquence (le "tick" CoD)
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  const filter = ctx.createBiquadFilter();

  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(isCrit ? 3200 : 2600, t0);
  filter.Q.setValueAtTime(4, t0);

  osc.type = isCrit ? 'sawtooth' : 'triangle';
  osc.frequency.setValueAtTime(isCrit ? 2200 : 1800, t0);
  osc.frequency.exponentialRampToValueAtTime(isCrit ? 600 : 400, t0 + 0.035);

  const gain = isKill ? 0.45 : isCrit ? 0.38 : 0.28;
  env.gain.setValueAtTime(gain, t0);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + (isKill ? 0.07 : 0.04));

  osc.connect(filter);
  filter.connect(env);
  env.connect(audio.master || ctx.destination);

  osc.start(t0);
  osc.stop(t0 + 0.08);

  // Si c'est un kill, on ajoute un impact sourd en basse pour le punch
  if (isKill) {
    const sub = ctx.createOscillator();
    const subEnv = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(140, t0);
    sub.frequency.exponentialRampToValueAtTime(35, t0 + 0.12);

    subEnv.gain.setValueAtTime(0.35, t0);
    subEnv.gain.exponentialRampToValueAtTime(0.001, t0 + 0.12);

    sub.connect(subEnv);
    subEnv.connect(audio.master || ctx.destination);
    sub.start(t0);
    sub.stop(t0 + 0.13);
  }
}

/**
 * Joue l'accord ascendant de récompense / médaille ou gain d'XP.
 * @param {number} [tier=1] - 1 pour kill normal, 2 pour headshot, 3 pour grosse série.
 */
export function playMedalSound(tier = 1) {
  if (!audio.ctx) return;
  const ctx = audio.ctx;
  const t0 = ctx.currentTime;
  const notes = tier >= 3 ? [523.25, 659.25, 783.99, 1046.50] : tier === 2 ? [440, 554.37, 659.25] : [392, 523.25];

  notes.forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    const start = t0 + i * 0.045;
    const dur = 0.14;

    osc.type = tier >= 3 ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(freq, start);

    env.gain.setValueAtTime(0.001, start);
    env.gain.linearRampToValueAtTime(0.18, start + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    osc.connect(env);
    env.connect(audio.master || ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  });
}

/**
 * Joue le double bip radio tactique lorsqu'un killstreak est disponible.
 */
export function playStreakReadySound() {
  if (!audio.ctx) return;
  const ctx = audio.ctx;
  const t0 = ctx.currentTime;

  [
    { freq: 880, start: 0, dur: 0.06 },
    { freq: 1174.66, start: 0.09, dur: 0.12 },
  ].forEach(({ freq, start, dur }) => {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    const st = t0 + start;

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, st);

    env.gain.setValueAtTime(0.001, st);
    env.gain.linearRampToValueAtTime(0.24, st + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, st + dur);

    osc.connect(env);
    env.connect(audio.master || ctx.destination);
    osc.start(st);
    osc.stop(st + dur + 0.02);
  });
}

/**
 * Joue le bip sonar / balayage radar du Drone Papier (UAV).
 */
export function playUavPingSound() {
  if (!audio.ctx) return;
  const ctx = audio.ctx;
  const t0 = ctx.currentTime;

  const osc = ctx.createOscillator();
  const env = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(740, t0);
  osc.frequency.exponentialRampToValueAtTime(980, t0 + 0.09);

  env.gain.setValueAtTime(0.001, t0);
  env.gain.linearRampToValueAtTime(0.14, t0 + 0.015);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);

  osc.connect(env);
  env.connect(audio.master || ctx.destination);
  osc.start(t0);
  osc.stop(t0 + 0.24);
}

/**
 * Joue la sirène d'alarme de compte à rebours Tipp-Ex Nucléaire.
 */
export function playNukeAlarmSound() {
  if (!audio.ctx) return;
  const ctx = audio.ctx;
  const t0 = ctx.currentTime;

  const osc = ctx.createOscillator();
  const env = ctx.createGain();

  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(650, t0);
  osc.frequency.linearRampToValueAtTime(450, t0 + 0.35);

  env.gain.setValueAtTime(0.001, t0);
  env.gain.linearRampToValueAtTime(0.25, t0 + 0.04);
  env.gain.exponentialRampToValueAtTime(0.001, t0 + 0.4);

  osc.connect(env);
  env.connect(audio.master || ctx.destination);
  osc.start(t0);
  osc.stop(t0 + 0.42);
}

/**
 * Joue le son feutré d'un tir avec silencieux Tipp-Ex.
 */
export function playSilencedShotSound() {
  if (!audio.ctx) return;
  const ctx = audio.ctx;
  const t0 = ctx.currentTime;

  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  const filter = ctx.createBiquadFilter();

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(680, t0);
  filter.frequency.exponentialRampToValueAtTime(140, t0 + 0.08);

  osc.type = 'triangle';
  osc.frequency.setValueAtTime(280, t0);
  osc.frequency.exponentialRampToValueAtTime(80, t0 + 0.07);

  env.gain.setValueAtTime(0.32, t0);
  env.gain.exponentialRampToValueAtTime(0.001, t0 + 0.08);

  osc.connect(filter);
  filter.connect(env);
  env.connect(audio.master || ctx.destination);

  osc.start(t0);
  osc.stop(t0 + 0.09);
}

/**
 * Joue le son de glissement / insertion d'une plaque de carton blindé.
 */
export function playPlateInsertSound() {
  if (!audio.ctx) return;
  const ctx = audio.ctx;
  const t0 = ctx.currentTime;

  const osc = ctx.createOscillator();
  const env = ctx.createGain();

  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(180, t0);
  osc.frequency.exponentialRampToValueAtTime(320, t0 + 0.12);

  env.gain.setValueAtTime(0.01, t0);
  env.gain.linearRampToValueAtTime(0.2, t0 + 0.04);
  env.gain.exponentialRampToValueAtTime(0.001, t0 + 0.18);

  osc.connect(env);
  env.connect(audio.master || ctx.destination);
  osc.start(t0);
  osc.stop(t0 + 0.2);
}

/**
 * Joue le son de bris d'armure ("Armor Crack") lorsqu'une plaque est détruite.
 */
export function playArmorCrackSound() {
  if (!audio.ctx) return;
  const ctx = audio.ctx;
  const t0 = ctx.currentTime;

  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  const filter = ctx.createBiquadFilter();

  filter.type = 'highpass';
  filter.frequency.setValueAtTime(1400, t0);

  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(900, t0);
  osc.frequency.exponentialRampToValueAtTime(240, t0 + 0.14);

  env.gain.setValueAtTime(0.35, t0);
  env.gain.exponentialRampToValueAtTime(0.001, t0 + 0.16);

  osc.connect(filter);
  filter.connect(env);
  env.connect(audio.master || ctx.destination);

  osc.start(t0);
  osc.stop(t0 + 0.18);
}

/**
 * Joue l'ouverture percutante de la capsule fumigène d'encre.
 */
export function playSmokePopSound() {
  if (!audio.ctx) return;
  const ctx = audio.ctx;
  const t0 = ctx.currentTime;

  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(380, t0);
  osc.frequency.exponentialRampToValueAtTime(60, t0 + 0.1);

  env.gain.setValueAtTime(0.3, t0);
  env.gain.exponentialRampToValueAtTime(0.001, t0 + 0.12);

  osc.connect(env);
  env.connect(audio.master || ctx.destination);
  osc.start(t0);
  osc.stop(t0 + 0.13);
}

/**
 * Joue le sifflement pressurisé d'échappement de l'encre opaque (bruit blanc filtré).
 */
export function playSmokeHissSound() {
  if (!audio.ctx) return;
  const ctx = audio.ctx;
  const t0 = ctx.currentTime;
  const bufferSize = ctx.sampleRate * 0.8;
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = Math.random() * 2 - 1;
  }

  const noise = ctx.createBufferSource();
  noise.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(1600, t0);
  filter.frequency.exponentialRampToValueAtTime(700, t0 + 0.75);
  filter.Q.setValueAtTime(2.5, t0);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.01, t0);
  env.gain.linearRampToValueAtTime(0.24, t0 + 0.08);
  env.gain.exponentialRampToValueAtTime(0.001, t0 + 0.75);

  noise.connect(filter);
  filter.connect(env);
  env.connect(audio.master || ctx.destination);

  noise.start(t0);
  noise.stop(t0 + 0.8);
}



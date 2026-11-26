// Call of Duty style medal badges & action notifications for Call of Pen: Modern Paper.
import { playMedalSound } from './cod-audio.js';

class MedalManager {
  constructor() {
    this.container = null;
    this.lastKillTime = 0;
    this.multikillCount = 0;
    this.streakKills = 0;
    this.isFirstKill = true;
    this.activeItems = [];
  }

  /**
   * Initialise le conteneur DOM pour les médailles et popups de score.
   * @param {HTMLElement} root
   */
  init(root) {
    this.container = root;
    this.reset();
  }

  /**
   * Réinitialise les compteurs de séries de médailles (à la mort ou nouveau départ).
   */
  reset() {
    this.lastKillTime = 0;
    this.multikillCount = 0;
    this.streakKills = 0;
    this.isFirstKill = true;
    if (this.container) this.container.innerHTML = '';
    this.activeItems = [];
  }

  /**
   * Analyse une élimination et déclenche les médailles appropriées.
   * @param {object} info - Données d'élimination ({ crit, source, dist, ... })
   * @param {object} enemy - L'ennemi vaincu
   * @param {number} currentTime - performance.now() en millisecondes
   */
  recordKill(info = {}, enemy = null, currentTime = performance.now()) {
    const now = currentTime;
    const dt = (now - this.lastKillTime) / 1000;
    this.lastKillTime = now;
    this.streakKills++;

    // Calcul du multi-kill (fenêtre de 3.2 secondes)
    if (dt < 3.2 && dt > 0) {
      this.multikillCount++;
    } else {
      this.multikillCount = 1;
    }

    // 1. Élimination standard
    this.showPopup('+100 ÉLIMINATION', 'kill', 1);

    // 2. Premier sang de la partie / session
    if (this.isFirstKill) {
      this.isFirstKill = false;
      this.showMedal('PREMIER SANG', '+100', '🩸', 2);
    }

    // 3. Tir à la tête (Headshot)
    if (info.crit) {
      this.showMedal('TIR À LA TÊTE', '+50', '🎯', 2);
    }

    // 4. Multi-kills
    if (this.multikillCount === 2) {
      this.showMedal('DOUBLE ÉLIMINATION', '+50', '⚡⚡', 2);
    } else if (this.multikillCount === 3) {
      this.showMedal('TRIPLE ÉLIMINATION', '+75', '⚡⚡⚡', 3);
    } else if (this.multikillCount >= 4) {
      this.showMedal('MULTI-ÉLIMINATION', '+100', '🔥', 3);
    }

    // 5. Séries d'éliminations sans mourir
    if (this.streakKills === 5) {
      this.showMedal('SANGUINAIRE', '+150', '💀', 3);
    } else if (this.streakKills === 10) {
      this.showMedal('IMPITOYABLE', '+250', '☠️', 3);
    } else if (this.streakKills === 15) {
      this.showMedal('BRUTAL', '+500', '☢️', 3);
    }

    // 6. Au corps à corps / Règle en acier
    if (info.source === 'katana' || info.source === 'melee' || info.source === 'focus') {
      this.showMedal('COUP DE RÈGLE', '+75', '📏', 2);
    }

    // 7. Tir longue distance
    if (info.dist && info.dist > 28) {
      this.showMedal('LONGUE PORTÉE', '+50', '🔭', 2);
    }
  }

  /**
   * Affiche un gain de score textuel animé (façon +100 XP Call of Duty).
   * @param {string} text
   * @param {string} type
   * @param {number} tier
   */
  showPopup(text, type = 'kill', tier = 1) {
    if (!this.container) return;
    const el = document.createElement('div');
    el.className = `cod-xp-popup ${type}`;
    el.textContent = text;
    this.container.appendChild(el);

    playMedalSound(tier);

    setTimeout(() => {
      el.classList.add('fade-out');
      setTimeout(() => el.remove(), 250);
    }, 900);
  }

  /**
   * Affiche une médaille graphique d'action avec son badge.
   * @param {string} title
   * @param {string} pts
   * @param {string} icon
   * @param {number} tier
   */
  showMedal(title, pts, icon = '🎖️', tier = 2) {
    if (!this.container) return;
    const el = document.createElement('div');
    el.className = `cod-medal tier-${tier}`;
    el.innerHTML = `
      <div class="medal-icon">${icon}</div>
      <div class="medal-body">
        <div class="medal-title">${title}</div>
        <div class="medal-pts">${pts}</div>
      </div>
    `;

    this.container.appendChild(el);
    playMedalSound(tier);

    setTimeout(() => {
      el.classList.add('pop');
    }, 10);

    setTimeout(() => {
      el.classList.add('fade-out');
      setTimeout(() => el.remove(), 300);
    }, 1800);
  }
}

export const medals = new MedalManager();

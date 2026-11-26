// Armor plates system (Warzone style) on notebook paper: 3 plates (50 HP each), key [V] insertion.
import { INK } from './render.js';
import { clamp } from './util.js';
import { playPlateInsertSound, playArmorCrackSound } from './cod-audio.js';

const PLATE_HP = 50;
const MAX_PLATES = 3;
const MAX_ARMOR = PLATE_HP * MAX_PLATES; // 150 HP
const MAX_RESERVES = 5;
const INSERT_DURATION = 1.15; // secondes par plaque

/**
 * Gère le gilet pare-balles en carton renforcé et les plaques d'armure de réserve.
 */
export class ArmorSystem {
  /**
   * @param {object} ctx - Contexte global du jeu (player, hud, effects, input).
   */
  constructor(ctx) {
    this.ctx = ctx;
    this.armorHp = 150; // Démarre avec un gilet plein (3 plaques)
    this.reserves = 3;  // 3 plaques de rechange en réserve
    this.insertTimer = 0;
    this.isInserting = false;
    this.dom = {
      container: null,
      bars: [],
      reservesText: null,
      insertProgress: null,
    };
  }

  /**
   * Réinitialise l'armure lors d'un respawn ou d'une nouvelle partie.
   */
  reset() {
    this.armorHp = 150;
    this.reserves = 3;
    this.insertTimer = 0;
    this.isInserting = false;
    this.updateHUD();
  }

  /**
   * Lie les éléments du DOM créés dans le HUD.
   * @param {HTMLElement} root - Élément racine de l'affichage de l'armure.
   */
  bindDOM(root) {
    if (!root) return;
    this.dom.container = root;
    this.dom.bars = [
      root.querySelector('#armorFill0'),
      root.querySelector('#armorFill1'),
      root.querySelector('#armorFill2'),
    ].filter(Boolean);
    this.dom.reservesText = root.querySelector('#armorReserves');
    this.dom.insertProgress = root.querySelector('#armorInsertProgress');
    root.addEventListener('click', () => {
      if (this.reserves > 0 && this.armorHp < MAX_ARMOR) {
        this.completePlateInsertion();
      }
    });
    this.updateHUD();
  }

  /**
   * Met à jour la logique d'insertion de plaques à chaque frame.
   * @param {number} dt - Delta time en secondes.
   */
  update(dt) {
    const input = this.ctx.input;
    const player = this.ctx.player;
    if (!player || !player.alive) {
      this.cancelInsertion();
      return;
    }

    // Touche [4] ou PAD bas maintenu
    const wantInsert = input && (input.down('armor') || (input.keys && input.keys.armor));
    const canInsert = this.reserves > 0 && this.armorHp < MAX_ARMOR;

    if (wantInsert && canInsert) {
      this.isInserting = true;
      this.insertTimer += dt;

      if (this.insertTimer >= INSERT_DURATION) {
        this.completePlateInsertion();
      }
    } else {
      this.cancelInsertion();
    }

    this.updateHUD();
  }

  /**
   * Valide l'insertion complète d'une plaque d'armure.
   */
  completePlateInsertion() {
    if (this.reserves <= 0 || this.armorHp >= MAX_ARMOR) {
      this.cancelInsertion();
      return;
    }

    this.reserves--;
    this.armorHp = Math.min(MAX_ARMOR, this.armorHp + PLATE_HP);
    this.insertTimer = 0; // Réinitialise pour enchaîner directement si la touche reste pressée !

    playPlateInsertSound();

    if (this.ctx.hud && this.ctx.hud.tip) {
      this.ctx.hud.tip('PLAQUE D’ARMURE ÉQUIPÉE', 0.6);
    }
  }

  /**
   * Annule ou arrête l'insertion de plaque en cours.
   */
  cancelInsertion() {
    this.isInserting = false;
    this.insertTimer = 0;
  }

  /**
   * Absorbe les dégâts entrants par l'armure avant d'atteindre les points de vie.
   * @param {number} incomingDamage - Dégâts reçus.
   * @param {THREE.Vector3} [hitSource=null] - Origine du tir ou de l'impact.
   * @returns {number} Dégâts résiduels à appliquer aux PV.
   */
  absorbDamage(incomingDamage, hitSource = null) {
    if (this.armorHp <= 0) return incomingDamage;

    const hadArmor = this.armorHp > 0;
    const absorbed = Math.min(this.armorHp, incomingDamage);
    this.armorHp -= absorbed;
    const remaining = incomingDamage - absorbed;

    // Effet visuel d'encre bleue pour signifier l'absorption par la plaque
    if (this.ctx.effects && this.ctx.player) {
      const pos = hitSource ? hitSource : this.ctx.player.center;
      this.ctx.effects.strokeBurst(pos, INK.BLUE, 8, 4.5, { life: 0.25, size: 0.04 });
    }

    // Bris de plaque d'armure (Armor Crack)
    if (hadArmor && this.armorHp <= 0) {
      playArmorCrackSound();
      if (this.ctx.effects && this.ctx.player) {
        this.ctx.effects.strokeBurst(this.ctx.player.center, INK.BLUE, 18, 7.5, { life: 0.45, size: 0.06 });
      }
      if (this.ctx.hud && this.ctx.hud.tip) {
        this.ctx.hud.tip('ARMURE BRISÉE !', 1.0);
      }
    }

    this.updateHUD();
    return remaining;
  }

  /**
   * Ajoute des plaques de réserve dans la sacoche du joueur.
   * @param {number} [count=1] - Nombre de plaques à ramasser.
   * @returns {number} Nombre de plaques ajoutées effectivement.
   */
  addReserves(count = 1) {
    const prev = this.reserves;
    this.reserves = Math.min(MAX_RESERVES, this.reserves + count);
    const added = this.reserves - prev;
    if (added > 0 && this.ctx.hud && this.ctx.hud.tip) {
      this.ctx.hud.tip(`+${added} PLAQUE${added > 1 ? 'S' : ''} D’ARMURE`, 0.8);
    }
    this.updateHUD();
    return added;
  }

  /**
   * Met à jour l'affichage des 3 barres de plaque, du compteur de réserve et de la jauge d'insertion.
   */
  updateHUD() {
    // Mise à jour des 3 barres de plaques
    const hp = this.armorHp;
    for (let i = 0; i < 3; i++) {
      const bar = this.dom.bars[i];
      if (!bar) continue;
      const slotHp = clamp((hp - i * PLATE_HP) / PLATE_HP, 0, 1);
      bar.style.width = (slotHp * 100).toFixed(1) + '%';
    }

    // Compteur de réserve
    if (this.dom.reservesText) {
      this.dom.reservesText.textContent = `[V] 🛡️ ${this.reserves}`;
    }

    // Jauge de progression d'insertion
    if (this.dom.insertProgress) {
      if (this.isInserting) {
        const pct = clamp(this.insertTimer / INSERT_DURATION, 0, 1) * 100;
        this.dom.insertProgress.style.display = 'block';
        this.dom.insertProgress.style.width = pct.toFixed(1) + '%';
      } else {
        this.dom.insertProgress.style.display = 'none';
        this.dom.insertProgress.style.width = '0%';
      }
    }
  }
}

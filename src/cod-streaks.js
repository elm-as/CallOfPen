// Killstreaks system for Call of Pen: Modern Paper (Paper UAV, Care Package, Compass Strike, Tactical Nuke).
import * as THREE from 'three';
import { playStreakReadySound, playUavPingSound, playNukeAlarmSound } from './cod-audio.js';

export const STREAK_DEFS = [
  { id: 'uav', kills: 3, name: 'DRONE PAPIER', icon: '✈️', key: 'T', hint: 'Révèle les ennemis sur le radar pendant 25s' },
  { id: 'care_package', kills: 5, name: 'TROUSSE TACTIQUE', icon: '📦', key: 'T', hint: 'Soins max + munitions pleines + armure carton' },
  { id: 'mortar', kills: 7, name: 'FRAPPE DE COMPAS', icon: '🎯', key: '6', hint: 'Pluie de 4 compas géants en zone ciblée' },
  { id: 'nuke', kills: 15, name: 'TIPP-EX NUCLÉAIRE', icon: '☢️', key: '7', hint: 'Compte à rebours 10s puis effacement total' },
];

class KillstreakManager {
  constructor() {
    this.ctx = null;
    this.streakCount = 0;
    this.readyStreaks = [];
    this.uavTime = 0;
    this.uavPingTimer = 0;
    this.nukeCountdown = -1;
    this.nukeSirenTimer = 0;
    this.radarEl = null;
    this.radarCanvas = null;
    this.radarCtx = null;
    this.streaksHudEl = null;
    this.nukeBannerEl = null;
  }

  /**
   * Initialise le gestionnaire de killstreaks avec le contexte du jeu.
   * @param {object} ctx - Référence au jeu ({ player, enemies, world, effects, audio, hud })
   */
  init(ctx) {
    this.ctx = ctx;
    this.streakCount = 0;
    this.readyStreaks = [];
    this.uavTime = 0;
    this.nukeCountdown = -1;
  }

  /**
   * Lie les éléments du DOM pour le radar et la barre de streaks.
   */
  bindDOM(radarEl, streaksHudEl, nukeBannerEl) {
    this.radarEl = radarEl;
    this.streaksHudEl = streaksHudEl;
    this.nukeBannerEl = nukeBannerEl;

    if (radarEl) {
      this.radarCanvas = radarEl.querySelector('canvas');
      if (this.radarCanvas) {
        this.radarCtx = this.radarCanvas.getContext('2d');
      }
    }
    this.renderHud();
  }

  /**
   * Remise à zéro à la mort du joueur.
   */
  resetOnDeath() {
    this.streakCount = 0;
    this.readyStreaks = [];
    this.renderHud();
  }

  /**
   * Enregistre un kill et attribue les streaks débloqués.
   */
  recordKill() {
    this.streakCount++;
    for (const def of STREAK_DEFS) {
      if (this.streakCount === def.kills) {
        this.readyStreaks.push({ ...def });
        playStreakReadySound();
        if (this.ctx && this.ctx.hud) {
          this.ctx.hud.message(def.name + ' DISPONIBLE', `Appuie sur [${def.key}] pour déployer`, 2.2);
        }
      }
    }
    this.renderHud();
  }

  /**
   * Active un streak disponible par sa touche ou son identifiant.
   * @param {string} keyOrId
   */
  activateStreak(keyOrId) {
    const idx = this.readyStreaks.findIndex((s) => s.key === keyOrId || s.id === keyOrId);
    if (idx === -1) return false;

    const streak = this.readyStreaks.splice(idx, 1)[0];
    this.executeStreak(streak.id);
    this.renderHud();
    return true;
  }

  /**
   * Exécute l'effet spécifique du killstreak.
   * @param {string} id
   */
  executeStreak(id) {
    if (!this.ctx) return;
    const { player, enemies, hud, effects, audio } = this.ctx;

    if (id === 'uav') {
      this.uavTime = 25;
      this.uavPingTimer = 0;
      playUavPingSound();
      if (hud) hud.message('DRONE PAPIER EN VOL', 'Radar de zone activé (25s)', 2.0);
    } else if (id === 'care_package') {
      player.hp = Math.min(player.maxHp, player.hp + 80);
      player.addAmmoAll(1.0);
      if (audio.levelUp) audio.levelUp();
      if (hud) hud.message('TROUSSE TACTIQUE DÉPLOYÉE', 'Santé restaurée · Munitions max', 2.2);
      if (effects) effects.smoke(player.body.pos, new THREE.Vector3(0, 1, 0), 12, 0.6);
    } else if (id === 'mortar') {
      this.strikeCompasses();
      if (hud) hud.message('FRAPPE DE COMPAS EN COURS', 'Impacts multiples d’encre', 2.0);
    } else if (id === 'nuke') {
      this.startNuke();
    }
  }

  /**
   * Déploie la Frappe de Compas à la position ciblée.
   */
  strikeCompasses() {
    const { player, world, enemies, effects, audio } = this.ctx;
    const target = new THREE.Vector3();

    // Trouve l'impact au sol dans la ligne de mire du joueur
    const ray = new THREE.Ray(player.eye, player.forward);
    let hitPoint = null;
    if (world && world.intersect) {
      const hit = world.intersect(player.eye, player.forward, 45);
      if (hit) hitPoint = hit.point;
    }
    if (!hitPoint) {
      hitPoint = player.eye.clone().addScaledVector(player.forward, 18);
      hitPoint.y = Math.max(0, hitPoint.y);
    }

    // Lance 4 impacts espacés de 0.25s
    for (let i = 0; i < 4; i++) {
      setTimeout(() => {
        const offset = new THREE.Vector3((Math.random() - 0.5) * 8, 0, (Math.random() - 0.5) * 8);
        const pt = hitPoint.clone().add(offset);
        if (effects) {
          effects.burst(pt, 0.8);
          effects.ring(pt, new THREE.Vector3(0, 1, 0), 4.5, 0.4);
        }
        if (audio.grenadeExplode) audio.grenadeExplode(pt);
        if (enemies && enemies.damageArea) {
          enemies.damageArea(pt, 7.5, 140, { source: 'mortar', crit: false });
        }
      }, i * 280);
    }
  }

  /**
   * Déclenche le compte à rebours de 10s du Tipp-Ex Nucléaire.
   */
  startNuke() {
    this.nukeCountdown = 10;
    this.nukeSirenTimer = 0;
    if (this.ctx && this.ctx.hud) {
      this.ctx.hud.message('TIPP-EX NUCLÉAIRE DÉCLENCHÉ', 'EFFACEMENT DANS 10 SECONDES', 3.0);
    }
    playNukeAlarmSound();
  }

  /**
   * Met à jour les killstreaks actifs dans la boucle de rendu.
   * @param {number} dt - Delta time en secondes
   */
  update(dt) {
    // 1. Drone Papier (UAV) ou repérage d'ennemis immobiles
    const hasIdle = this.ctx && this.ctx.enemies && this.ctx.enemies.enemies.some((e) => e.alive && e.isIdle);
    if (this.uavTime > 0 || hasIdle) {
      if (this.uavTime > 0) {
        this.uavTime -= dt;
        this.uavPingTimer += dt;
        if (this.uavPingTimer >= 3.0) { this.uavPingTimer = 0; playUavPingSound(); }
      }
      this.renderRadar();
      if (this.radarEl) {
        this.radarEl.style.display = 'block';
        const lbl = this.radarEl.querySelector('.radar-label');
        if (lbl) lbl.textContent = this.uavTime > 0 ? 'DRONE PAPIER' : '⚠️ ENNEMI IMMOBILE';
      }
    } else {
      if (this.radarEl) this.radarEl.style.display = 'none';
    }

    // 2. Tipp-Ex Nucléaire
    if (this.nukeCountdown > 0) {
      this.nukeCountdown -= dt;
      this.nukeSirenTimer += dt;
      if (this.nukeSirenTimer >= 1.0) {
        this.nukeSirenTimer = 0;
        playNukeAlarmSound();
      }

      if (this.nukeBannerEl) {
        this.nukeBannerEl.style.display = 'block';
        this.nukeBannerEl.textContent = `⚠️ TIPP-EX NUCLÉAIRE : ${Math.ceil(this.nukeCountdown)}s`;
      }

      if (this.nukeCountdown <= 0) {
        this.detonateNuke();
      }
    } else {
      if (this.nukeBannerEl) this.nukeBannerEl.style.display = 'none';
    }
  }

  /**
   * Fait exploser le Tipp-Ex Nucléaire : wipe de tous les ennemis.
   */
  detonateNuke() {
    this.nukeCountdown = -1;
    if (!this.ctx) return;
    const { enemies, hud } = this.ctx;

    // Wipe tous les ennemis vivants
    if (enemies && enemies.enemies) {
      for (const e of enemies.enemies) {
        if (e.alive) {
          enemies.damage(e, 99999, { source: 'nuke', crit: true });
        }
      }
    }

    if (hud) {
      hud.message('LA PAGE A ÉTÉ BLANCHIE', 'Tous les ennemis ont été effacés !', 4.0);
    }
  }

  /**
   * Dessine la boussole radar avec les ennemis scannés.
   */
  renderRadar() {
    if (!this.radarCtx || !this.ctx || !this.ctx.player || !this.ctx.enemies) return;
    const rCtx = this.radarCtx;
    const w = this.radarCanvas.width;
    const h = this.radarCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const radius = w * 0.44;

    rCtx.clearRect(0, 0, w, h);

    // Fond papier avec cercle d'encre
    rCtx.strokeStyle = '#1a30c0';
    rCtx.lineWidth = 2.2;
    rCtx.beginPath();
    rCtx.arc(cx, cy, radius, 0, Math.PI * 2);
    rCtx.stroke();

    // Réticule
    rCtx.setLineDash([3, 4]);
    rCtx.beginPath();
    rCtx.moveTo(cx, cy - radius);
    rCtx.lineTo(cx, cy + radius);
    rCtx.moveTo(cx - radius, cy);
    rCtx.lineTo(cx + radius, cy);
    rCtx.stroke();
    rCtx.setLineDash([]);

    // Joueur au centre
    rCtx.fillStyle = '#1a30c0';
    rCtx.beginPath();
    rCtx.arc(cx, cy, 3.5, 0, Math.PI * 2);
    rCtx.fill();

    // Ennemis scannés (rouge)
    const player = this.ctx.player;
    const px = player.body.pos.x;
    const pz = player.body.pos.z;
    const yaw = player.yaw;
    const radarScale = radius / 38; // 38 mètres de portée

    rCtx.fillStyle = '#d02030';
    for (const e of this.ctx.enemies.enemies) {
      if (!e.alive) continue;
      if (!this.uavTime && !e.isIdle) continue;
      const dx = e.body.pos.x - px, dz = e.body.pos.z - pz;
      const rx = dx * Math.cos(-yaw) - dz * Math.sin(-yaw);
      const rz = dx * Math.sin(-yaw) + dz * Math.cos(-yaw);
      let ex = cx + rx * radarScale, ey = cy + rz * radarScale;
      const d = Math.hypot(ex - cx, ey - cy);
      if (e.isIdle && d > radius - 8) {
        ex = cx + ((ex - cx) / d) * (radius - 8);
        ey = cy + ((ey - cy) / d) * (radius - 8);
      } else if (d > radius) continue;

      rCtx.fillStyle = e.isIdle ? '#e8801a' : '#d02030';
      rCtx.beginPath();
      rCtx.arc(ex, ey, e.isIdle ? 4.5 : 3.2, 0, Math.PI * 2);
      rCtx.fill();
      if (e.isIdle) { rCtx.strokeStyle = '#d02030'; rCtx.lineWidth = 1.5; rCtx.stroke(); }
    }
  }

  /**
   * Met à jour le bandeau d'affichage des killstreaks sur le HUD.
   */
  renderHud() {
    if (!this.streaksHudEl) return;
    this.streaksHudEl.innerHTML = STREAK_DEFS.map((def) => {
      const isReady = this.readyStreaks.some((s) => s.id === def.id);
      const isNext = !isReady && this.streakCount < def.kills;
      return `
        <div class="streak-slot ${isReady ? 'ready' : ''} ${isNext ? 'next' : ''}" data-streak="${def.id}">
          <span class="streak-key">[${def.key}]</span>
          <span class="streak-icon">${def.icon}</span>
          <span class="streak-name">${def.name}</span>
          <span class="streak-cost">${isReady ? 'PRÊT' : `${this.streakCount}/${def.kills}`}</span>
        </div>
      `;
    }).join('');
  }
}

export const killstreaks = new KillstreakManager();

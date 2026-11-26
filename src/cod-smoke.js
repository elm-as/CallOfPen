// Tactical Ink Smoke Grenade (Fumigène d'Encre): blocks AI line-of-sight & obscures view.
import * as THREE from 'three';
import { INK, makeInkMaterial } from './render.js';
import { rand, clamp } from './util.js';
import { playSmokePopSound, playSmokeHissSound } from './cod-audio.js';

const SMOKE_MAX_RADIUS = 7.5;
const SMOKE_DURATION = 13.0; // secondes de persistance du nuage
const GRAVITY = 22;

const _ray = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _toCenter = new THREE.Vector3();

/**
 * Gère le déploiement des grenades fumigènes d'encre et l'obstruction visuelle / IA.
 */
export class SmokeSystem {
  /**
   * @param {object} ctx - Contexte du jeu.
   */
  constructor(ctx) {
    this.ctx = ctx;
    this.canisters = [];
    this.clouds = [];
    this.charges = 2;
    this.maxCharges = 2;
    this.cooldown = 0;
    this.overlayElement = null;

    // Géométries et matériaux partagés pour les volutes d'encre
    this.sphereGeo = new THREE.SphereGeometry(1, 10, 8);
    this.cloudMat = makeInkMaterial({ ink: INK.BLUE, fill: true, opacity: 0.88, shadeBias: -0.4 });
    this.canisterGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.28, 8);
    this.canisterMat = makeInkMaterial({ ink: INK.ORANGE, fill: true });
  }

  /**
   * Associe l'élément de superposition d'écran pour l'effet aveuglant à l'intérieur de la fumée.
   * @param {HTMLElement} overlayEl - Élément DOM couvrant l'écran.
   */
  bindDOM(overlayEl) {
    this.overlayElement = overlayEl;
  }

  /**
   * Réinitialise les fumigènes au respawn.
   */
  reset() {
    for (const c of this.canisters) {
      if (c.mesh && c.mesh.parent) c.mesh.parent.remove(c.mesh);
    }
    this.canisters.length = 0;

    for (const cl of this.clouds) {
      if (cl.group && cl.group.parent) cl.group.parent.remove(cl.group);
    }
    this.clouds.length = 0;

    this.charges = 2;
    this.cooldown = 0;
    if (this.overlayElement) this.overlayElement.style.opacity = '0';
  }

  /**
   * Lance un fumigène depuis la position des yeux du joueur vers sa direction de visée.
   */
  throwGrenade() {
    const player = this.ctx.player;
    if (!player || !player.alive || this.charges <= 0 || this.cooldown > 0) return;

    this.charges--;
    this.cooldown = 0.8;

    const startPos = player.eye.clone().addScaledVector(player.forward, 0.4);
    const vel = player.forward.clone().multiplyScalar(18).addScaledVector(player.body.vel, 0.35);
    vel.y += 3.5;

    const mesh = new THREE.Mesh(this.canisterGeo, this.canisterMat);
    mesh.position.copy(startPos);
    this.ctx.scene.add(mesh);

    this.canisters.push({
      mesh,
      pos: startPos,
      vel,
      fuse: 1.3,
      bounces: 0,
    });

    if (this.ctx.hud && this.ctx.hud.tip) {
      this.ctx.hud.tip('FUMIGÈNE D’ENCRE DÉPLOYÉ', 0.8);
    }
  }

  /**
   * Crée un nuage d'encre opaque persistant à la position indiquée.
   * @param {THREE.Vector3} position - Centre du nuage.
   */
  deploySmokeCloud(position) {
    playSmokePopSound();
    playSmokeHissSound();

    const group = new THREE.Group();
    group.position.copy(position);

    // Construction procédurale du nuage de fumée Seyès (plusieurs boules d'encre superposées)
    const puffs = [];
    const puffCount = 12;
    for (let i = 0; i < puffCount; i++) {
      const pMesh = new THREE.Mesh(this.sphereGeo, this.cloudMat);
      const offset = new THREE.Vector3(rand(-1.2, 1.2), rand(0.2, 1.8), rand(-1.2, 1.2));
      pMesh.position.copy(offset);
      const scale = rand(0.8, 1.4);
      pMesh.scale.set(scale, scale, scale);
      group.add(pMesh);
      puffs.push({ mesh: pMesh, baseScale: scale, rotSpeed: rand(-0.3, 0.3) });
    }

    this.ctx.scene.add(group);

    this.clouds.push({
      group,
      puffs,
      pos: position.clone(),
      time: 0,
      radius: 0.8,
    });

    // Éclaboussures d'encre initiales
    if (this.ctx.effects) {
      this.ctx.effects.strokeBurst(position, INK.BLUE, 24, 6, { life: 0.5, size: 0.07 });
    }
  }

  /**
   * Vérifie si un rayon entre deux points passe à travers un nuage fumigène opaque.
   * @param {THREE.Vector3} fromPos - Point de départ.
   * @param {THREE.Vector3} toPos - Point d'arrivée.
   * @returns {boolean} Vrai si la ligne de vue est coupée par la fumée.
   */
  isBlocking(fromPos, toPos) {
    if (!this.clouds.length) return false;

    _ray.subVectors(toPos, fromPos);
    const rayLength = _ray.length();
    if (rayLength < 0.1) return false;
    _dir.copy(_ray).divideScalar(rayLength);

    for (const cloud of this.clouds) {
      if (cloud.radius < 1.5) continue; // Nuage pas encore assez déployé
      _toCenter.subVectors(cloud.pos, fromPos);
      const projection = _toCenter.dot(_dir);

      if (projection > 0 && projection < rayLength) {
        const perpSq = _toCenter.lengthSq() - projection * projection;
        if (perpSq < cloud.radius * cloud.radius * 0.9) {
          return true; // Rayon intercepté par la sphère de fumée
        }
      }
    }
    return false;
  }

  /**
   * Met à jour les projectiles et nuages actifs.
   * @param {number} dt - Delta time.
   */
  update(dt) {
    this.cooldown = Math.max(0, this.cooldown - dt);

    const input = this.ctx.input;
    if (input && input.pressed('smoke')) {
      this.throwGrenade();
    }

    // Mise à jour des grenades lancées
    for (let i = this.canisters.length - 1; i >= 0; i--) {
      const c = this.canisters[i];
      c.fuse -= dt;
      c.vel.y -= GRAVITY * dt;
      c.pos.addScaledVector(c.vel, dt);

      // Collision simple avec le sol
      const floorY = this.ctx.level ? (this.ctx.level.bounds.min.y || 0) : 0;
      if (c.pos.y <= floorY + 0.15) {
        c.pos.y = floorY + 0.15;
        c.vel.y = -c.vel.y * 0.35;
        c.vel.x *= 0.6;
        c.vel.z *= 0.6;
        c.bounces++;
      }

      c.mesh.position.copy(c.pos);
      c.mesh.rotation.x += dt * 8;
      c.mesh.rotation.z += dt * 5;

      if (c.fuse <= 0 || c.bounces >= 3) {
        this.deploySmokeCloud(c.pos);
        if (c.mesh.parent) c.mesh.parent.remove(c.mesh);
        this.canisters.splice(i, 1);
      }
    }

    // Mise à jour des nuages d'encre actifs
    let playerInsideCloudDepth = 0;
    const playerEye = this.ctx.player ? this.ctx.player.eye : null;

    for (let i = this.clouds.length - 1; i >= 0; i--) {
      const cl = this.clouds[i];
      cl.time += dt;

      // Croissance du nuage au début
      if (cl.time < 1.6) {
        const growthFraction = cl.time / 1.6;
        cl.radius = 1.0 + (SMOKE_MAX_RADIUS - 1.0) * Math.sin(growthFraction * Math.PI * 0.5);
      } else {
        cl.radius = SMOKE_MAX_RADIUS;
      }

      // Échelle et rotation des volutes
      const scaleFactor = cl.radius / 3.0;
      cl.group.scale.set(scaleFactor, scaleFactor, scaleFactor);
      for (const puff of cl.puffs) {
        puff.mesh.rotation.y += puff.rotSpeed * dt;
      }

      // Calcul de la densité si le joueur a les yeux dans le nuage
      if (playerEye) {
        const dist = playerEye.distanceTo(cl.pos);
        if (dist < cl.radius) {
          const depth = 1.0 - (dist / cl.radius);
          playerInsideCloudDepth = Math.max(playerInsideCloudDepth, depth);
        }
      }

      // Disparition en fin de vie
      if (cl.time >= SMOKE_DURATION) {
        if (cl.group.parent) cl.group.parent.remove(cl.group);
        this.clouds.splice(i, 1);
      }
    }

    // Effet d'aveuglement progressif sur l'écran du joueur
    if (this.overlayElement) {
      if (playerInsideCloudDepth > 0.05) {
        const targetOpacity = clamp(playerInsideCloudDepth * 1.1, 0, 0.94);
        this.overlayElement.style.opacity = targetOpacity.toFixed(2);
      } else {
        this.overlayElement.style.opacity = '0';
      }
    }
  }
}

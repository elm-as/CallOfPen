// ============================ map: Call of Pen Warzone (Verdansk XL) ============================
// Massive open-world military paper theater inspired by Verdansk:
// - Grand Hangar & Airfield (North) with interior catwalks and roof drops
// - Radar / ATC Tower (North-East) with multi-level sniper decks and grapple ascents
// - Container Storage Yard (South-West) with tight alleyways and vertical container hops
// - Military FOB & Barracks (South-East) with fortified perimeter and sandbag chicanes
// - Open Boulevards & Crossroads with vehicle wrecks and concrete barriers for cover
// - 4 Corner Watchtowers, power poles, overhead paper planes, and abundant grapple rings.

import * as THREE from 'three';
import { INK } from './render.js';
import { rand } from './util.js';

export function buildWarzone(B, arena = false) {
  const { L, box, slab, wallX, wallZ, stairs, rail, cyl, ring, spawn, sniper, pickup, planes, addGeo, collider } = B;
  const OR = INK.ORANGE, RD = INK.RED, BK = INK.BLACK, BL = INK.BLUE, GR = INK.GREEN;

  L.key = 'warzone';
  L.playerStart.set(0, 0, 75);
  const P = arena ? 115 : 95, T = 8, PH = 28;
  L.bounds = { minX: -P, maxX: P, minZ: -P, maxZ: P };

  // Tactical graph paper style: blueprint grid with dark inks
  L.style = {
    paper: [0.955, 0.952, 0.935],
    lines: 1,
    inks: [
      [0.08, 0.16, 0.65], // Blue ink
      [0.85, 0.12, 0.16], // Red ink
      [0.16, 0.18, 0.22], // Tactical Black
      [0.92, 0.50, 0.08], // Alert Orange
      [0.12, 0.54, 0.26], // Camo Green
      [0.85, 0.35, 0.58], // Pink accent
    ],
  };

  // ---------------- 1 · Sol général et enceinte militaire ----------------
  box(0, -1, 0, 2 * P + T, 1, 2 * P + T, { ink: BL });
  // Murs d'enceinte périmétrique avec barbelés stylisés
  box(0, 0, -P, 2 * P + T, PH, T, { ink: BK });
  box(0, 0, P, 2 * P + T, PH, T, { ink: BK });
  box(-P, 0, 0, T, PH, 2 * P + T, { ink: BK });
  box(P, 0, 0, T, PH, 2 * P + T, { ink: BK });
  // Plafond invisible pour contenir le grappin et les sauts muraux extrêmes
  collider(0, 42, 0, 2 * P + 20, 6, 2 * P + 20, { noNav: true, noGrapple: true });

  // ---------------- 2 · Piste et marquages au sol ----------------
  // Piste d'atterrissage centrale (North-South)
  slab(-14, -85, 14, -15, 0.05, 0.05, { ink: BK });
  for (let z = -80; z <= -20; z += 10) slab(-0.6, z - 2.5, 0.6, z + 2.5, 0.08, 0.04, { ink: OR });
  // Lignes de séparation de boulevard (East-West)
  for (let x = -80; x <= 80; x += 10) slab(x - 2.5, 7.5, x + 2.5, 8.5, 0.08, 0.04, { ink: BL });

  // ---------------- 3 · Grand Hangar Militaire (North, x: -26..26, z: -68..-24) ----------------
  const hx1 = -26, hx2 = 26, hz1 = -68, hz2 = -24, hh = 12;
  // Dalle de sol du hangar
  slab(hx1, hz1, hx2, hz2, 0.2, 0.2, { ink: BL });
  // Murs latéraux avec ouvertures de portes de service
  wallZ(hz1, hz2, hx1, 0, hh, 0.8, [[-50, -42, 0, 4.5]], { ink: BK });
  wallZ(hz1, hz2, hx2, 0, hh, 0.8, [[-50, -42, 0, 4.5]], { ink: BK });
  // Mur arrière (Nord)
  wallX(hx1, hx2, hz1, 0, hh, 0.8, [[-4, 4, 0, 4.5]], { ink: BK });
  // Façade avant (Sud) avec baie d'accès géante pour véhicules et joueurs
  wallX(hx1, hx2, hz2, 0, hh, 0.8, [[-16, 16, 0, 9.5]], { ink: BK });
  // Toit du hangar avec verrière centrale ouverte pour saut / drop depuis le ciel
  slab(hx1, hz1, -7, hz2, hh, 0.6, { ink: BL });
  slab(7, hz1, hx2, hz2, hh, 0.6, { ink: BL });
  slab(-7, hz1, 7, hz1 + 12, hh, 0.6, { ink: BL });
  slab(-7, hz2 - 12, 7, hz2, hh, 0.6, { ink: BL });
  // Coursives intérieures métalliques (y = 5.5) le long des deux murs
  slab(hx1 + 0.8, hz1 + 2, hx1 + 4.5, hz2 - 2, 5.5, 0.3, { ink: OR });
  rail(hx1 + 4.5, hz1 + 2, hx1 + 4.5, hz2 - 2, 5.5, { ink: BK });
  slab(hx2 - 4.5, hz1 + 2, hx2 - 0.8, hz2 - 2, 5.5, 0.3, { ink: OR });
  rail(hx2 - 4.5, hz1 + 2, hx2 - 4.5, hz2 - 2, 5.5, { ink: BK });
  // Escaliers d'accès aux coursives
  stairs(hx1 + 1.2, 0, hz2 - 8, '-z', 14, 2.2, { ink: BL });
  stairs(hx2 - 3.4, 0, hz2 - 8, '-z', 14, 2.2, { ink: BL });
  // Anneaux de grappin du hangar (au centre sous la charpente et au-dessus de l'entrée)
  ring(0, 11, -46, 'z');
  ring(0, 11, -30, 'z');
  ring(-12, hh + 1.5, hz2, 'y');
  ring(12, hh + 1.5, hz2, 'y');
  ring(0, hh + 1.8, -46, 'y');

  // Couvert intérieur du hangar : piles de caisses militaires
  const buildCrateStack = (cx, cz) => {
    box(cx, 0, cz, 2.4, 1.4, 2.4, { ink: OR });
    box(cx + 2.6, 0, cz, 2.4, 1.4, 2.4, { ink: OR });
    box(cx + 1.3, 1.4, cz, 2.4, 1.4, 2.4, { ink: BK });
  };
  buildCrateStack(-12, -48);
  buildCrateStack(10, -52);

  // ---------------- 4 · Tour Radar & Contrôle ATC (North-East, x: 55, z: -45) ----------------
  const tx = 55, tz = -45;
  // Socle massif (y: 0..8)
  box(tx, 0, tz, 14, 8, 14, { ink: BK });
  slab(tx - 8, tz - 8, tx + 8, tz + 8, 8, 0.4, { ink: BL });
  rail(tx - 7.8, tz - 7.8, tx + 7.8, tz - 7.8, 8, { ink: OR });
  rail(tx - 7.8, tz + 7.8, tx + 7.8, tz + 7.8, 8, { ink: OR });
  rail(tx - 7.8, tz - 7.8, tx - 7.8, tz + 7.8, 8, { ink: OR });
  rail(tx + 7.8, tz - 7.8, tx + 7.8, tz + 7.8, 8, { ink: OR });
  // Fût de la tour (y: 8..18)
  box(tx, 8, tz, 8, 10, 8, { ink: BL });
  // Cabine de contrôle panoramique (y: 18..23)
  slab(tx - 8, tz - 8, tx + 8, tz + 8, 18, 0.5, { ink: OR });
  rail(tx - 8, tz - 8, tx + 8, tz - 8, 18, { ink: BK });
  rail(tx - 8, tz + 8, tx + 8, tz + 8, 18, { ink: BK });
  rail(tx - 8, tz - 8, tx - 8, tz + 8, 18, { ink: BK });
  rail(tx + 8, tz - 8, tx + 8, tz + 8, 18, { ink: BK });
  // Pilier central et toit de la cabine (y: 23)
  box(tx, 18, tz, 3.2, 5, 3.2, { ink: BK });
  slab(tx - 7, tz - 7, tx + 7, tz + 7, 23, 0.4, { ink: BL });
  // Antenne radar parabolique stylisée au sommet (y: 23.4..27)
  cyl(tx, 23.4, tz, 0.4, 3.6, { ink: BK });
  cyl(tx, 26, tz, 2.6, 0.5, { ink: OR });
  ring(tx, 27.5, tz, 'y');
  // Escaliers d'accès jusqu'au premier niveau
  stairs(tx - 11, 0, tz - 6, '+z', 16, 2.2, { ink: BL });
  // Anneaux de grappin sur la tour (montée rapide)
  ring(tx - 7.5, 9.5, tz, 'x');
  ring(tx + 7.5, 9.5, tz, 'x');
  ring(tx, 19.5, tz - 7.5, 'z');
  ring(tx, 19.5, tz + 7.5, 'z');
  sniper(tx - 4, 18.2, tz - 4);
  sniper(tx + 4, 18.2, tz + 4);
  pickup(tx, 18.2, tz - 3);

  // ---------------- 5 · Dédale de Conteneurs "Storage Yard" (South-West, x: -75..-30, z: 20..75) ----------------
  const container = (cx, cy, cz, rotY, ink) => {
    const w = rotY ? 10 : 4, d = rotY ? 4 : 10, h = 3.2;
    box(cx, cy, cz, w, h, d, { ink });
    // Barres de renfort et portes
    box(cx, cy + 0.1, cz, w + 0.1, 0.15, d + 0.1, { ink: BK, noCollide: true });
    box(cx, cy + h - 0.2, cz, w + 0.1, 0.15, d + 0.1, { ink: BK, noCollide: true });
  };
  // Lignes de conteneurs formant des ruelles tactiques
  container(-65, 0, 30, false, BL);
  container(-65, 3.2, 30, false, OR); // Double hauteur
  container(-57, 0, 30, false, GR);
  container(-49, 0, 30, false, BK);
  container(-49, 3.2, 30, false, BL);

  container(-68, 0, 48, true, OR);
  container(-54, 0, 48, true, BL);
  container(-54, 3.2, 48, true, BK);
  container(-40, 0, 48, true, GR);

  container(-65, 0, 66, false, BK);
  container(-57, 0, 66, false, OR);
  container(-57, 3.2, 66, false, GR);
  container(-45, 0, 66, false, BL);

  // Rampes de caisses pour escalader les conteneurs
  box(-65, 0, 22, 2.2, 1.2, 2.2, { ink: OR });
  box(-65, 1.2, 23.5, 2.2, 1.2, 2.2, { ink: BK });
  box(-49, 0, 22, 2.2, 1.6, 2.2, { ink: BL });
  // Anneaux de grappin au-dessus du Yard pour sauter de toit en toit
  ring(-65, 8.5, 30, 'z');
  ring(-49, 8.5, 30, 'z');
  ring(-54, 8.5, 48, 'x');
  ring(-57, 8.5, 66, 'z');

  // ---------------- 6 · Base Avancée Militaire "Superstore / FOB" (South-East, x: 30..75, z: 25..70) ----------------
  const bx1 = 30, bx2 = 75, bz1 = 25, bz2 = 70, bh = 7.5;
  // Dalle de base
  slab(bx1, bz1, bx2, bz2, 0.2, 0.2, { ink: BL });
  // Façade Nord avec portes doubles
  wallX(bx1, bx2, bz1, 0, bh, 0.8, [[48, 56, 0, 4.5]], { ink: BK });
  // Façade Sud avec ouvertures
  wallX(bx1, bx2, bz2, 0, bh, 0.8, [[40, 48, 0, 4.5], [60, 68, 0, 4.5]], { ink: BK });
  // Façade Ouest (côté carrefour)
  wallZ(bz1, bz2, bx1, 0, bh, 0.8, [[42, 52, 0, 4.5]], { ink: BK });
  // Façade Est (côté mur d'enceinte)
  wallZ(bz1, bz2, bx2, 0, bh, 0.8, [[35, 43, 0, 4.5]], { ink: BK });
  // Toit plat accessible avec garde-corps
  slab(bx1, bz1, bx2, bz2, bh, 0.5, { ink: BL });
  rail(bx1, bz1, bx2, bz1, bh, { ink: OR });
  rail(bx1, bz2, bx2, bz2, bh, { ink: OR });
  rail(bx1, bz1, bx1, bz2, bh, { ink: OR });
  rail(bx2, bz1, bx2, bz2, bh, { ink: OR });
  // Escaliers extérieurs Nord pour accéder au toit
  stairs(bx1 + 4, 0, bz1 - 10, '+z', 16, 2.5, { ink: BK });
  // Piliers intérieurs
  for (let px = bx1 + 12; px < bx2; px += 14) {
    for (let pz = bz1 + 12; pz < bz2; pz += 16) {
      box(px, 0, pz, 1.4, bh, 1.4, { ink: BK });
    }
  }
  // Anneaux de grappin sur le toit du FOB
  ring(bx1 + 8, bh + 2.5, bz1 + 8, 'y');
  ring(bx2 - 8, bh + 2.5, bz2 - 8, 'y');
  ring(52, bh + 2.5, 47, 'y');
  sniper(bx1 + 3, bh + 0.2, bz1 + 3);
  sniper(bx2 - 3, bh + 0.2, bz2 - 3);

  // ---------------- 7 · Carrefour central, tranchées et épaves tactiques ----------------
  // Barricades en béton (Jersey barriers) pour le combat à mi-distance
  const barrier = (x, z, rot) => box(x, 0, z, rot ? 5.5 : 0.8, 1.15, rot ? 0.8 : 5.5, { ink: BK });
  barrier(-8, 5, true);
  barrier(8, 5, true);
  barrier(-18, -10, false);
  barrier(18, -10, false);
  barrier(0, 24, true);

  // Véhicules blindés de transport (épaves en carton servant de couvert lourd)
  const truck = (x, z, rot) => {
    const w = rot ? 6.5 : 3.2, d = rot ? 3.2 : 6.5;
    box(x, 0.4, z, w, 2.2, d, { ink: GR });
    box(x, 0.4, z + (rot ? 0 : 1.8), w * 0.95, 1.5, d * 0.4, { ink: BK });
    // Roues
    for (const sx of [-w / 2, w / 2]) {
      for (const sz of [-d / 3, d / 3]) {
        cyl(x + sx, 0, z + sz, 0.55, 0.4, { ink: BK });
      }
    }
  };
  truck(-14, 18, false);
  truck(16, 14, true);
  truck(0, -6, true);

  // ---------------- 8 · 4 Tours de guet d'angle (Périmètre) ----------------
  const watchtower = (wx, wz) => {
    // 4 pieds
    for (const sx of [-2.5, 2.5]) {
      for (const sz of [-2.5, 2.5]) {
        box(wx + sx, 0, wz + sz, 0.4, 9, 0.4, { ink: BK });
      }
    }
    // Plateforme
    slab(wx - 3.2, wz - 3.2, wx + 3.2, wz + 3.2, 9, 0.4, { ink: OR });
    rail(wx - 3.2, wz - 3.2, wx + 3.2, wz - 3.2, 9, { ink: BK });
    rail(wx - 3.2, wz + 3.2, wx + 3.2, wz + 3.2, 9, { ink: BK });
    rail(wx - 3.2, wz - 3.2, wx - 3.2, wz + 3.2, 9, { ink: BK });
    rail(wx + 3.2, wz - 3.2, wx + 3.2, wz + 3.2, 9, { ink: BK });
    // Anneau de grappin
    ring(wx, 11, wz, 'y');
    sniper(wx, 9.2, wz);
    pickup(wx, 9.2, wz);
  };
  watchtower(-75, -75);
  watchtower(75, -75);
  watchtower(-75, 80);
  watchtower(75, 80);

  // ---------------- 9 · Poteaux électriques et lignes aériennes de grappin ----------------
  const pole = (px, pz) => {
    cyl(px, 0, pz, 0.35, 12, { ink: BK });
    box(px, 11, pz, 4.5, 0.25, 0.35, { ink: OR });
    ring(px - 1.8, 11.5, pz, 'z');
    ring(px + 1.8, 11.5, pz, 'z');
  };
  pole(-25, 0);
  pole(25, 0);
  pole(-25, 40);
  pole(25, 40);

  // ---------------- 10 · Points de spawn & Pickups tactiques ----------------
  // Spawns distribués sur l'ensemble de la carte XL (24+ emplacements stratégiques)
  const spList = [
    [0, 0, 75], [-20, 0, 65], [20, 0, 65], [-45, 0, 50], [45, 0, 50],
    [-70, 0, 20], [-70, 0, -20], [70, 0, 20], [70, 0, -20],
    [-15, 0, 0], [15, 0, 0], [0, 0, -15],
    [-18, 0, -45], [18, 0, -45], [0, 0, -60],
    [-70, 0, -60], [70, 0, -60], [-50, 0, -75], [50, 0, -75],
    [-60, 3.5, 48], [-40, 3.5, 66], [40, 7.8, 35], [65, 7.8, 55],
    [-18, 5.8, -45], [18, 5.8, -45],
  ];
  for (const [x, y, z] of spList) spawn(x, y, z);

  // Spawns arène multijoueur
  for (const [x, y, z] of [
    [0, 0, 70], [tx, 18.2, tz], [-54, 3.2, 48], [52, bh + 0.2, 47],
    [0, 0, -45], [-75, 9.2, -75], [75, 9.2, -75], [-75, 9.2, 80], [75, 9.2, 80],
  ]) L.arenaSpawns.push(new THREE.Vector3(x, y, z));

  // Pickups santé et munitions
  const pkList = [
    [0, 0.2, 50], [-14, 0.2, 18], [16, 0.2, 14], [0, 0.2, -6],
    [-12, 0.2, -48], [10, 0.2, -52], [0, 0.2, -35],
    [-57, 0.2, 30], [-45, 0.2, 66], [48, 0.2, 45],
    [-18, 5.8, -35], [18, 5.8, -35], [52, bh + 0.2, 47],
  ];
  for (const [x, y, z] of pkList) pickup(x, y, z);

  // Patrouille aérienne : 4 avions en papier géants en formation au-dessus de la Warzone
  planes(4, 75, 30, { rStep: 14, hStep: 4, scale: 1.4, ink: BK, speed: 0.07 });

  B.finish();
  return L;
}

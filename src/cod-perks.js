// Perks / Atouts system for Call of Pen: Modern Paper (Call of Duty classes).

export const PERKS = [
  {
    id: 'sleight_of_hand',
    name: 'PASSE-PASSE',
    icon: '⚡',
    desc: 'Rechargement ultra-rapide des chargeurs et cartouches (-35% de temps).',
    reloadMul: 0.65,
    speedMul: 1.0,
    damageMul: 1.0,
  },
  {
    id: 'lightweight',
    name: 'POIDS PLUME',
    icon: '👟',
    desc: 'Vitesse de sprint accrue de +20% et glissades de combat prolongées.',
    reloadMul: 1.0,
    speedMul: 1.2,
    damageMul: 1.0,
  },
  {
    id: 'scavenger',
    name: 'PILLARD D’ENCRE',
    icon: '🎒',
    desc: 'Chaque ennemi vaincu garantit un largage de cartouches d’encre et de santé.',
    reloadMul: 1.0,
    speedMul: 1.0,
    damageMul: 1.0,
  },
  {
    id: 'flak_jacket',
    name: 'GILET PARE-GOMME',
    icon: '🛡️',
    desc: 'Blindage en carton renforcé : réduit tous les dégâts subis de 25%.',
    reloadMul: 1.0,
    speedMul: 1.0,
    damageMul: 0.75,
  },
];

const STORAGE_KEY = 'call_of_pen_perk';

let activePerkId = (() => {
  try {
    return localStorage.getItem(STORAGE_KEY) || 'sleight_of_hand';
  } catch {
    return 'sleight_of_hand';
  }
})();

/**
 * Retourne la liste de tous les atouts disponibles.
 * @returns {Array<object>}
 */
export function getPerksList() {
  return PERKS;
}

/**
 * Retourne l'identifiant de l'atout actuellement actif.
 * @returns {string}
 */
export function getActivePerkId() {
  return activePerkId;
}

/**
 * Retourne l'objet complet de l'atout actif.
 * @returns {object}
 */
export function getActivePerk() {
  return PERKS.find((p) => p.id === activePerkId) || PERKS[0];
}

/**
 * Active un atout et sauvegarde le choix dans le stockage local.
 * @param {string} perkId - L'identifiant de l'atout à activer.
 */
export function setActivePerk(perkId) {
  const match = PERKS.find((p) => p.id === perkId);
  if (!match) return;
  activePerkId = perkId;
  try {
    localStorage.setItem(STORAGE_KEY, perkId);
  } catch {
    // Ignorer les erreurs de stockage privé
  }
}

/**
 * Vérifie si l'atout donné est actuellement actif.
 * @param {string} perkId
 * @returns {boolean}
 */
export function hasPerk(perkId) {
  return activePerkId === perkId;
}

/**
 * Multiplicateur de durée de rechargement (Passe-passe).
 * @returns {number}
 */
export function getReloadDurationMultiplier() {
  return getActivePerk().reloadMul;
}

/**
 * Multiplicateur de vitesse de sprint (Poids plume).
 * @returns {number}
 */
export function getSprintSpeedMultiplier() {
  return getActivePerk().speedMul;
}

/**
 * Multiplicateur de dégâts reçus (Gilet Pare-Gomme).
 * @returns {number}
 */
export function getDamageReceivedMultiplier() {
  return getActivePerk().damageMul;
}

/**
 * Génère le code HTML de l'onglet de sélection d'atouts dans les menus.
 * @returns {string}
 */
export function renderPerksMenuHTML() {
  const current = getActivePerkId();
  return `
    <div class="perks-panel">
      <div class="perks-header">
        <h3>CASERNE · CHOISIR UN ATOUT DE CLASSE</h3>
        <p>Un atout actif à la fois pour personnaliser ton style de combat sur la feuille Seyès.</p>
      </div>
      <div class="perks-grid">
        ${PERKS.map((p) => `
          <button type="button" class="perk-card ${p.id === current ? 'selected' : ''}" data-perk="${p.id}">
            <div class="perk-icon">${p.icon}</div>
            <div class="perk-title">${p.name}</div>
            <div class="perk-desc">${p.desc}</div>
            ${p.id === current ? '<div class="perk-badge">ÉQUIPÉ</div>' : ''}
          </button>
        `).join('')}
      </div>
    </div>
  `;
}

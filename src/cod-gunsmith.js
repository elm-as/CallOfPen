// Gunsmith / Armurerie de papier pour Call of Pen: Modern Paper.
// Respect strict de la charte ELMAS.md : domaine métier isolé, < 350 lignes.

export const GUNSMITH_DATA = {
  rifle: {
    name: 'M4-PLUME',
    icon: '🖊️',
    desc: 'Fusil d’assaut automatique polyvalent sur carreaux 5x5.',
    slots: {
      muzzle: [
        { id: 'none', name: 'Bouche standard', desc: 'Canon nu, son et recul d’origine.', recoilMul: 1.0, silenced: false },
        { id: 'silencer', name: 'Silencieux Tipp-Ex', desc: 'Tir discret, zéro flash, précision accrue (-5% dégâts).', recoilMul: 0.9, silenced: true, damageMul: 0.95 },
        { id: 'brake', name: 'Frein Crayon HB', desc: 'Évents latéraux : -25% de recul vertical et horizontal.', recoilMul: 0.75, silenced: false },
      ],
      optic: [
        { id: 'iron', name: 'Mire d’origine', desc: 'Mire métallique ouverte classique.', adsFov: 58 },
        { id: 'reflex', name: 'Point Bleu Reflex', desc: 'Réticule holographique carré à visée dégagée.', adsFov: 52 },
        { id: 'acog', name: 'Lunette ACOG x3.5', desc: 'Optique de précision grossissante pour la longue portée.', adsFov: 36 },
      ],
      mag: [
        { id: 'standard', name: 'Chargeur 35 billes', desc: 'Capacité standard d’encre liquide.', magBonus: 0, reloadMul: 1.0 },
        { id: 'drum', name: 'Tambour 50 billes', desc: '+15 cartouches, rechargement légèrement plus lourd.', magBonus: 15, reloadMul: 1.15 },
        { id: 'ap', name: 'Billes Encre de Chine', desc: 'Cartouches perforantes (+15% dégâts critiques).', magBonus: 0, critMulBonus: 0.35 },
      ],
      stock: [
        { id: 'standard', name: 'Crosse d’écolier', desc: 'Équilibre standard poids/recul.', adsSpeedMul: 1.0, recoilMul: 1.0 },
        { id: 'light', name: 'Crosse Règle Allégée', desc: '+20% vitesse de mise en joue (ADS).', adsSpeedMul: 1.2, recoilMul: 1.08 },
        { id: 'heavy', name: 'Crosse Gomme Renforcée', desc: '-15% de recul, stabilité maximale en tir continu.', adsSpeedMul: 0.9, recoilMul: 0.85 },
      ],
    },
  },
  shotgun: {
    name: 'GOMME-12',
    icon: '💥',
    desc: 'Fusil à pompe à dispersion dense pour le combat rapproché.',
    slots: {
      muzzle: [
        { id: 'none', name: 'Canon scié', desc: 'Dispersion large standard.', spreadMul: 1.0 },
        { id: 'choke', name: 'Choke Ressort', desc: 'Resserre la gerbe de plomb de 30% (+portée utile).', spreadMul: 0.7 },
      ],
      mag: [
        { id: 'standard', name: 'Tube 6 cartouches', desc: 'Tube standard.', magBonus: 0 },
        { id: 'ext', name: 'Tube Étendu 8 cartouches', desc: '+2 cartouches dans le magasin.', magBonus: 2 },
      ],
      stock: [
        { id: 'standard', name: 'Poignée pistolet', desc: 'Maniabilité standard.', adsSpeedMul: 1.0 },
        { id: 'no_stock', name: 'Sans crosse tactique', desc: '+25% vitesse de déplacement et visée éclair.', adsSpeedMul: 1.25, recoilMul: 1.15 },
      ],
    },
  },
  sniper: {
    name: 'INTERVENTION .05',
    icon: '🎯',
    desc: 'Fusil lourd à verrou à lunette millimétrée.',
    slots: {
      muzzle: [
        { id: 'none', name: 'Frein lourd d’origine', desc: 'Détonation assourdissante standard.', silenced: false },
        { id: 'silencer', name: 'Silencieux Cartouche Effaçable', desc: 'Étouffe le coup de feu et supprime le flash.', silenced: true },
      ],
      stock: [
        { id: 'standard', name: 'Crosse Sniper Bois', desc: 'Stabilité classique.', adsSpeedMul: 1.0 },
        { id: 'skeleton', name: 'Crosse Squelette Encre', desc: '+25% vitesse de transition ADS (Quickscope).', adsSpeedMul: 1.25 },
      ],
    },
  },
};

const STORAGE_KEY = 'call_of_pen_gunsmith';

let loadoutState = (() => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
})();

function saveLoadout() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(loadoutState));
  } catch {
    // Ignorer si stockage restreint
  }
}

/**
 * Récupère l'accessoire équipé pour une arme et un emplacement donnés.
 * @param {string} weaponKey
 * @param {string} slotKey
 * @returns {object}
 */
export function getEquippedAttachment(weaponKey, slotKey) {
  const w = GUNSMITH_DATA[weaponKey];
  if (!w || !w.slots[slotKey]) return null;
  const list = w.slots[slotKey];
  const chosenId = loadoutState[weaponKey]?.[slotKey];
  return list.find((a) => a.id === chosenId) || list[0];
}

/**
 * Équipe un accessoire spécifique sur une arme.
 * @param {string} weaponKey
 * @param {string} slotKey
 * @param {string} attachId
 */
export function equipAttachment(weaponKey, slotKey, attachId) {
  if (!loadoutState[weaponKey]) loadoutState[weaponKey] = {};
  loadoutState[weaponKey][slotKey] = attachId;
  saveLoadout();
}

/**
 * Vérifie si l'arme dispose d'un silencieux équipé.
 * @param {string} weaponKey
 * @returns {boolean}
 */
export function isWeaponSilenced(weaponKey) {
  const muzzle = getEquippedAttachment(weaponKey, 'muzzle');
  return !!muzzle?.silenced;
}

/**
 * Calcule la valeur totale d'un modificateur cumulé sur tous les accessoires d'une arme.
 * @param {string} weaponKey
 * @param {string} statKey ('recoilMul', 'magBonus', 'adsSpeedMul', 'damageMul', 'adsFov', 'spreadMul')
 * @returns {number|null}
 */
export function getGunsmithStat(weaponKey, statKey) {
  const w = GUNSMITH_DATA[weaponKey];
  if (!w) return null;

  if (statKey === 'adsFov') {
    const optic = getEquippedAttachment(weaponKey, 'optic');
    return optic?.adsFov ?? null;
  }

  let mul = 1.0;
  let add = 0;

  for (const slot of Object.keys(w.slots)) {
    const a = getEquippedAttachment(weaponKey, slot);
    if (!a) continue;
    if (a[statKey] != null) {
      if (statKey.endsWith('Mul')) mul *= a[statKey];
      else if (statKey.endsWith('Bonus') || statKey.endsWith('Add')) add += a[statKey];
    }
  }

  return statKey.endsWith('Mul') ? mul : add;
}

let activeWeaponTab = 'rifle';

export function setActiveGunsmithWeapon(weaponKey) {
  if (GUNSMITH_DATA[weaponKey]) activeWeaponTab = weaponKey;
}

/**
 * Génère le code HTML complet du panneau Gunsmith pour les menus.
 * @returns {string}
 */
export function renderGunsmithMenuHTML() {
  const currentW = activeWeaponTab;
  const weapon = GUNSMITH_DATA[currentW];

  const weaponsNav = Object.entries(GUNSMITH_DATA).map(([key, data]) => `
    <button type="button" class="gunsmith-weapon-btn ${key === currentW ? 'active' : ''}" data-gunsmith-weapon="${key}">
      <span>${data.icon}</span> <b>${data.name}</b>
    </button>
  `).join('');

  const slotsHTML = Object.entries(weapon.slots).map(([slotKey, list]) => {
    const activeAttach = getEquippedAttachment(currentW, slotKey);
    const slotNames = { muzzle: 'BOUCHE', optic: 'OPTIQUE', mag: 'CHARGEUR', stock: 'CROSSE' };

    return `
      <div class="gunsmith-slot-card">
        <div class="slot-header">
          <span class="slot-type">${slotNames[slotKey] || slotKey.toUpperCase()}</span>
          <b class="slot-active-name">${activeAttach.name}</b>
        </div>
        <div class="slot-options">
          ${list.map((a) => `
            <button type="button" class="gunsmith-opt-btn ${a.id === activeAttach.id ? 'equipped' : ''}"
              data-weapon="${currentW}" data-slot="${slotKey}" data-attach="${a.id}">
              <span class="opt-name">${a.name}</span>
              <span class="opt-desc">${a.desc}</span>
            </button>
          `).join('')}
        </div>
      </div>
    `;
  }).join('');

  return `
    <div class="gunsmith-panel">
      <div class="gunsmith-header">
        <h3>ARMURERIE · PERSONNALISATION DES ARMES</h3>
        <p>Modifie les caractéristiques de tir et les pièces tactiques pour chaque arme de service.</p>
      </div>
      <div class="gunsmith-weapon-tabs">${weaponsNav}</div>
      <div class="gunsmith-slots-grid">${slotsHTML}</div>
    </div>
  `;
}

// Le brouillon : la page d'exercices.
//
// Comme story.js, ceci est un script, pas du code de jeu. main.js tient l'instantané de ce que le
// joueur a fait et demande ici si l'étape est finie. Les leçons ne nomment jamais une touche en
// dur — elles réclament une ACTION, et l'intitulé va chercher le libellé chez le HUD, qui sait
// déjà si on est au clavier AZERTY, à la manette ou au doigt.
//
// Deux façons de valider une leçon, et le choix compte :
//   'reach'   pour ce qui se démontre en arrivant quelque part,
//   'did'     pour un geste — parce que compter le geste marche même si le joueur contourne
//             l'obstacle que le décor lui proposait, ce qu'un couloir ne garantit jamais.

export const TUTO = [
  {
    id: 'move', stop: 'start', r: 3.5,
    title: 'SE DÉPLACER',
    say: (k) => `<b>${k('move')}</b> pour marcher, la souris pour regarder`,
    text: 'Bienvenue sur le brouillon. Rien ici ne rend les coups — sauf à la fin.',
    goal: { kind: 'reach' },
  },
  {
    id: 'shoot', stop: 'range', r: 9,
    title: 'TIRER',
    say: (k) => `<b>${k('fire')}</b> · casse les quatre cibles`,
    text: 'Le point rouge du fusil dit où part la balle. Rien d’autre ne le dit.',
    goal: { kind: 'targets', n: 4, group: 'range' },
  },
  {
    id: 'reload', stop: 'range', r: 12,
    title: 'RECHARGER',
    say: (k) => `<b>${k('reload')}</b> · recharge avant d’en avoir besoin`,
    text: 'Le chargeur se remet à zéro quand il se vide, mais toujours au mauvais moment.',
    goal: { kind: 'did', what: 'reload', n: 1 },
  },
  {
    id: 'swap', stop: 'range', r: 20,
    title: 'L’ARBALÈTE',
    say: (k) => `<b>${k('slots')}</b> pour changer d’arme · casse les trois cibles hautes`,
    text: 'Le carreau vole et retombe. À cette distance il faut viser au-dessus.',
    goal: { kind: 'targets', n: 3, group: 'far', weapon: 'crossbow' },
  },
  {
    id: 'jump', stop: 'jumps', r: 4, at: [0, 11.5, -9],   // la dernière feuille est à z = jumps - 9
    title: 'SAUTER',
    say: (k) => `<b>${k('jump')}</b> · monte jusqu’à la dernière feuille`,
    text: 'Les trois premières se montent d’un saut. La dernière, non.',
    goal: { kind: 'reach' },
  },
  {
    id: 'double', stop: 'jumps', r: 99,
    title: 'DOUBLE SAUT',
    say: (k) => `<b>${k('jump')}</b> une seconde fois en l’air`,
    text: 'Deux fois. Le deuxième saut se déclenche dans le vide, pas au bord.',
    goal: { kind: 'did', what: 'doubleJump', n: 2 },
  },
  {
    id: 'slide', stop: 'slide', r: 99,
    title: 'GLISSER',
    say: (k) => `cours, puis <b>${k('slide')}</b> · deux fois`,
    text: 'Une glissade lancée passe sous la barre et garde ta vitesse.',
    goal: { kind: 'did', what: 'slide', n: 2 },
  },
  {
    id: 'wall', stop: 'wall', r: 99,
    title: 'SAUT MURAL',
    say: (k) => `<b>${k('jump')}</b> contre une paroi · trois rebonds`,
    text: 'Les traits orange marquent la hauteur de chaque rebond. Alterne les parois.',
    goal: { kind: 'did', what: 'wallJump', n: 3 },
  },
  {
    id: 'swing', stop: 'swing', r: 99,
    title: 'LE GRAPPIN',
    say: (k) => `<b>${k('grapple')}</b> sur un anneau · maintiens pour te treuiller`,
    text: 'Tape pour t’accrocher, maintiens pour monter, saute pour partir avec ta vitesse.',
    goal: { kind: 'did', what: 'swing', n: 2 },
  },
  {
    id: 'nade', stop: 'arena', r: 99,
    title: 'LA GRENADE',
    say: (k) => `<b>${k('grenade')}</b> · fais sauter le tas de caisses`,
    text: 'Maintiens pour lancer plus loin. Le tracé pointillé montre où elle tombe.',
    goal: { kind: 'targets', n: 5, group: 'crates' },
  },
  {
    id: 'parry', stop: 'arena', r: 99,
    title: 'LE KATANA',
    say: (k) => `<b>${k('melee')}</b> puis <b>${k('block')}</b> face au tireur · pare deux fois`,
    text: 'La garde ne couvre que l’avant. Une parade au bon moment renvoie la balle.',
    goal: { kind: 'did', what: 'parry', n: 2 },
    spawn: 'dummy',
  },
  {
    id: 'final', stop: 'arena', r: 99,
    title: 'L’ÉPREUVE',
    say: () => 'cinq doodles · tout ce que tu viens d’apprendre',
    text: 'Ceux-là rendent les coups.',
    goal: { kind: 'kills', n: 5 },
    spawn: 'wave',
    last: true,
  },
];

export const TUTO_END = {
  title: 'BROUILLON TERMINÉ',
  text: ['Tu sais tenir la page.',
         'Le scénario commence par une rature dans la marge — va voir.'],
};

// s : { pos, point, did, broken, kills, weapon }
export function goalDone(goal, s) {
  switch (goal.kind) {
    case 'reach': return !!s.point && d2(s.pos, s.point) <= (goal.r || 4) ** 2;
    case 'did': return (s.did[goal.what] || 0) >= goal.n;
    case 'targets': return s.broken >= goal.n;
    case 'kills': return s.kills >= goal.n;
    default: return false;
  }
}

export function goalProgress(goal, s) {
  switch (goal.kind) {
    case 'reach': {
      if (!s.point) return '';
      const d = Math.sqrt(d2(s.pos, s.point));
      return d < (goal.r || 4) ? 'sur place' : Math.round(d) + ' m';
    }
    case 'did': return Math.min(s.did[goal.what] || 0, goal.n) + ' / ' + goal.n;
    case 'targets': return Math.min(s.broken, goal.n) + ' / ' + goal.n;
    case 'kills': return Math.min(s.kills, goal.n) + ' / ' + goal.n;
    default: return '';
  }
}

// Où se tient l'étape. Une leçon qui se valide par un geste n'a pas de cible au sol : on n'en
// dessine donc pas, et le joueur n'a rien à suivre qui ne veuille rien dire.
export function resolvePoint(step, stops) {
  if (step.goal.kind !== 'reach') return null;
  const st = stops[step.stop] || { z: 0, y: 2 };
  return step.at ? { x: step.at[0], y: step.at[1], z: st.z + step.at[2] } : { x: 0, y: st.y, z: st.z };
}

// où reposer le joueur quand il reprend une leçon
export function stagePoint(step, stops) {
  const st = stops[step.stop] || { z: 0, y: 2 };
  return { x: 0, y: st.y + 0.2, z: st.z + 8 };
}

function d2(a, b) { return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2; }

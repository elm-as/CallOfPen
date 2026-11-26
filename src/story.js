// The story: one long run down the page, from the district to the bottom where the ink is still wet.
//
// It is written as data, not as code. Each stage names the map it happens on, the card that comes
// before it, and one goal. Nothing here reaches into the game — main.js keeps a small snapshot of
// what has happened and asks goalDone() whether that is enough yet — so the whole script can be
// read, reordered and tested on its own.
//
// A goal that needs a place on the map does not hard-code coordinates. It names a way of choosing
// one (`pick`) and the point is resolved against the level once it is built, so a stage cannot
// come to rest inside a wall the day somebody moves a building.

export const STORY = [
  {
    id: 'rature', map: 'district',
    chapter: 'I · LE QUARTIER',
    title: 'UNE RATURE',
    text: ['Ça a commencé par une rature dans la marge.',
           'Personne n’y a fait attention. Le lendemain, le quartier avait perdu ses contours.'],
    objective: 'monte voir d’où ça vient',
    goal: { kind: 'reach', pick: 'far', r: 7 },
  },
  {
    id: 'sortent', map: 'district',
    chapter: 'I · LE QUARTIER',
    title: 'ILS SORTENT DU PAPIER',
    text: ['De là-haut, on voit le trait qui bave.',
           'Et on voit ce qui en sort.'],
    objective: 'tiens deux vagues',
    goal: { kind: 'waves', n: 2 },
  },
  {
    id: 'doodler', map: 'district',
    chapter: 'I · LE QUARTIER',
    title: 'LE GRIBOUILLEUR',
    text: ['Celui qui tenait le stylo ne dessine plus.',
           'Il rature. Et il commence par ce qu’il a fait lui-même.'],
    objective: 'abats LE GRIBOUILLEUR',
    goal: { kind: 'boss', type: 'boss' },
  },
  {
    id: 'marge', map: 'warzone',
    chapter: 'II · LA WARZONE',
    title: 'SECTEUR MILITAIRE',
    text: ['Le trait s’étend vers les terrains d’exercice.',
           'Hangars, conteneurs et pistes d’atterrissage s’étalent sur la page quadrillée.'],
    objective: 'gagne la tour de contrôle et tiens-la',
    goal: { kind: 'hold', pick: 'high', r: 10, time: 32 },
  },
  {
    id: 'eraser', map: 'warzone',
    chapter: 'II · LA WARZONE',
    title: 'LA GOMME',
    text: ['Quelque chose a effacé le tarmac avant toi.',
           'Il en reste les miettes. Elles bougent encore.'],
    objective: 'abats LA GOMME',
    goal: { kind: 'boss', type: 'eraser' },
  },
  {
    id: 'bout', map: 'warzone',
    chapter: 'III · BATAILLE FINALE',
    title: 'LIGNE DE FRONT',
    text: ['L’encre coule à flots sur le champ de bataille.',
           'Reste mobile et utilise les abris et le grappin.'],
    objective: 'survis à deux vagues dans la base',
    goal: { kind: 'waves', n: 2 },
  },
  {
    id: 'nid', map: 'warzone',
    chapter: 'III · BATAILLE FINALE',
    title: 'LA TOUR RADAR',
    text: ['La balise au sommet de la tour appelle l’ultime menace.',
           'Ce qui a bu toute l’encre de la page est en approche.'],
    objective: 'atteins le sommet de la tour',
    goal: { kind: 'reach', at: [55, 18.2, -45], r: 8 },
  },
  {
    id: 'dragon', map: 'warzone',
    chapter: 'III · BATAILLE FINALE',
    title: 'LE DRAGON',
    text: ['Il ne rature pas. Il ne gomme pas.',
           'Il boit. Et la page se vide.'],
    objective: 'abats LE DRAGON',
    goal: { kind: 'boss', type: 'dragon' },
    last: true,
  },
];

export const STORY_END = {
  title: 'LA PAGE TIENT',
  text: ['L’encre redescend dans le trait. Le quartier retrouve ses contours.',
         'En bas à droite, quelqu’un a écrit une date et un prénom.',
         'La page tient. Pour cette fois.'],
};

// Where a stage that needs a place puts it. Resolved once, against the level as it was built.
export function resolvePoint(goal, level) {
  if (goal.at) return { x: goal.at[0], y: goal.at[1], z: goal.at[2] };
  const spots = (level.snipers && level.snipers.length ? level.snipers : level.pickups) || [];
  if (!spots.length) return { x: level.playerStart.x, y: level.playerStart.y, z: level.playerStart.z };
  if (goal.pick === 'high') {
    let best = spots[0]; for (const s of spots) if (s.y > best.y) best = s;
    return { x: best.x, y: best.y, z: best.z };
  }
  // 'far': the authored spot furthest from where you start, which is where the eye goes anyway
  const p = level.playerStart; let best = spots[0], bd = -1;
  for (const s of spots) { const d = (s.x - p.x) ** 2 + (s.y - p.y) ** 2 + (s.z - p.z) ** 2; if (d > bd) { bd = d; best = s; } }
  return { x: best.x, y: best.y, z: best.z };
}

// s is the snapshot main.js keeps for the current stage:
//   { pos, point, wavesDone, kills, bossDead, holdT }
export function goalDone(goal, s) {
  switch (goal.kind) {
    case 'reach': return !!s.point && dist2(s.pos, s.point) <= goal.r * goal.r;
    case 'hold': return s.holdT >= goal.time;
    case 'waves': return s.wavesDone >= goal.n;
    case 'kills': return s.kills >= goal.n;
    case 'boss': return !!s.bossDead;
    default: return false;
  }
}

// The line under the objective, kept short enough to read mid-fight.
export function goalProgress(goal, s) {
  switch (goal.kind) {
    case 'reach': {
      if (!s.point) return '';
      const d = Math.sqrt(dist2(s.pos, s.point));
      return d < goal.r ? 'sur place' : Math.round(d) + ' m';
    }
    case 'hold': {
      if (!s.point) return '';
      const inside = dist2(s.pos, s.point) <= goal.r * goal.r;
      const left = Math.max(0, Math.ceil(goal.time - s.holdT));
      return inside ? left + ' s' : (left + ' s · reviens dans la zone');
    }
    case 'waves': return Math.min(s.wavesDone, goal.n) + ' / ' + goal.n;
    case 'kills': return Math.min(s.kills, goal.n) + ' / ' + goal.n;
    case 'boss': return s.bossDead ? 'abattu' : '';
    default: return '';
  }
}

// How hard the ordinary enemies are while a stage runs. A stage with a boss in it sends fewer of
// them, because the boss is the fight; a stage that asks you to stand still sends more.
export function stagePressure(stage) {
  if (stage.goal.kind === 'boss') return { every: [7, 10], max: 6 };
  if (stage.goal.kind === 'hold') return { every: [2.6, 4], max: 11 };
  if (stage.goal.kind === 'reach') return { every: [4, 6], max: 7 };
  return { every: [3, 4.5], max: 10 };
}

function dist2(a, b) { return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2; }

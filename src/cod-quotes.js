// Satirical school life death quotes inspired by Call of Duty death screens.

export const COD_QUOTES = [
  { quote: 'Tu as oublié d’écrire la date et de souligner en rouge.', author: 'Professeur de Français' },
  { quote: 'La gomme efface le crayon, mais elle n’efface pas les erreurs de trajectoire.', author: 'Surveillant Général' },
  { quote: 'Prenez une feuille double, stylos en main : interro surprise.', author: 'Le Destin Scolaire' },
  { quote: 'On ne court pas dans les couloirs avec un calibre 12.', author: 'Règlement Intérieur — Article 4' },
  { quote: 'Éliminé pour cause de cartouche d’encre vide.', author: 'Capitaine Bic' },
  { quote: 'Le zéro n’est pas une punition, c’est un constat balistique.', author: 'Professeur de Mathématiques' },
  { quote: 'Avoir un stylo 4 couleurs ne te donne pas 4 vies.', author: 'Major Seyès' },
  { quote: 'Rendre copie blanche est la pire façon de tomber au combat.', author: 'Directeur d’Académie' },
  { quote: 'Ton compas manquait d’écartement.', author: 'Professeur de Géométrie' },
  { quote: 'Un soldat du brouillon ne meurt jamais, il est juste froissé.', author: 'Vétéran de la Marge' },
  { quote: 'Le correcteur blanc peut masquer la tache, pas la défaite.', author: 'Tipp-Ex Commando' },
  { quote: 'Le mot dans le carnet de correspondance sera signé à l’encre rouge.', author: 'CPE en patrouille' },
];

/**
 * Retourne une citation aléatoire pour l'écran de fin de partie.
 * @returns {{quote: string, author: string}}
 */
export function getRandomDeathQuote() {
  const index = Math.floor(Math.random() * COD_QUOTES.length);
  return COD_QUOTES[index];
}

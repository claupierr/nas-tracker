// Configuration du relief de la page d'une activité : sources MNT (terrain 3D, fonds Relief et Pente) et apparence de ces deux fonds.
// Constantes seulement, aucune logique, aucun import : les modules de donnees/ et de rendu/ la lisent ; on règle ici palettes et
// ombrage. Repris de Cockpit (web/js/config/relief.js), avec la pente, les seuils et les teintes en plus.

// Sources MNT, gratuites et sans clé : Mapterhorn, AWS en secours ; relief d'essai généré dans le navigateur (`?mnt=essai`, tests
// sans Internet). Toutes en « terrarium ».
export const SOURCES_MNT = {
  mapterhorn: { nom: 'Mapterhorn', tuiles: 'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp', taille: 512, max: 12,
    attribution: '<a href="https://mapterhorn.com/attribution" target="_blank" rel="noopener">© Mapterhorn</a>' },
  aws: { nom: 'AWS Terrain Tiles', tuiles: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png', taille: 256, max: 15,
    attribution: '<a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Terrain Tiles</a> (Mapzen, AWS Open Data)' },
  essai: { nom: 'Relief d’essai', tuiles: 'mnt-essai://{z}/{x}/{y}', taille: 256, max: 12, attribution: 'Relief d’essai' },
};

// Fond « Relief » : couleurs selon l'altitude, en dégradé (couleur exacte à chaque seuil, fondu entre deux). Seuils de 0 à 9 000 m,
// réglables dans la roue ; la mer (≤ 0 m) garde ses bleus fixes (MER) ; un seuil à 0 m est dessiné juste au-dessus, pour que la mer
// (0 m pile) reste bleue. Palette de Cockpit.
export const FOND_RELIEF = {
  id: 'relief', picto: 'altitude', nom: 'Relief (altitudes en couleurs)', detail: 'Altitudes en dégradé, ombrage',
  unite: 'm', bornes: { min: 0, max: 9000, nombreMin: 2, nombreMax: 12 },          // mêmes bornes que le serveur (stockage/reglages.py)
  defauts: {
    ombrage: 0.55,
    seuils: [0, 200, 500, 900, 1400, 2000, 2800, 3600, 4500],
    couleurs: ['#5e9e55', '#8dbb6a', '#c9d98f', '#efe3a1', '#ddb27a', '#b98456', '#8f6a4f', '#c9c2bb', '#ffffff'],
  },
};
export const MER = [[-8000, '#08306b'], [-1000, '#2171b5'], [-50, '#6baed6'], [0, '#a6cee3']];

// Fond « Pente » : classes nettes ; chaque seuil est le bas d'une classe, la première part de 0° (seuils strictement entre 0 et 90°).
// Au-delà de 30°, classes des cartes de montagne.
export const FOND_PENTE = {
  id: 'pente', picto: 'pente', nom: 'Pente', detail: 'Pentes en classes de couleur, ombrage',
  unite: '°', bornes: { min: 0, max: 90, exclus: true, nombreMin: 1, nombreMax: 12 },
  defauts: {
    ombrage: 0.55,
    seuils: [5, 10, 20, 30, 35, 40, 45],
    couleurs: ['#eef6e6', '#b8dca2', '#d4e58a', '#fbf1a9', '#ffd92f', '#fd8d3c', '#e31a1c', '#8e44ad'],
  },
};

// Ombrage (toujours affiché, sous la trace, par-dessus les couleurs). MapLibre ne lui donne pas d'opacité propre : chaque couleur
// porte la sienne. Le curseur règle celle de l'ombre (0 à 1) ; lumière et accent suivent dans leurs proportions (`part`).
export const OMBRAGE = {
  exageration: 0.6,                    // 0 à 1 : intensité de l'ombrage
  direction: 315,                      // degrés : lumière venue du nord-ouest, comme les cartes papier
  ombre: '#1f2b25',
  lumiere: { couleur: '#ffffff', part: 0.64 },
  accent: { couleur: '#1f2b25', part: 0.27 },     // reliefs marqués (crêtes, falaises)
};

// Teintes proposées par la pastille d'une classe (deux rangées de huit, comme la palette des indicateurs).
export const TEINTES_RELIEF = [
  ['#eef6e6', 'vert pâle'], ['#b8dca2', 'vert tendre'], ['#5e9e55', 'vert'], ['#2e6b3a', 'vert foncé'],
  ['#d4e58a', 'vert-jaune'], ['#fbf1a9', 'jaune pâle'], ['#ffd92f', 'jaune'], ['#fd8d3c', 'orange'],
  ['#e31a1c', 'rouge'], ['#8e44ad', 'violet'], ['#ddb27a', 'sable'], ['#b98456', 'brun clair'],
  ['#8f6a4f', 'brun'], ['#5b4636', 'brun foncé'], ['#c9c2bb', 'gris'], ['#ffffff', 'blanc'],
];

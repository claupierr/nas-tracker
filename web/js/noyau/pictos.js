// Pictogrammes au trait (grille 24 × 24, couleur du texte) : indicateurs, abscisses, métriques, actions.
const TRACES = {
  vitesse: 'M4.3 17.5a8.6 8.6 0 1 1 15.4 0M12 15.2l4.3-5.6M12 17.5a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6z',   // cadran (baromètre de celsius)
  pente: 'M4 6v12h16L4 6zM8 18v-2.5',                                                                      // descente
  frequence_cardiaque: 'M12 20s-7.5-4.5-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.5 12 20 12 20z', // cœur
  cadence: 'M2.5 17.5h19v-1.8c0-1-.7-1.8-1.7-2.1l-5-1.3-2.6-4.8H9.6l-1.2 2.3-2.6-1.6-2.3 1L2.5 14zM11 10.8l1.3 1.4M12.5 9.6l1.3 1.4', // chaussure
  altitude: 'M3 19l6.5-11 4 6.5 2.5-3.5L21 19z',                                                            // montagne
  puissance: 'M13 3L5 14h6l-1 7 8-11h-6z',                                                                  // éclair
  temperature: 'M10 14.6V5a2 2 0 1 1 4 0v9.6a4 4 0 1 1-4 0zM12 10v6.5',                                       // thermomètre
  aucune: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM5.6 18.4L18.4 5.6',                                         // couleur unie
  temps: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.5 2',                                               // horloge
  distance: 'M3.5 15.5l12-12 5 5-12 12zM7.5 11.5l2 2M10.5 8.5l2 2M13.5 5.5l2 2',                              // règle
  duree: 'M7 3h10M7 21h10M8 3c0 6 8 6 8 9s-8 3-8 9M16 3c0 6-8 6-8 9s8 3 8 9',                               // sablier
  denivele: 'M3 19l6.5-11 4 6.5 2.5-3.5L21 19z',                                                            // montagne
  // familles d'activités
  velo: 'M5.5 17.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM18.5 17.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM5.5 14l4-6.5h6l3 6.5M5.5 14H12L9.5 7.5M12 14l3.5-6.5M8 7.5h3M15.5 7.5L14.8 5h2.2',
  nage: 'M17 9.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM4 14l5-4.5 3.5 3 3-2M2 18c1.7 0 1.7-1.3 3.3-1.3S7 18 8.7 18s1.6-1.3 3.3-1.3 1.6 1.3 3.3 1.3 1.7-1.3 3.4-1.3S20.3 18 22 18',
  ski: 'M15 6.3a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6zM7.5 9l4.5-1.5 2.5 3-2.5 3.5 3.5 3M12 14l-3.5 2.5M3 16.5l18 5M6.5 11l-2.5 8',
  marche: 'M13 5.6a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6zM13 7.5l-1.5 5.5 3 3 1 5.5M11.5 13l-2.5 3.5-1 5M9 10l4-2.5 2.5 3 2.5 1M18 11l1.5 10',
  autres: 'M6 13.6a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2zM12 13.6a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2zM18 13.6a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2z',
  famille: 'M12 19a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
  roue: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM19.4 13a7.6 7.6 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.4 7.4 0 0 0-1.7-1L15 3.5h-4l-.4 2.5a7.4 7.4 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.4 7.4 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.4 7.4 0 0 0 1.7-1l2.4 1 2-3.4z',
  ciseaux: 'M6 9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM6 20a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM7.8 8l12.2 9M7.8 16L20 7',  // rognage
  poubelle: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  retablir: 'M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5',                                                          // flèche circulaire
  carte: 'M9 4L3 6.5V20l6-2.5 6 2.5 6-2.5V4l-6 2.5zM9 4v13.5M15 6.5V20',                                    // plan (vue 2D)
  planete: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3.5 9h17M3.5 15h17M12 3c-2.4 2.5-3.6 5.5-3.6 9s1.2 6.5 3.6 9c2.4-2.5 3.6-5.5 3.6-9S14.4 5.5 12 3z', // globe (vue 3D)
  sync: 'M9 15l6-6M10.5 6.5l1.8-1.8a4 4 0 0 1 5.7 5.7l-1.8 1.8M13.5 17.5l-1.8 1.8a4 4 0 0 1-5.7-5.7l1.8-1.8', // maillons
  telecharger: 'M12 4v11M7.5 10.5L12 15l4.5-4.5M5 20h14',
  maj: 'M20 11a8 8 0 0 0-14.5-4.2L4 8.5M4 4v4.5h4.5M4 13a8 8 0 0 0 14.5 4.2l1.5-1.7M20 20v-4.5h-4.5',          // mise à jour (deux flèches)
  pegman: 'M12 7.6a2.4 2.4 0 1 0 0-4.8 2.4 2.4 0 0 0 0 4.8zM7.5 13l2-4.2h5l2 4.2M10 13.5l-1 7.5M14 13.5l1 7.5M10 13.5h4',  // Street View
  activites: 'M6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 6a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 18h6.5a3.5 3.5 0 0 0 0-7h-5a3.5 3.5 0 0 1 0-7H16',  // tracé (nombre d'activités)
  chevron: 'M6 9l6 6 6-6',
  lecture: 'M8 5v14l11-7z',                                                                                    // course : lancer
  pause: 'M8.5 5v14M15.5 5v14',
  fermer: 'M6 6l12 12M18 6L6 18',
  externe: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
};

export function picto(nom) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const trace = document.createElementNS(ns, 'path');
  trace.setAttribute('d', TRACES[nom]);
  svg.append(trace);
  return svg;
}

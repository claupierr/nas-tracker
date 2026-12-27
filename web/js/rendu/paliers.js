// Légende en paliers : une pastille et un libellé par palier ; pastilles modifiables : un appui propose les teintes, un appui sur une
// teinte la choisit. Coloration de la trace par paliers (pages/activite/coloration.js) et fonds Relief et Pente (panneau-relief.js).
import { el } from '../noyau/dom.js';

// couleurs, libelles : un par palier ; teintes : [[couleur, nom], …] ; modifiable : pastilles en boutons ; ouverte : palier dont la
// palette est montrée (ou null) ; ouvrir(k ou null) ; choisir(k, teinte).
export function legendePaliers({ couleurs, libelles, teintes, modifiable, ouverte, ouvrir, choisir }) {
  return el('ul', { class: 'paliers' }, couleurs.map((couleur, k) => {
    const texte = libelles[k], estOuverte = ouverte === k;
    return el('li', { style: { '--couleur': couleur } },
      modifiable ? el('button', { type: 'button', class: 'pastille-palier', 'aria-expanded': String(estOuverte),
        'aria-label': `Couleur du palier ${texte}`, title: 'Changer la couleur',
        onclick: () => ouvrir(estOuverte ? null : k) }) : el('span', { class: 'pastille-palier' }),
      el('span', {}, texte),
      estOuverte ? el('div', { class: 'palette-palier', role: 'group', 'aria-label': 'Teintes' },
        teintes.map(([teinte, nom]) => el('button', { type: 'button', title: nom, 'aria-label': nom,
          'aria-pressed': String(teinte === couleur), style: { '--couleur': teinte }, onclick: () => choisir(k, teinte) }))) : null);
  }));
}

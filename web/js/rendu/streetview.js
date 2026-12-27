// Pegman : lien « Ouvrir dans Street View » d'une info-bulle figée, en icône à côté de la croix de fermeture.
import { el } from '../noyau/dom.js';
import { STREET_VIEW } from '../donnees/geo.js';
import { picto } from '../noyau/pictos.js';

export function pegman(lat, lng) {
  return el('a', { class: 'pegman', href: STREET_VIEW(lat.toFixed(6), lng.toFixed(6)), target: '_blank', rel: 'noopener',
    title: 'Ouvrir dans Street View', 'aria-label': 'Ouvrir dans Street View' }, picto('pegman'));
}

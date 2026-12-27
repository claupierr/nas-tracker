// Page d'une activité : indicateurs de la portion affichée et valeurs en un point (info-bulles, curseur).
import { $, el } from '../../noyau/dom.js';
import { horloge, page, reglagesPage, survolPossible } from './etat.js';
import { distance } from '../../noyau/format.js';
import { picto } from '../../noyau/pictos.js';

// --- KPI ------------------------------------------------------------------------------------------
export function afficherKpi() {
  const n = page.activite.series.temps?.length ?? 0;
  const [a, b] = page.portion ?? [0, Math.max(0, n - 1)];
  const entiere = !page.portion || (a === 0 && b === n - 1);
  const { lignes, complement } = page.kpi(a, b, entiere);
  $('a-kpi').replaceChildren(...lignes.map(([valeur, libelle]) => el('div', {}, el('dt', {}, libelle), el('dd', {}, valeur))),
    complement ? el('p', { class: 'complement' }, complement) : '');
  $('a-portion').hidden = entiere;
}

// --- Valeurs en un point (info-bulles) ------------------------------------------------------------
// Un seul modèle d'info-bulle (carte et profil) : temps et distance sur une ligne, puis les indicateurs
// du profil et celui qui colore la carte (pente avec son signe).
export function valeursAuPoint(i) {
  const s = page.activite.series;
  const r = reglagesPage();
  const titre = [s.temps ? horloge(s.temps[i]) : null, s.distance?.[i] != null ? distance(s.distance[i]) : null].filter(Boolean);
  const lignes = Object.keys(page.valeurs).filter((cle) => (r.variables.includes(cle) || cle === r.couleur)
    && page.valeurs[cle][i] !== null);
  return el('div', { class: 'contenu-bulle' }, el('p', { class: 'titre' }, titre.join(' · ')),
    el('dl', { class: 'valeurs' }, lignes.map((cle) => el('div', { style: { '--couleur': page.defs[cle].couleur } },
      el('dt', { title: page.defs[cle].libelle }, picto(cle), el('span', { class: 'invisible' }, page.defs[cle].libelle)),
      el('dd', {}, page.defs[cle].format(page.valeurs[cle][i]))))));
}

// Info-bulle du profil, placée à côté du pointeur (ou du doigt).
export function bulleProfil(i, x) {
  const bulle = $('a-bulle');
  bulle.hidden = i === null;
  if (i === null) return;
  const cadre = bulle.parentElement.getBoundingClientRect();
  bulle.replaceChildren(valeursAuPoint(i));
  const gauche = x - cadre.left + 14;
  bulle.style.left = `${Math.max(4, gauche + bulle.offsetWidth > cadre.width ? x - cadre.left - bulle.offsetWidth - 14 : gauche)}px`;
  bulle.style.top = '8px';
}

// Survol (ordinateur seulement) de la carte ou du profil : curseur commun, info-bulle du côté survolé.
export function survoler(i, origine, x) {
  if (!survolPossible) return;
  montrerCurseur(i);
  bulleProfil(origine === 'profil' ? i : null, x);
  if (!page.carte) return;
  const p = i === null ? null : page.positions[i];
  if (origine === 'carte' && p) {
    page.survolCarte.setLngLat([p[1], p[0]]).setDOMContent(valeursAuPoint(i)).addTo(page.carte);
  } else {
    page.survolCarte.remove();
  }
}

export function montrerCurseur(i) {
  page.profil?.montrerCurseur(i);
  if (!page.carte?.getSource('curseur')) return;
  const p = i === null ? null : page.positions?.[i];
  page.carte.getSource('curseur').setData({ type: 'FeatureCollection',
    features: p ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [p[1], p[0]] } }] : [] });
}

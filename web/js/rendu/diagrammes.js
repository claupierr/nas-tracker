// Diagrammes SVG du tableau de bord, sans bibliothèque : dimensions (ordinateur ou téléphone), axes et
// graduations, histogramme empilé sur un axe du temps continu, courbes de cumul.
import { telephoneEtroit } from '../noyau/dom.js';
import { cacherInfobulle, montrerInfobulle } from './graphique.js';

const NS = 'http://www.w3.org/2000/svg';

// --- Dessin ---------------------------------------------------------------------------------------
// Dimensions du dessin : larges sur ordinateur ; plus hautes et moins larges sur téléphone, où le graphique
// occupe toute la largeur et la page défile (le texte reste ainsi lisible).
export let L, H, ETIQUETTES;
export const BAS = 26, HAUT = 14, GAUCHE = 52;  // marge gauche : graduations
export function dimensionner() {
  [L, H, ETIQUETTES] = telephoneEtroit.matches ? [440, 380, 6] : [900, 280, 12];
}
const ancre = (k, n) => (k === 0 ? 'start' : k === n - 1 ? 'end' : 'middle');  // étiquettes des bords entières

function svg() {
  const racine = document.createElementNS(NS, 'svg');
  racine.setAttribute('viewBox', `0 0 ${L} ${H}`);
  racine.setAttribute('class', 'diagramme');
  const ajouter = (balise, attributs, texte, parent = racine) => {
    const n = document.createElementNS(NS, balise);
    for (const [k, v] of Object.entries(attributs)) n.setAttribute(k, v);
    if (texte !== undefined) n.textContent = texte;
    parent.append(n);
    return n;
  };
  return { racine, ajouter };
}

// Maximum « rond » de l'axe vertical et ses quatre graduations (entières pour un nombre d'activités).
function echelle(maximum, entier = false) {
  const brut = (maximum || 1) / 4;
  const puissance = Math.max(entier ? 1 : 0, 10 ** Math.floor(Math.log10(brut)));
  const pas = (entier ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10]).map((k) => k * puissance).find((p) => p >= brut);
  return { haut: pas * 4, valeurs: [1, 2, 3, 4].map((k) => k * pas) };
}

// Quadrillage horizontal, graduations à gauche, étiquettes des abscisses (`graduations` : indices).
function axes(ajouter, libelles, graduations, x, y, haut, metrique) {
  for (const v of echelle(haut, metrique.entier).valeurs) {
    ajouter('line', { x1: GAUCHE, x2: L, y1: y(v), y2: y(v), class: 'grille' });
    ajouter('text', { x: GAUCHE - 8, y: y(v) + 4, class: 'graduation', 'text-anchor': 'end' }, metrique.format(v));
  }
  ajouter('line', { x1: GAUCHE, x2: L, y1: H - BAS, y2: H - BAS, class: 'axe' });
  for (const k of graduations) {
    ajouter('text', { x: x(k), y: H - 8, class: 'etiquette', 'text-anchor': ancre(k, libelles.length) }, libelles[k]);
  }
}


// Histogramme empilé sur un axe du temps continu, de t0 à t1 (ms) : barres des périodes de `suite`
// (coupées aux bords) ; series = [{ nom, couleur, valeurs alignées sur suite }]. `maximum` : total de la barre la
// plus haute de toute la série (échelle fixe, qui ne bouge ni au glissement ni au zoom, comme celsius).
export function histogramme(suite, series, metrique, t0, t1, maximum) {
  const { racine, ajouter } = svg();
  const n = suite.length;
  const totaux = suite.map((_, k) => series.reduce((s, x) => s + x.valeurs[k], 0));
  const { haut } = echelle(Math.max(maximum, ...totaux, 0), metrique.entier);
  const xT = (ms) => GAUCHE + ((ms - t0) / (t1 - t0)) * (L - GAUCHE);
  const x = (k) => xT((suite[k].debut + suite[k].fin) / 2);
  const y = (v) => H - BAS - (v / haut) * (H - BAS - HAUT);
  const visibles = [...suite.keys()].filter((k) => x(k) >= GAUCHE && x(k) <= L);
  const pas = Math.ceil(visibles.length / ETIQUETTES);
  axes(ajouter, suite.map((p) => p.libelle), visibles.filter((k) => k % pas === 0), x, y, haut, metrique);
  const decoupe = ajouter('clipPath', { id: 'zone-barres' });
  ajouter('rect', { x: GAUCHE, y: 0, width: L - GAUCHE, height: H }, undefined, decoupe);
  const barres = ajouter('g', { 'clip-path': 'url(#zone-barres)' });
  const colonnes = suite.map((p, k) => {
    const groupe = ajouter('g', { class: 'colonne' }, undefined, barres);
    const segmentsVisibles = series.filter((s) => s.valeurs[k]);
    const largeur = xT(p.fin) - xT(p.debut);
    let base = 0;
    segmentsVisibles.forEach((serie, rang) => {
      const v = serie.valeurs[k];
      const y0 = y(base), y1 = y(base + v);
      base += v;
      const bord = Math.min(4, largeur * 0.18);
      const larg = largeur * 0.72, gauche = x(k) - larg / 2;
      // segment du haut : coins supérieurs arrondis ; séparation fine entre segments
      const d = rang === segmentsVisibles.length - 1 && y0 - y1 > bord
        ? `M${gauche},${y0} V${y1 + bord} Q${gauche},${y1} ${gauche + bord},${y1} H${gauche + larg - bord} Q${gauche + larg},${y1} ${gauche + larg},${y1 + bord} V${y0} Z`
        : `M${gauche},${y0} V${y1} H${gauche + larg} V${y0} Z`;
      ajouter('path', { d, fill: serie.couleur, class: 'segment' }, undefined, groupe);
    });
    return groupe;
  });
  let active = null;
  const survol = {
    n,
    xDe: x,
    montrer: (k, e) => {
      if (active !== k) { colonnes[active]?.classList.remove('active'); colonnes[k].classList.add('active'); active = k; }
      racine.classList.add('survol');
      montrerInfobulle(`${suite[k].libelle} : ${metrique.format(totaux[k])}`,
        series.filter((s) => s.valeurs[k]).reverse().map((s) => [s.couleur, s.nom, metrique.format(s.valeurs[k])]), e);
    },
    cacher: () => { colonnes[active]?.classList.remove('active'); active = null; racine.classList.remove('survol'); cacherInfobulle(); },
  };
  return { racine, survol };
}

// Courbes : une par année, repère vertical et points au survol. `vue` = [debut, jours] : fenêtre affichée de
// l'axe des jours (indices de 0 à 365, `jours` intervalles) ; l'axe vertical reste calé sur toute la série. La valeur
// de l'année en cours est prolongée à l'horizontale (pointillé) jusqu'à la fin de l'année.
export function courbes(libelles, series, metrique, [debut, jours]) {
  const { racine, ajouter } = svg();
  const n = libelles.length;
  const { haut } = echelle(Math.max(...series.flatMap((s) => s.valeurs.filter((v) => v !== null)), 0), metrique.entier);
  const x = (k) => GAUCHE + 4 + ((k - debut) / jours) * (L - GAUCHE - 8);
  const y = (v) => H - BAS - (v / haut) * (H - BAS - HAUT);
  // graduations : le 1er de chaque mois (en nombre limité) ; chaque semaine quand la vue est serrée
  const visibles = [...libelles.keys()].filter((k) => k >= Math.ceil(debut) && k <= Math.floor(debut + jours));
  const debuts = visibles.filter((k) => (jours < 100 ? k % 7 === 0 : libelles[k].startsWith('1 ')));
  const pas = Math.max(1, Math.ceil(debuts.length / ETIQUETTES));
  axes(ajouter, libelles, debuts.filter((_, rang) => rang % pas === 0), x, y, haut, metrique);
  const decoupe = ajouter('clipPath', { id: 'zone-courbes' });
  ajouter('rect', { x: GAUCHE, y: 0, width: L - GAUCHE, height: H }, undefined, decoupe);
  const trace = ajouter('g', { 'clip-path': 'url(#zone-courbes)' });
  for (const serie of series) {
    const points = serie.valeurs.map((v, k) => (v === null ? null : `${x(k)},${y(v)}`)).filter(Boolean).join(' ');
    const epaisseur = serie.actuelle ? 3 : 2;
    // teinte claire (jaune) : fin contour gris pour rester lisible sur fond blanc
    if (serie.claire) ajouter('polyline', { points, fill: 'none', stroke: '#8a9099', 'stroke-width': epaisseur + 1.5, class: 'courbe' }, undefined, trace);
    ajouter('polyline', { points, fill: 'none', stroke: serie.couleur, 'stroke-width': epaisseur, class: 'courbe' }, undefined, trace);
    if (serie.actuelle) {
      ajouter('line', { x1: x(serie.dernier), x2: x(n - 1), y1: y(serie.valeurs[serie.dernier]), y2: y(serie.valeurs[serie.dernier]),
        stroke: serie.couleur, 'stroke-width': 2, 'stroke-dasharray': '2 6', 'stroke-linecap': 'round', class: 'prolongement' }, undefined, trace);
    }
  }
  const repere = ajouter('line', { y1: HAUT, y2: H - BAS, class: 'repere', visibility: 'hidden' });
  const points = series.map((s) => ajouter('circle', { r: 4.5, fill: s.couleur, class: 'point', visibility: 'hidden' }));
  const survol = {
    n,
    xDe: x,
    montrer: (k, e) => {
      repere.setAttribute('x1', x(k)); repere.setAttribute('x2', x(k)); repere.setAttribute('visibility', 'visible');
      series.forEach((s, i) => {
        const v = s.valeurs[k];
        points[i].setAttribute('visibility', v === null ? 'hidden' : 'visible');
        if (v !== null) { points[i].setAttribute('cx', x(k)); points[i].setAttribute('cy', y(v)); }
      });
      const lignes = series.filter((s) => s.valeurs[k] !== null).sort((a, b) => b.valeurs[k] - a.valeurs[k])
        .map((s) => [s.couleur, s.nom, metrique.format(s.valeurs[k])]);
      montrerInfobulle(libelles[k], lignes, e);
    },
    cacher: () => {
      repere.setAttribute('visibility', 'hidden');
      for (const p of points) p.setAttribute('visibility', 'hidden');
      cacherInfobulle();
    },
  };
  return { racine, survol };
}

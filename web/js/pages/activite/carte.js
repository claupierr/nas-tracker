// Page d'une activité : carte (trace en segments colorés, cadrage, portion visible), boutons Rétablir et
// Plein écran ; bouton 2D / 3D et exagération : vue3d.js.
import { BlocFonds } from '../../rendu/blocs.js';
import { bulleSurvol } from '../../rendu/bulles.js';
import { colorer } from './coloration.js';
import { $, el } from '../../noyau/dom.js';
import { page, reglagesPage, SEGMENTS_MAX } from './etat.js';
import { appliquerFond, FONDS, reglageFond } from '../../rendu/fonds.js';
import { FOND_PENTE_CARTE, FOND_RELIEF_CARTE } from '../../rendu/fond-relief.js';
import { distanceM, ECART_MAX_M, pointDans, vueCarte } from '../../donnees/geo.js';
import { afficherKpi, montrerCurseur, survoler, valeursAuPoint } from './indicateurs.js';
import { picto } from '../../noyau/pictos.js';
import { vueEntiere } from './profil.js';
import { reglages, surChangement } from '../../noyau/reglages.js';
import { pegman } from '../../rendu/streetview.js';
import { arriverEnVue, ControleVue3D, portionVisible3D, supplementRelief } from './vue3d.js';

// --- Carte ----------------------------------------------------------------------------------------
const FONDS_ACTIVITE = [...FONDS, FOND_RELIEF_CARTE, FOND_PENTE_CARTE];      // les fonds Relief et Pente n'existent que sur cette page
const poserFond = (carte) => appliquerFond(carte, reglageFond(reglages, 'fond_activite', FONDS_ACTIVITE), 'halo', FONDS_ACTIVITE);

function construireSegments() {
  const valides = [];
  page.positions.forEach((p, i) => { if (p) valides.push(i); });
  const pas = Math.max(1, Math.ceil(valides.length / SEGMENTS_MAX));
  const retenus = valides.filter((_, k) => k % pas === 0 || k === valides.length - 1);
  page.segments = [];
  for (let k = 1; k < retenus.length; k++) {
    const i = retenus[k - 1], j = retenus[k];
    const p = page.positions[i], q = page.positions[j];
    if (distanceM(p, q) > ECART_MAX_M * pas) continue; // pas de trait au-delà de 500 m
    page.segments.push({ type: 'Feature', properties: { i, c: '' },
      geometry: { type: 'LineString', coordinates: [[p[1], p[0]], [q[1], q[0]]] } });
  }
}

export function cadrerSur(a, b, animer = false) {
  let o = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (let i = a; i <= b; i++) {
    const p = page.positions[i];
    if (!p) continue;
    o = Math.min(o, p[1]); e = Math.max(e, p[1]); s = Math.min(s, p[0]); n = Math.max(n, p[0]);
  }
  if (o > e) return;
  page.cadrageProgramme = true;
  page.carte.fitBounds([[o, s], [e, n]], { padding: 40, bearing: page.carte.getBearing(), pitch: page.carte.getPitch(),
    duration: animer ? 400 : 0 });
}

// Carte déplacée par l'utilisateur : la portion va du premier au dernier point visible de la trace (en 3D : vue3d.js).
function portionVisible() {
  if (page.en3d) return portionVisible3D();
  const vue = vueCarte(page.carte);
  let a = -1, b = -1;
  page.positions.forEach((p, i) => {
    if (p && pointDans([p[1], p[0]], vue.quad)) { if (a < 0) a = i; b = i; }
  });
  return a < 0 ? null : [a, b];
}

export function construireCarte() {
  const a = page.activite;
  const carte = new maplibregl.Map({
    container: 'a-carte', style: { version: 8, sources: {}, layers: [] },
    bounds: [[a.emprise[0], a.emprise[1]], [a.emprise[2], a.emprise[3]]], fitBoundsOptions: { padding: 40 },
    maxPitch: 0, attributionControl: { compact: true },
  });
  page.carte = carte;
  page.survolCarte = bulleSurvol();
  // boussole : en 3D, elle montre aussi l'inclinaison, et un clic remet le nord et la vue de dessus
  carte.addControl(new maplibregl.NavigationControl({ showCompass: true, visualizePitch: true }), 'top-right');
  carte.addControl(new ControlePleinEcran(), 'top-right');
  carte.addControl(new ControleRetablir(), 'top-right');
  carte.addControl(new ControleVue3D(), 'top-right');
  page.blocFonds = new BlocFonds('fond_activite', { fonds: FONDS_ACTIVITE, supplement: supplementRelief });
  carte.addControl(page.blocFonds, 'bottom-right');
  surChangement((changement) => {
    if ('fond_activite' in changement || 'fonds_reglages' in changement) poserFond(carte);
  });
  carte.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
  new ResizeObserver(() => carte.resize()).observe($('a-carte'));
  construireSegments();

  carte.on('load', () => {
    // tolérance nulle : sinon les segments plus courts qu'un pixel disparaissent aux petites échelles
    carte.addSource('trace', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, tolerance: 0 });
    carte.addSource('curseur', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    carte.addLayer({ id: 'halo', type: 'line', source: 'trace', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#ffffff', 'line-opacity': 0.75, 'line-width': 7 } });
    carte.addLayer({ id: 'trait', type: 'line', source: 'trace', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'c'], 'line-width': 4 } });
    carte.addLayer({ id: 'curseur', type: 'circle', source: 'curseur',
      paint: { 'circle-radius': 6, 'circle-color': '#ffffff', 'circle-stroke-color': '#1f2b25', 'circle-stroke-width': 2.5 } });
    poserFond(carte);
    colorer();
    arriverEnVue();      // dernière vue de l'utilisateur : 2D ou 3D
  });

  const indiceSous = (point) => {
    const r = 6;
    const trouves = carte.queryRenderedFeatures([[point.x - r, point.y - r], [point.x + r, point.y + r]], { layers: ['trait'] });
    return trouves.length ? trouves[0].properties.i : null;
  };
  let attente = null;
  carte.on('mousemove', (e) => {
    if (attente) return;
    attente = requestAnimationFrame(() => {
      attente = null;
      const i = indiceSous(e.point);
      carte.getCanvas().style.cursor = i === null ? '' : 'pointer';
      survoler(i, 'carte');
    });
  });
  carte.getCanvas().addEventListener('mouseleave', () => survoler(null));

  // Clic ou appui : toutes les mesures du point ; le pegman (Street View) est dans l'en-tête, près de la croix
  carte.on('click', (e) => {
    const i = indiceSous(e.point);
    if (i === null) return;
    page.survolCarte.remove();
    montrerCurseur(i);
    const p = page.positions[i];
    const contenu = el('div', { class: 'bulle-point' }, pegman(p[0], p[1]), valeursAuPoint(i));
    new maplibregl.Popup({ maxWidth: '260px' }).setLngLat([p[1], p[0]]).setDOMContent(contenu).addTo(carte);
  });

  carte.on('moveend', () => {
    if (page.cadrageProgramme) { page.cadrageProgramme = false; return; }
    if (!reglagesPage().synchro) return;
    const portion = portionVisible();
    if (!portion) return;
    page.portion = portion;
    page.profil?.montrerIndices(...portion);
    afficherKpi();
  });
}

// Rétablir la vue entière : bouton de la carte, sous le plein écran.
class ControleRetablir {
  onAdd() {
    this.conteneur = el('div', { class: 'maplibregl-ctrl maplibregl-ctrl-group cadrage' },
      el('button', { type: 'button', title: 'Rétablir la vue entière de l’activité', 'aria-label': 'Rétablir la vue entière',
        onclick: vueEntiere }, picto('retablir')));
    return this.conteneur;
  }

  onRemove() {
    this.conteneur.remove();
  }
}

// --- Plein écran : carte (deux tiers) et profil (un tiers) ensemble --------------------------------
// API native quand elle existe (ordinateur, Android) ; sinon (iPhone) la zone occupe toute la page.
class ControlePleinEcran {
  onAdd() {
    const analyse = $('a-analyse');
    this.conteneur = el('div', { class: 'maplibregl-ctrl maplibregl-ctrl-group' });
    const bouton = el('button', { type: 'button', class: 'maplibregl-ctrl-fullscreen', title: 'Plein écran (carte et profil)',
      'aria-label': 'Plein écran (carte et profil)', onclick: async () => {
        const actif = analyse.classList.contains('plein-ecran');
        if (document.fullscreenEnabled) {
          try {
            if (actif) await document.exitFullscreen(); else await analyse.requestFullscreen();
            return;
          } catch { /* refusé : bascule par la mise en page */ }
        }
        basculer(!actif);
      } }, el('span', { class: 'maplibregl-ctrl-icon', 'aria-hidden': 'true' }));
    const basculer = (actif) => {
      analyse.classList.toggle('plein-ecran', actif);
      document.body.classList.toggle('plein-ecran-actif', actif);
      bouton.className = actif ? 'maplibregl-ctrl-shrink' : 'maplibregl-ctrl-fullscreen';
      requestAnimationFrame(() => { page.carte.resize(); page.profil?.dessiner(); });
    };
    document.addEventListener('fullscreenchange', () => basculer(document.fullscreenElement === analyse));
    this.conteneur.append(bouton);
    return this.conteneur;
  }

  onRemove() {
    this.conteneur.remove();
  }
}

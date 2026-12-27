// Éditeur des zones d'un groupe du carnet : carte en plein écran, polygones d'inclusion (verts) et
// d'exclusion (rouges) dessinés librement, traces du type en gris pour se repérer.
// Dessin : « + Inclusion » ou « + Exclusion », un clic (ou appui) par sommet, puis clic sur le premier sommet,
// double-clic ou « Terminer » ; Échap abandonne. Un clic sur une zone la choisit : ses sommets se déplacent
// au doigt ou à la souris, « Inverser » change son sens, « Supprimer » l'efface.
import { el } from '../noyau/dom.js';
import { appliquerFond, reglageFond } from './fonds.js';
import { reglages } from '../noyau/reglages.js';

const COULEURS = { inclusion: '#2f9e44', exclusion: '#e03131' };
const VUE_FRANCE = [[-5.2, 42.3], [8.3, 51.1]];
const vide = () => ({ type: 'FeatureCollection', features: [] });

export function editerZones(dialogue, { titre, zones: initiales, traces, auEnregistrement }) {
  let zones = structuredClone(initiales);
  let choisie = null;          // indice de la zone choisie
  let trace = null;            // dessin en cours : { sens, anneau }
  const titreEl = dialogue.querySelector('h2');
  titreEl.textContent = titre;
  const conteneur = el('div', { class: 'carte-zones' });
  const aide = el('p', { class: 'aide-zones' });
  const boutons = {
    inclusion: el('button', { type: 'button', class: 'bouton petit', onclick: () => commencer('inclusion') }, '+ Inclusion'),
    exclusion: el('button', { type: 'button', class: 'bouton petit', onclick: () => commencer('exclusion') }, '+ Exclusion'),
    terminer: el('button', { type: 'button', class: 'bouton petit', onclick: () => terminer() }, 'Terminer'),
    inverser: el('button', { type: 'button', class: 'bouton petit', onclick: () => inverser() }, 'Inverser'),
    supprimer: el('button', { type: 'button', class: 'bouton petit supprimer', onclick: () => supprimerZone() }, 'Supprimer'),
  };
  const enregistrer = el('button', { type: 'button', class: 'bouton principal', onclick: async () => {
    if (trace) terminer();
    if (await auEnregistrement(zones)) dialogue.close();
  } }, 'Enregistrer');
  dialogue.querySelector('.contenu').replaceChildren(
    el('div', { class: 'outils-zones' }, boutons.inclusion, boutons.exclusion, boutons.terminer, boutons.inverser, boutons.supprimer),
    conteneur, aide,
    el('div', { class: 'pied-zones' }, el('button', { type: 'button', class: 'bouton', 'data-fermer': '' }, 'Annuler'), enregistrer));

  const carte = new maplibregl.Map({ container: conteneur, style: { version: 8, sources: {}, layers: [] },
    bounds: emprise() ?? VUE_FRANCE, fitBoundsOptions: { padding: 40 }, maxPitch: 0, attributionControl: { compact: true } });
  carte.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  new ResizeObserver(() => carte.resize()).observe(conteneur);
  dialogue.addEventListener('close', () => carte.remove(), { once: true });

  function emprise() {
    const points = [...zones.flatMap((z) => z.anneau), ...traces.flat(2)];
    if (!points.length) return null;
    const lngs = points.map((p) => p[0]), lats = points.map((p) => p[1]);
    return [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]];
  }

  // --- Dessin des sources -------------------------------------------------------------------------
  function actualiser() {
    if (!carte.getSource('zones')) return;
    carte.getSource('zones').setData({ type: 'FeatureCollection', features: zones.map((z, i) => ({
      type: 'Feature', properties: { i, couleur: COULEURS[z.sens], choisie: i === choisie },
      geometry: { type: 'Polygon', coordinates: [[...z.anneau, z.anneau[0]]] } })) });
    const sommets = trace ? trace.anneau : choisie !== null ? zones[choisie].anneau : [];
    carte.getSource('sommets').setData({ type: 'FeatureCollection', features: sommets.map((p, k) => ({
      type: 'Feature', properties: { k, premier: !!trace && k === 0 }, geometry: { type: 'Point', coordinates: p } })) });
    carte.getSource('en-cours').setData(trace && trace.anneau.length > 1 ? { type: 'Feature', properties: { couleur: COULEURS[trace.sens] },
      geometry: { type: 'LineString', coordinates: trace.anneau } } : vide());
    boutons.terminer.hidden = !trace;
    boutons.terminer.disabled = !trace || trace.anneau.length < 3;
    boutons.inclusion.hidden = boutons.exclusion.hidden = !!trace;
    boutons.inverser.hidden = boutons.supprimer.hidden = choisie === null || !!trace;
    aide.textContent = trace
      ? `Zone ${trace.sens === 'inclusion' ? 'd’inclusion' : 'd’exclusion'} : un clic par sommet ; clic sur le premier sommet, double-clic ou « Terminer » pour fermer ; Échap pour abandonner.`
      : choisie !== null ? 'Zone choisie : glisser ses sommets pour la modifier ; « Inverser » change son sens.'
        : `${zones.length ? `${zones.length} zone${zones.length > 1 ? 's' : ''}. ` : ''}Inclusion : départ et arrivée doivent y être ; `
          + 'exclusion : écarte une activité qui y part ou y arrive. Un clic sur une zone la choisit.';
  }

  function commencer(sens) {
    choisie = null;
    trace = { sens, anneau: [] };
    carte.doubleClickZoom.disable();
    carte.getCanvas().style.cursor = 'crosshair';
    actualiser();
  }

  function terminer() {
    if (trace?.anneau.length >= 3) { zones.push(trace); choisie = zones.length - 1; }
    trace = null;
    carte.getCanvas().style.cursor = '';
    setTimeout(() => carte.doubleClickZoom.enable(), 0);
    actualiser();
  }

  function inverser() {
    zones[choisie].sens = zones[choisie].sens === 'inclusion' ? 'exclusion' : 'inclusion';
    actualiser();
  }

  function supprimerZone() {
    zones = zones.filter((_, i) => i !== choisie);
    choisie = null;
    actualiser();
  }

  const echap = (e) => { if (e.key === 'Escape' && trace) { e.preventDefault(); trace = null; terminer(); } };
  dialogue.addEventListener('keydown', echap);
  dialogue.addEventListener('close', () => dialogue.removeEventListener('keydown', echap), { once: true });

  carte.on('load', () => {
    appliquerFond(carte, reglageFond(reglages, 'fond'));
    carte.addSource('traces', { type: 'geojson', data: { type: 'Feature', properties: {},
      geometry: { type: 'MultiLineString', coordinates: traces.flat(1) } } });
    carte.addSource('zones', { type: 'geojson', data: vide() });
    carte.addSource('en-cours', { type: 'geojson', data: vide() });
    carte.addSource('sommets', { type: 'geojson', data: vide() });
    carte.addLayer({ id: 'traces', type: 'line', source: 'traces',
      paint: { 'line-color': '#5f6670', 'line-width': 1.3, 'line-opacity': 0.55 } });
    carte.addLayer({ id: 'zones-fond', type: 'fill', source: 'zones',
      paint: { 'fill-color': ['get', 'couleur'], 'fill-opacity': ['case', ['get', 'choisie'], 0.28, 0.16] } });
    carte.addLayer({ id: 'zones-contour', type: 'line', source: 'zones',
      paint: { 'line-color': ['get', 'couleur'], 'line-width': ['case', ['get', 'choisie'], 3, 2] } });
    carte.addLayer({ id: 'en-cours', type: 'line', source: 'en-cours',
      paint: { 'line-color': ['get', 'couleur'], 'line-width': 2, 'line-dasharray': [2, 1.5] } });
    carte.addLayer({ id: 'sommets', type: 'circle', source: 'sommets',
      paint: { 'circle-radius': ['case', ['get', 'premier'], 8, 6], 'circle-color': '#ffffff',
        'circle-stroke-color': '#1f2328', 'circle-stroke-width': 2 } });
    actualiser();
  });

  // Clic : sommet en dessin, fermeture sur le premier sommet ; sinon choix d'une zone.
  carte.on('click', (e) => {
    if (trace) {
      const premier = carte.queryRenderedFeatures(e.point, { layers: ['sommets'] }).find((f) => f.properties.premier);
      if (premier && trace.anneau.length >= 3) { terminer(); return; }
      trace.anneau.push([e.lngLat.lng, e.lngLat.lat].map((v) => Math.round(v * 1e6) / 1e6));
      actualiser();
      return;
    }
    const zone = carte.queryRenderedFeatures(e.point, { layers: ['zones-fond'] })[0];
    choisie = zone ? zone.properties.i : null;
    actualiser();
  });
  carte.on('dblclick', (e) => { if (trace) { e.preventDefault(); trace.anneau.pop(); terminer(); } });  // le 2e clic a ajouté un sommet

  // Déplacement d'un sommet de la zone choisie (souris ou doigt)
  const saisir = (e) => {
    if (trace || choisie === null || (e.originalEvent.touches?.length ?? 1) > 1) return;
    e.preventDefault();  // pas de déplacement de la carte
    const k = e.features[0].properties.k;
    const bouger = (m) => {
      zones[choisie].anneau[k] = [m.lngLat.lng, m.lngLat.lat].map((v) => Math.round(v * 1e6) / 1e6);
      actualiser();
    };
    const lacher = () => {
      carte.off('mousemove', bouger); carte.off('touchmove', bouger);
      carte.getCanvas().style.cursor = '';
    };
    carte.on('mousemove', bouger); carte.on('touchmove', bouger);
    carte.once('mouseup', lacher); carte.once('touchend', lacher);
    carte.getCanvas().style.cursor = 'grabbing';
  };
  carte.on('mousedown', 'sommets', saisir);
  carte.on('touchstart', 'sommets', saisir);
  carte.on('mouseenter', 'sommets', () => { if (!trace) carte.getCanvas().style.cursor = 'grab'; });
  carte.on('mouseleave', 'sommets', () => { if (!trace) carte.getCanvas().style.cursor = ''; });

  dialogue.showModal();
}

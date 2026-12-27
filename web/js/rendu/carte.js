// Carte de l'accueil : aperçu de toutes les activités, détail selon le zoom pour celles de la vue.
import { lire } from '../noyau/api.js';
import { appliquerFond, reglageFond } from './fonds.js';
import { contient, coupe, traverse, vueCarte } from '../donnees/geo.js';
import { decoder, niveauPourZoom } from '../donnees/polyline.js';

const LOT = 200;              // activités par requête de détail
const CACHE = 600;            // géométries détaillées gardées en mémoire
export const RAYON_CLIC = 7;         // tolérance autour du pointeur, en pixels
const VIDE = { type: 'FeatureCollection', features: [] };
const SURVOL = ['boolean', ['feature-state', 'survol'], false];

const entite = (id, type, morceaux) => ({ type: 'Feature', properties: { id, type },
  geometry: { type: 'MultiLineString', coordinates: morceaux } });

// Épaisseur : celle de la famille du type (expression `epaisseurs`), modulée par le zoom et le survol.
const largeur = (epaisseurs, halo) => ['interpolate', ['linear'], ['zoom'],
  5, ['+', ['*', epaisseurs, ['case', SURVOL, 1.6, 0.7]], halo],
  15, ['+', ['*', epaisseurs, ['case', SURVOL, 2.4, 1.6]], halo]];

// Deux boutons sous le zoom : revenir au cadrage par défaut, retenir la vue comme cadrage par défaut.
const ICONES = {
  revenir: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M12 10.5v3M10.5 12h3',
  retenir: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M9 12l2 2 4-4',
};
class ControleCadrage {
  constructor(actions) {
    this.actions = actions;
  }

  onAdd() {
    this.conteneur = document.createElement('div');
    this.conteneur.className = 'maplibregl-ctrl maplibregl-ctrl-group cadrage';
    for (const [cle, titre] of [['revenir', 'Revenir au cadrage par défaut'], ['retenir', 'Retenir cette vue comme cadrage par défaut']]) {
      const bouton = document.createElement('button');
      bouton.type = 'button';
      bouton.title = titre;
      bouton.setAttribute('aria-label', titre);
      bouton.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONES[cle]}"/></svg>`;
      bouton.addEventListener('click', this.actions[cle]);
      this.conteneur.append(bouton);
    }
    return this.conteneur;
  }

  onRemove() {
    this.conteneur.remove();
  }
}

export class CarteTraces {
  // vueInitiale : { center, zoom, bearing } ou { bounds } ; la carte naît directement sur la bonne vue.
  constructor(conteneur, { vueInitiale, auClic, auSurvol, auRevenir, auRetenir }) {
    this.carte = new maplibregl.Map({
      container: conteneur, style: { version: 8, sources: {}, layers: [] }, ...vueInitiale,
      fitBoundsOptions: { padding: 40, maxZoom: 13 }, maxPitch: 0, renderWorldCopies: false,
      attributionControl: { compact: true },
    });
    this.carte.addControl(new maplibregl.NavigationControl({ showCompass: true, visualizePitch: false }), 'top-right');
    this.carte.addControl(new maplibregl.FullscreenControl(), 'top-right');
    this.carte.addControl(new ControleCadrage({ revenir: auRevenir, retenir: auRetenir }), 'top-right');
    this.carte.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
    this.auClic = auClic;
    this.auSurvol = auSurvol;
    this.apercu = new Map();    // id → morceaux du niveau 0, toutes les activités
    this.detail = new Map();    // id → { niveau, morceaux }, les plus récemment utilisées en dernier
    this.affiches = new Set();  // activités affichées en détail
    this.niveauAffiche = 0;
    this.typeDe = new Map();
    this.activites = [];        // activités filtrées ayant une trace
    this.sequence = 0;
    this.survol = null;
    this.chargee = new Promise((resolve) => this.carte.once('load', resolve));
    new ResizeObserver(() => this.carte.resize()).observe(conteneur);
  }

  // Couches posées avec couleurs et épaisseurs déjà connues : aucune apparence par défaut à l'écran.
  async initialiser(reglages, apparence) {
    await this.chargee;
    for (const source of ['apercu', 'detail']) {
      this.carte.addSource(source, { type: 'geojson', data: VIDE, promoteId: 'id', tolerance: 0.2 });
    }
    for (const [suffixe, peinture] of [
      ['halo', (e) => ({ 'line-color': '#ffffff', 'line-opacity': 0.55, 'line-width': largeur(e, 2) })],
      ['trait', (e) => ({ 'line-color': apparence.couleurs, 'line-opacity': 0.85, 'line-width': largeur(e, 0) })],
    ]) {
      for (const source of ['apercu', 'detail']) {
        this.carte.addLayer({ id: `${source}-${suffixe}`, type: 'line', source,
          layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: peinture(apparence.epaisseurs) });
      }
    }
    this.appliquerFond(reglages);
    this.carte.on('click', (e) => {
      const ids = this.idsSous(e.point);
      if (ids.length) this.auClic(ids, e.lngLat);
    });
    let attente = null;
    this.carte.on('mousemove', (e) => {
      if (attente) return;
      attente = requestAnimationFrame(() => {
        attente = null;
        const id = this.idsSous(e.point)[0] ?? null;
        this.carte.getCanvas().style.cursor = id === null ? '' : 'pointer';
        if (id !== this.survol?.id) this.auSurvol(id);
      });
    });
    this.carte.getCanvas().addEventListener('mouseleave', () => this.auSurvol(null));
  }

  appliquerFond(reglages) {
    appliquerFond(this.carte, reglageFond(reglages, 'fond'), 'apercu-halo');
  }

  idsSous(point) {
    const r = RAYON_CLIC;
    const entites = this.carte.queryRenderedFeatures([[point.x - r, point.y - r], [point.x + r, point.y + r]],
      { layers: ['detail-trait', 'apercu-trait'] });
    return [...new Set(entites.map((f) => f.properties.id))];
  }

  // Toutes les activités (pour leur type) et le niveau 0 de leurs traces {id: polyligne}.
  definirDonnees(activites, traces) {
    this.typeDe = new Map(activites.map((a) => [a.id, a.type]));
    this.apercu = new Map(Object.entries(traces).map(([id, p]) => [Number(id), decoder(p)]));
    this.detail.clear();
    this.affiches.clear();
    this.survol = null;
    this.carte.getSource('apercu').setData({ type: 'FeatureCollection',
      features: [...this.apercu].map(([id, morceaux]) => entite(id, this.typeDe.get(id), morceaux)) });
    this.carte.getSource('detail').setData(VIDE);
  }

  // apparence : { couleurs, epaisseurs } (expressions par type, construites d'après les familles).
  definirApparence({ couleurs, epaisseurs }) {
    for (const source of ['apercu', 'detail']) {
      this.carte.setPaintProperty(`${source}-trait`, 'line-color', couleurs);
      this.carte.setPaintProperty(`${source}-trait`, 'line-width', largeur(epaisseurs, 0));
      this.carte.setPaintProperty(`${source}-halo`, 'line-width', largeur(epaisseurs, 2));
    }
  }

  // Activités qui passent les filtres ; résout quand le détail de la vue est à jour (false si dépassé).
  definirFiltrees(activites) {
    this.activites = activites.filter((a) => a.emprise);
    this.majFiltreApercu();
    return this.majDetail();
  }

  majFiltreApercu() {
    const ids = this.activites.filter((a) => !this.affiches.has(a.id)).map((a) => a.id);
    const filtre = ids.length ? ['match', ['get', 'id'], ids, true, false] : ['==', ['get', 'id'], -1];
    for (const couche of ['apercu-halo', 'apercu-trait']) this.carte.setFilter(couche, filtre);
  }

  vue() {
    return vueCarte(this.carte);
  }

  async majDetail() {
    const numero = ++this.sequence;
    const niveau = niveauPourZoom(this.carte.getZoom());
    const { emprise } = this.vue();
    const cibles = niveau === 0 ? [] : this.activites.filter((a) => coupe(a.emprise, emprise)).map((a) => a.id);
    const manquants = cibles.filter((id) => this.detail.get(id)?.niveau !== niveau);
    for (let i = 0; i < manquants.length; i += LOT) {
      const lot = manquants.slice(i, i + LOT);
      const recues = await lire(`/api/traces?niveau=${niveau}&ids=${lot.join(',')}`);
      for (const [id, polyligne] of Object.entries(recues)) {
        this.detail.delete(Number(id));
        this.detail.set(Number(id), { niveau, morceaux: decoder(polyligne) });
      }
      if (numero !== this.sequence) return false; // une vue plus récente a pris le relais
    }
    if (numero !== this.sequence) return false;
    const affiches = new Set(cibles.filter((id) => this.detail.get(id)?.niveau === niveau));
    for (const id of affiches) { // marque comme récemment utilisées
      const entree = this.detail.get(id);
      this.detail.delete(id);
      this.detail.set(id, entree);
    }
    for (const id of this.detail.keys()) {
      if (this.detail.size <= CACHE) break;
      if (!affiches.has(id)) this.detail.delete(id);
    }
    const inchange = niveau === this.niveauAffiche && affiches.size === this.affiches.size
      && [...affiches].every((id) => this.affiches.has(id));
    if (!inchange) {
      this.surligner(null);
      this.affiches = affiches;
      this.niveauAffiche = niveau;
      this.carte.getSource('detail').setData({ type: 'FeatureCollection',
        features: [...affiches].map((id) => entite(id, this.typeDe.get(id), this.detail.get(id).morceaux)) });
      this.majFiltreApercu();
    }
    return true;
  }

  // Une activité filtrée est visible si une partie de sa trace (la plus fine chargée) est dans la vue,
  // rotation comprise.
  estVisible(activite, vue) {
    if (!coupe(activite.emprise, vue.emprise)) return false;
    if (contient(vue, activite.emprise)) return true;
    const morceaux = this.affiches.has(activite.id) ? this.detail.get(activite.id).morceaux : this.apercu.get(activite.id);
    return morceaux ? traverse(morceaux, vue) : true;
  }

  surligner(id) {
    if (this.survol) this.carte.setFeatureState(this.survol, { survol: false });
    this.survol = id === null ? null : { source: this.affiches.has(id) ? 'detail' : 'apercu', id };
    if (this.survol) this.carte.setFeatureState(this.survol, { survol: true });
  }

  // Emprise de la vue, arrondie au millionième de degré, pour la retenir comme cadrage par défaut.
  cadrage() {
    return this.vue().emprise.map((v) => Math.round(v * 1e6) / 1e6);
  }

  appliquerCadrage(emprise, animer = false) {
    this.carte.fitBounds([[emprise[0], emprise[1]], [emprise[2], emprise[3]]],
      { padding: 0, bearing: 0, duration: animer ? 600 : 0 });
  }

  cadrer(activites, animer = false) {
    const total = empriseDe(activites);
    if (total) this.carte.fitBounds([[total[0], total[1]], [total[2], total[3]]],
      { padding: 40, maxZoom: 13, bearing: 0, duration: animer ? 600 : 0 });
  }
}

export function empriseDe(activites) {
  const emprises = activites.map((a) => a.emprise).filter(Boolean);
  if (!emprises.length) return null;
  return emprises.reduce((t, e) => [Math.min(t[0], e[0]), Math.min(t[1], e[1]), Math.max(t[2], e[2]), Math.max(t[3], e[3])]);
}

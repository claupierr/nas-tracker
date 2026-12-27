// Blocs intégrés aux cartes (contrôles MapLibre) : Filtres en haut à gauche (accueil, heatmap), Fonds de plan en bas
// à droite (accueil et activité), Passages en bas à droite (heatmap). Leurs changements passent par les réglages (reglages.js).
import { picto } from '../noyau/pictos.js';
import { el, telephoneEtroit } from '../noyau/dom.js';
import { listeFamilles } from './familles.js';
import { animerRepli } from '../gestes/repli.js';
import { CHOIX_GLISSANTS, libelleDistance, libellePeriode, MOIS, SEUILS_DISTANCE } from '../donnees/filtres.js';
import { FONDS, reglageFond } from './fonds.js';
import { VOILE_MAX } from './fond-sombre.js';
import { jet } from '../donnees/mesures.js';
import { CENTILE_ROUGE, EPAISSEUR, NMAX, RAYON_COURSE } from '../donnees/passages.js';
import { modifier, reglages } from '../noyau/reglages.js';

let numero = 0;
const nom = (prefixe) => `${prefixe}-${++numero}`;

function segments(legende, choix, actuel, auChoix, classe = 'segments petits') {
  const groupe = nom('choix');
  return el('fieldset', { class: classe },
    el('legend', { class: 'invisible' }, legende),
    choix.map(({ valeur, libelle, titre }) => el('label', { title: titre },
      el('input', { type: 'radio', name: groupe, value: valeur, checked: valeur === actuel, onchange: () => auChoix(valeur) }),
      el('span', {}, libelle))));
}

function liste(libelle, choix, actuel, auChoix) {
  return el('label', { class: 'liste' }, el('span', { class: 'invisible' }, libelle),
    el('select', { onchange: (e) => auChoix(Number(e.target.value)) },
      choix.map(({ valeur, libelle: texte }) => el('option', { value: valeur, selected: valeur === actuel }, texte))));
}

class Bloc {
  onAdd() {
    return this.conteneur;
  }

  onRemove() {
    this.conteneur.remove();
  }
}

// --- Filtres : période, familles (dépliables vers leurs types) ------------------------------------
export class BlocFiltres extends Bloc {
  // etat : { familles, toutes } de la page ; acces : { lire() → filtres de la page, modifier(changement) } (Traces et heatmap ont
  // chacune les leurs).
  constructor(etat, acces) {
    super();
    this.etat = etat;
    this.acces = acces;
    this.ouvert = !telephoneEtroit.matches;
    this.conteneur = el('div', { class: 'maplibregl-ctrl bloc-carte bloc-filtres' });
    this.deplies = new Set(); // familles dont les types sont visibles
  }

  annees() {
    const toutes = new Set(this.etat.toutes.map((a) => Number(a.debut.slice(0, 4))));
    toutes.add(new Date().getFullYear());
    return [...toutes].sort((a, b) => b - a).map((a) => ({ valeur: a, libelle: String(a) }));
  }

  periode() {
    const { periode } = this.acces.lire();
    const changer = (nouvelle) => this.changer({ periode: nouvelle });
    const plusRecente = this.etat.toutes[0]?.debut ?? new Date().toISOString();
    const parDefaut = {
      glissante: { mode: 'glissante', valeur: '1a' },
      annee: { mode: 'annee', annee: Number(plusRecente.slice(0, 4)) },
      mois: { mode: 'mois', annee: Number(plusRecente.slice(0, 4)), mois: Number(plusRecente.slice(5, 7)) },
      tout: { mode: 'tout' },
    };
    let detail = null;
    if (periode.mode === 'glissante') {
      detail = segments('Durée', CHOIX_GLISSANTS.map((c) => ({ valeur: c.valeur, libelle: c.court, titre: c.libelle })),
        periode.valeur, (valeur) => changer({ mode: 'glissante', valeur }), 'pastilles');
    } else if (periode.mode === 'annee') {
      detail = liste('Année', this.annees(), periode.annee, (annee) => changer({ mode: 'annee', annee }));
    } else if (periode.mode === 'mois') {
      detail = el('div', { class: 'ligne' },
        liste('Mois', MOIS.map((m, i) => ({ valeur: i + 1, libelle: m })), periode.mois, (mois) => changer({ ...periode, mois })),
        liste('Année', this.annees(), periode.annee, (annee) => changer({ ...periode, annee })));
    }
    return el('section', {},
      segments('Type de période', [
        { valeur: 'glissante', libelle: 'Glissante' }, { valeur: 'annee', libelle: 'Année' },
        { valeur: 'mois', libelle: 'Mois' }, { valeur: 'tout', libelle: 'Tout' }],
      periode.mode, (mode) => changer(parDefaut[mode])),
      detail);
  }

  familles() {
    return listeFamilles(this.etat.familles, this.acces.lire(), (changement) => this.changer(changement), this.deplies,
      () => this.rendre());
  }

  // Distance, sur une seule ligne : Tout, < ou > (moins de, plus de) puis le seuil : 20, 40, 60, 80 ou 100 km.
  distance() {
    const { distance } = this.acces.lire();
    const { mode, seuil } = distance;
    const changer = (changement) => this.changer({ distance: { ...distance, ...changement } });
    return el('section', { class: 'filtre-distance' },
      segments('Distance', [{ valeur: 'toutes', libelle: 'Tout', titre: 'Toutes les distances' },
        { valeur: 'moins', libelle: '<', titre: 'Moins de' }, { valeur: 'plus', libelle: '>', titre: 'Plus de' }],
      mode, (valeur) => changer({ mode: valeur })),
      mode === 'toutes' ? null : liste('Seuil', SEUILS_DISTANCE.map((km) => ({ valeur: km, libelle: `${km} km` })), seuil,
        (valeur) => changer({ seuil: valeur })));
  }

  changer(changement) {
    this.acces.modifier(changement);
    this.rendre();
  }

  rendre() {
    const { periode, distance } = this.acces.lire();
    const resume = [libellePeriode(periode), libelleDistance(distance)].filter(Boolean).join(', ');
    // le bloc se replie d'un mouvement animé (repli.js) : le clic sur le titre remplace le comportement natif de <details>
    const replier = (e) => {
      e.preventDefault();
      animerRepli(this.conteneur, this.ouvert, { appliquer: (replie) => { this.ouvert = !replie; this.rendre(); } });
    };
    const details = el('details', { open: this.ouvert },
      el('summary', { onclick: replier }, el('span', {}, 'Filtres'), el('small', {}, resume)),
      this.periode(), this.distance(), this.familles());
    this.conteneur.replaceChildren(details);
  }
}

// --- Fonds de plan : cinq boutons compacts, roue crantée pour gamma, saturation, luminosité, contraste -
export class BlocFonds extends Bloc {
  // cle : réglage du fond choisi, `fond` (accueil) ou `fond_activite`.
  // fonds : ceux de la page (FONDS ; page d'une activité : plus les fonds Relief et Pente, rendu/fond-relief.js). Un fond qui a un
  // `picto` est montré par cette icône au lieu de son nom court.
  // supplement (facultatif) : { bouton(rendre), panneau() } → élément ou null ; un bouton de plus avant la roue et son panneau
  // (page d'une activité : exagération du relief en 3D, pages/activite/vue3d.js).
  constructor(cle, { fonds = FONDS, supplement = null } = {}) {
    super();
    this.cle = cle;
    this.fonds = fonds;
    this.supplement = supplement;
    this.reglagesOuverts = false;
    this.conteneur = el('div', { class: 'maplibregl-ctrl bloc-carte bloc-fonds' });
    this.rendre();
  }

  regler(changement) {
    const { fond, ...propres } = reglageFond(reglages, this.cle, this.fonds);
    modifier({ fonds_reglages: { ...reglages.fonds_reglages, [fond]: { ...propres, ...changement } } });
  }

  curseur(libelle, cle, min, max, pas, format) {
    const valeurInitiale = reglageFond(reglages, this.cle, this.fonds)[cle];
    const sortie = el('output', {}, format(valeurInitiale));
    let minuterie = null;
    const champ = el('input', { type: 'range', min, max, step: pas, value: valeurInitiale,
      oninput: (e) => {
        const valeur = Number(e.target.value);
        sortie.textContent = format(valeur);
        clearTimeout(minuterie);
        minuterie = setTimeout(() => this.regler({ [cle]: valeur }), cle === 'gamma' ? 200 : 0);
      } });
    return el('label', { class: 'curseur' }, el('span', {}, libelle), champ, sortie);
  }

  rendre() {
    const actuel = reglageFond(reglages, this.cle, this.fonds);
    const signe = (v) => (v > 0 ? `+${v.toFixed(2)}` : v.toFixed(2)).replace('.', ',');
    const centre = (cle) => this.curseur({ saturation: 'Saturation', luminosite: 'Luminosité', contraste: 'Contraste' }[cle],
      cle, -1, 1, 0.05, signe);
    const choixFond = this.fonds.find((f) => f.id === actuel.fond);
    this.conteneur.replaceChildren(...[
      this.reglagesOuverts && choixFond.panneau ? el('div', { class: 'reglages-fond' },          // fond personnalisé : son propre contenu
        el('p', {}, choixFond.nom, el('small', {}, choixFond.detail)),
        choixFond.panneau(actuel, {
          regler: (changement, { rendre = true } = {}) => { this.regler(changement); if (rendre) this.rendre(); },
          rendre: () => this.rendre(),
        })) : null,
      this.reglagesOuverts && !choixFond.panneau ? el('div', { class: 'reglages-fond' },
        el('p', {}, choixFond.nom, el('small', {}, choixFond.detail)),
        this.curseur('Gamma', 'gamma', 0.5, 4, 0.05, (v) => v.toFixed(2).replace('.', ',')),
        centre('saturation'), centre('luminosite'), centre('contraste'),
        el('button', { type: 'button', class: 'bouton discret', onclick: () => {
          this.regler({ gamma: 1, saturation: 0, luminosite: 0, contraste: 0 });
          this.rendre();
        } }, 'Couleurs d’origine')) : null,
      this.supplement?.panneau(),
      el('div', { class: 'boutons-fonds', role: 'group', 'aria-label': 'Fond de plan' },
        this.fonds.map((f) => el('button', { type: 'button', title: f.nom, 'aria-pressed': String(f.id === actuel.fond),
          class: f.picto ? 'picto-fond' : null, 'aria-label': f.picto ? f.nom : null,
          onclick: () => { modifier({ [this.cle]: f.id }); this.rendre(); } }, f.picto ? picto(f.picto) : f.court)),
        this.supplement?.bouton(() => this.rendre()),
        el('button', { type: 'button', class: 'roue',
          title: choixFond.panneau ? 'Réglages de ce fond' : 'Réglages de ce fond (gamma, saturation, luminosité, contraste)',
          'aria-expanded': String(this.reglagesOuverts), onclick: () => { this.reglagesOuverts = !this.reglagesOuverts; this.rendre(); } },
        picto('roue'))),
    ].filter(Boolean));
  }
}

// --- Passages (heatmap) : légende JET de 1 à nmax (automatique) ; roue crantée : épaisseur des traits, assombrissement du fond,
// distance des traces de la course au point choisi --------------------------------------------------
export class BlocHeatmap extends Bloc {
  // fond : le fond de la page (FOND_SOMBRE), dont le voile se règle ici ; null s'il est indisponible (ou en essai).
  constructor(fond) {
    super();
    this.fond = fond;
    this.nmax = NMAX.defaut;
    this.reglagesOuverts = false;
    this.conteneur = el('div', { class: 'maplibregl-ctrl bloc-carte bloc-heatmap' });
    this.rendre();
  }

  // Rouge de la palette, recalculé par la carte : seule la légende change (un curseur en cours de glissement reste en place).
  afficherNmax(nmax) {
    this.nmax = nmax;
    this.texteNmax.textContent = `${nmax}+`;
    this.degrade.title = `Passages : 1 (bleu) à ${nmax} et plus (rouge) ; ${Math.round(CENTILE_ROUGE * 100)} % des pixels colorés `
      + `de la vue en ont ${nmax} ou moins`;
  }

  // Curseur appliqué pendant le glissement ; format(valeur) : texte affiché ; regler(valeur) : réglage à modifier.
  curseur(libelle, { min, max, pas }, valeur, format, regler) {
    const sortie = el('output', {}, format(valeur));
    return el('label', { class: 'curseur' }, el('span', {}, libelle),
      el('input', { type: 'range', min, max, step: pas, value: valeur, oninput: (e) => {
        const nouvelle = Number(e.target.value);
        sortie.textContent = format(nouvelle);
        regler(nouvelle);
      } }),
      sortie);
  }

  curseurEpaisseur() {
    return this.curseur('Épaisseur', EPAISSEUR, reglages.heatmap.epaisseur, (v) => `×${String(v).replace('.', ',')}`,
      (epaisseur) => modifier({ heatmap: { ...reglages.heatmap, epaisseur } }));
  }

  curseurVoile() {
    const { voile } = reglageFond(reglages, 'fond_heatmap', [this.fond]);
    return this.curseur('Assombrir', { min: 0, max: VOILE_MAX, pas: 0.05 }, voile, (v) => `${Math.round(v * 100)} %`,
      (valeur) => modifier({ fonds_reglages: { ...reglages.fonds_reglages, [this.fond.id]: { voile: valeur } } }));
  }

  // Course (bouton Animation de l'info-bulle) : pris en compte au prochain lancement.
  curseurRayon() {
    return this.curseur('Distance', RAYON_COURSE, reglages.heatmap.course.rayon, (v) => `${v} m`,
      (rayon) => modifier({ heatmap: { ...reglages.heatmap, course: { ...reglages.heatmap.course, rayon } } }));
  }

  rendre() {
    const degrade = Array.from({ length: 9 }, (_, k) => jet(k / 8)).join(', ');
    this.degrade = el('span', { class: 'degrade', style: { background: `linear-gradient(to right, ${degrade})` } });
    this.texteNmax = el('span', {});
    this.conteneur.replaceChildren(...[
      this.reglagesOuverts ? el('div', { class: 'reglages-fond' },
        el('p', {}, 'Passages', el('small', {}, `Couleur de chaque pixel selon le nombre de passages ; rouge au `
          + `${Math.round(CENTILE_ROUGE * 100)}e centile des pixels de la vue, ${NMAX.min} au moins`)),
        this.curseurEpaisseur(),
        this.fond ? this.curseurVoile() : null,
        el('p', { class: 'partie' }, 'Animation', el('small', {}, 'Traces qui passent à cette distance au plus du point choisi')),
        this.curseurRayon()) : null,
      el('div', { class: 'legende-passages' },
        el('span', {}, '1'), this.degrade, this.texteNmax,
        el('button', { type: 'button', class: 'roue', title: 'Réglages de la heatmap (épaisseur, assombrir le fond, distance de l’animation)',
          'aria-expanded': String(this.reglagesOuverts),
          onclick: () => { this.reglagesOuverts = !this.reglagesOuverts; this.rendre(); } }, picto('roue'))),
    ].filter(Boolean));
    this.afficherNmax(this.nmax);
  }
}

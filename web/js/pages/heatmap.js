// Heatmap : nombre de passages par pixel des activités filtrées (filtres propres à la page : `filtres_heatmap`), sur un fond sombre.
// Traces au niveau de détail du zoom, chacun lu une fois à la demande (ETag). `?essai=lignes` : traces de synthèse, sans fond ni
// filtres (vérification du comptage, sans Internet). Info-bulles : passages autour du pointeur au survol ; au clic ou à l'appui,
// avec le pegman Street View et le bouton Animation (course des traces depuis ce point : heatmap/course.js). Durées du premier
// affichage : console et mesures `heatmap : …` de performance (relevées par le banc de test).
import { lire } from '../noyau/api.js';
import { $, activerOndulations, el, suivreHauteurUtile } from '../noyau/dom.js';
import { enregistrerLibelles } from '../noyau/format.js';
import { signaler } from '../noyau/message.js';
import { picto } from '../noyau/pictos.js';
import { chargerReglages, modifier, reglages, surChangement } from '../noyau/reglages.js';
import { indexerFamilles } from '../donnees/categories.js';
import { creerFiltre } from '../donnees/filtres.js';
import { empaqueter, tableVisibles, tracesEssai, VUE_ESSAI } from '../donnees/passages.js';
import { BlocFiltres, BlocHeatmap } from '../rendu/blocs.js';
import { bulleSurvol as creerBulleSurvol } from '../rendu/bulles.js';
import { chargerStyleSombre, FOND_SOMBRE } from '../rendu/fond-sombre.js';
import { CarteHeatmap } from '../rendu/heatmap.js';
import { pegman } from '../rendu/streetview.js';
import { lireLigne } from '../rendu/table.js';
import { activerBalayage } from '../gestes/balayage.js';
import { enCours, lancer, survolerCourse } from './heatmap/course.js';

const CLE_VUE = 'tracker-vue';  // vue partagée avec Traces (même onglet du navigateur) : passer de l'une à l'autre garde le lieu
const essai = new URLSearchParams(location.search).get('essai') === 'lignes';
const survolPossible = matchMedia('(hover: hover)').matches;  // pas d'info-bulle de survol au doigt
const etat = { familles: null, toutes: [] };  // lu par le bloc Filtres
const blocFiltres = new BlocFiltres(etat, {
  lire: () => reglages.filtres_heatmap,
  modifier: (changement) => modifier({ filtres_heatmap: { ...reglages.filtres_heatmap, ...changement } }),
});
const niveaux = new Map();                     // niveau de détail → chargement (une fois)
let rangDe = new Map();                        // identifiant d'activité → rang dans la table des visibles
let familleDe = () => null;
let carte = null;
let bulleSurvol = null;

const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;

// Survol (ordinateur) : passages autour du pointeur ; pendant une course, dates des têtes sous le pointeur (heatmap/course.js).
function survoler(passages, position) {
  if (!survolPossible) return;
  if (enCours()) survolerCourse();
  if (!passages || enCours()) {
    bulleSurvol?.remove();
    return;
  }
  bulleSurvol ??= creerBulleSurvol();
  bulleSurvol.setLngLat(position).setText(pluriel(passages, 'passage')).addTo(carte.carte);
}

// Clic ou appui : info-bulle figée, passages, pegman Street View (comme un point de la page d'une activité) et bouton Animation
// (pas en essai : traces de synthèse, sans serveur). Rien pendant une course.
function bulleIci(passages, position) {
  if (enCours()) return;
  bulleSurvol?.remove();
  const bulle = new maplibregl.Popup({ focusAfterOpen: false });
  const animation = essai ? null : el('button', { type: 'button', class: 'bouton animation',
    title: `Course des traces qui passent à ${reglages.heatmap.course.rayon} m de ce point, parties ensemble`, onclick: () => {
      bulle.remove();
      lancer(carte, position, { idsVisibles: new Set(idsVisibles()), rangDe, debutDe, survol: survolPossible,
        basculer: basculerCourse })
        .catch((erreur) => signaler(`Course impossible : ${erreur.message}`, true));
    } }, picto('lecture'), 'Animation');
  const contenu = el('div', { class: 'bulle-point' }, pegman(position.lat, position.lng), pluriel(passages, 'passage'), animation);
  bulle.setLngLat(position).setDOMContent(contenu).addTo(carte.carte);
}

// Pendant une course : filtres masqués (le lecteur les remplace), info-bulle de survol fermée.
function basculerCourse(oui) {
  document.body.classList.toggle('en-course', oui);
  bulleSurvol?.remove();
}

// Départ d'une activité (rangDe : rang dans etat.toutes).
const debutDe = (id) => etat.toutes[rangDe.get(id)].debut;

// Activités qui passent les filtres (toutes en essai).
const idsVisibles = () => (essai ? [...rangDe.keys()] : etat.toutes.filter(creerFiltre(reglages.filtres_heatmap, familleDe)).map((a) => a.id));

function majVisibles() {
  carte.definirVisibles(tableVisibles(idsVisibles().map((id) => rangDe.get(id)), rangDe.size));
}

surChangement((changement) => {
  if (!carte) return;
  const cles = Object.keys(changement);
  if (cles.includes('filtres_heatmap')) majVisibles();
  if (cles.includes('heatmap')) carte.definirEpaisseur(reglages.heatmap.epaisseur);
  if (cles.includes('fonds_reglages')) carte.appliquerFond(reglages);
});

// Niveau de détail lu et empaqueté une seule fois ; en cas d'échec, une nouvelle tentative au prochain besoin.
function chargerNiveau(n) {
  if (!niveaux.has(n)) {
    const debut = performance.now();
    niveaux.set(n, (essai ? Promise.resolve(tracesEssai()) : lire(`/api/traces?niveau=${n}`))
      .then((traces) => {
        carte.definirNiveau(n, empaqueter(traces, rangDe));
        performance.measure(`heatmap : niveau ${n}`, { start: debut, end: performance.now() });
      })
      .catch((erreur) => {
        niveaux.delete(n);
        signaler(`Traces non chargées : ${erreur.message}`, true);
      }));
  }
  return niveaux.get(n);
}

// Vue de départ : celle quittée dans cet onglet (Traces ou Heatmap), sinon le cadrage retenu sur Traces, sinon la France.
function vueInitiale() {
  if (essai) return VUE_ESSAI;
  const quittee = JSON.parse(sessionStorage.getItem(CLE_VUE) ?? 'null');
  if (quittee) return { center: quittee.centre, zoom: quittee.zoom, bearing: quittee.cap ?? 0 };
  const e = reglages.cadrage;
  return e ? { bounds: [[e[0], e[1]], [e[2], e[3]]] } : { center: [2.6, 46.6], zoom: 5 };
}

// Fond indisponible (Internet) : la heatmap s'affiche quand même, sans fond.
const fondSombre = () => chargerStyleSombre().then(() => FOND_SOMBRE, (erreur) => {
  signaler(`Fond sombre indisponible (${erreur.message}) : heatmap sans fond.`, true);
  return null;
});

async function lireActivites() {
  const [familles, activites] = await Promise.all([lire('/api/familles'), lire('/api/activites')]);
  enregistrerLibelles(familles.types);
  etat.familles = familles;
  etat.toutes = activites.lignes.map(lireLigne);
  ({ familleDe } = indexerFamilles(familles));
  rangDe = new Map(etat.toutes.map((a, rang) => [a.id, rang]));
}

suivreHauteurUtile();
activerOndulations();
activerBalayage();

async function demarrer() {
  const debut = performance.now();
  const [, , fond] = await Promise.all([chargerReglages(signaler), essai ? null : lireActivites(), essai ? null : fondSombre()]);
  if (essai) rangDe = new Map(Object.keys(tracesEssai()).map((id, rang) => [Number(id), rang]));
  carte = new CarteHeatmap($('carte'), { vueInitiale: vueInitiale(), auSurvol: survoler, auClic: bulleIci });
  if (!essai) carte.carte.addControl(blocFiltres, 'top-left');
  const blocHeatmap = new BlocHeatmap(fond);
  carte.carte.addControl(blocHeatmap, 'bottom-right');
  carte.suivreNmax((n) => blocHeatmap.afficherNmax(n));
  await carte.initialiser(fond, reglages);
  if (!essai) blocFiltres.rendre();
  carte.definirEpaisseur(reglages.heatmap.epaisseur);
  majVisibles();
  const pret = performance.now();
  carte.carte.on('zoom', () => chargerNiveau(carte.niveauVoulu()));
  carte.carte.on('moveend', () => sessionStorage.setItem(CLE_VUE, JSON.stringify(carte.vue())));
  const voulu = carte.niveauVoulu();
  await Promise.all([chargerNiveau(0), chargerNiveau(voulu)]);
  const charge = performance.now();
  carte.carte.once('render', () => requestAnimationFrame(() => {
    const mesurer = (nom, depuis, jusqua = performance.now()) => {
      performance.measure(`heatmap : ${nom}`, { start: depuis, end: jusqua });
      return `${nom} ${Math.round(jusqua - depuis)} ms`;
    };
    console.info(`heatmap : niveau ${voulu} ; ${[mesurer('carte', debut, pret), mesurer('traces', pret, charge),
      mesurer('première image', charge), mesurer('total', debut)].join(', ')}`);
  }));
}

demarrer().catch((erreur) => signaler(`Chargement impossible : ${erreur.message}`, true));

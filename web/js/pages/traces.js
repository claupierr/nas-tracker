// Accueil : carte, filtres, table et indicateurs de la sélection, mise à jour depuis Garmin.
import { lire } from '../noyau/api.js';
import { BlocFiltres, BlocFonds } from '../rendu/blocs.js';
import { CarteTraces, empriseDe } from '../rendu/carte.js';
import { $, activerOndulations, el, suivreHauteurUtile } from '../noyau/dom.js';
import { creerFiltre } from '../donnees/filtres.js';
import { dateCourte, distance, duree, enregistrerLibelles, libelleType, metres, nombre } from '../noyau/format.js';
import { signaler } from '../noyau/message.js';
import { animerRepli, marquerRepli } from '../gestes/repli.js';
import { brancherPoignee } from '../gestes/poignee.js';
import { suiviImport } from '../rendu/suivi-import.js';
import { picto } from '../noyau/pictos.js';
import { pegman } from '../rendu/streetview.js';
import { activerBalayage } from '../gestes/balayage.js';
import { chargerReglages, modifier, reglages, surChangement } from '../noyau/reglages.js';
import { lienActivite, lireLigne, TableActivites } from '../rendu/table.js';
import { indexerFamilles } from '../donnees/categories.js';

const CLES_FILTRES = ['periode', 'distance', 'familles_masquees', 'types_masques', 'piscine'];
const CLES_FOND = ['fond', 'fonds_reglages'];  // l'accueil a son propre fond (`fond_activite` : page d'activité)
const CLE_VUE = 'tracker-vue';

const etat = { familles: null, toutes: [], parId: new Map(), version: null, import: null, filtrees: [] };
let familleDe = () => null;
let couleurDe = () => '#868e96';
let survolActuel = null;
let carte = null;

const table = new TableActivites($('table'), $('defilement'), { auSurvol: survoler });
const blocFiltres = new BlocFiltres(etat, { lire: () => reglages, modifier });
function survoler(id) {
  if (id === survolActuel) return;
  survolActuel = id;
  carte.surligner(id);
  table.surligner(id);
}

function ouvrirBulle(ids, position) {
  const { lng, lat } = position;  // point cliqué (LngLat)
  const activites = ids.map((id) => etat.parId.get(id)).filter(Boolean);
  const premieres = activites.slice(0, 6);
  // info-bulle figée (clic) : pegman Street View dans l'en-tête, à côté de la croix de fermeture
  const contenu = el('div', { class: 'bulle' },
    pegman(lat, lng),
    el('ul', {}, premieres.map((a) => el('li', { style: { '--couleur': couleurDe(a.type) } },
      el('a', { href: lienActivite(a.id) }, a.nom || 'Sans titre'),
      el('span', {}, `${dateCourte(a.debut)}, ${libelleType(a.type)}`),
      el('span', {}, `${distance(a.distance)} en ${duree(a.duree)}`)))),
    activites.length > premieres.length ? el('p', {}, `et ${activites.length - premieres.length} autres ici`) : null);
  new maplibregl.Popup({ maxWidth: '320px', focusAfterOpen: false }).setLngLat(position).setDOMContent(contenu).addTo(carte.carte);
}

// --- Familles, filtres, sélection ---------------------------------------------------------------
// Couleur et épaisseur de chaque type, d'après sa famille : expressions MapLibre.
function apparence() {
  const { types } = etat.familles;
  const { autres, parId } = indexerFamilles(etat.familles);
  const expression = (champ) => (types.length
    ? ['match', ['get', 'type'], ...types.flatMap((t) => [t.type, parId.get(t.famille)[champ]]), autres[champ]]
    : autres[champ]);
  return { couleurs: expression('couleur'), epaisseurs: expression('epaisseur') };
}

function indexer() {
  ({ familleDe, couleurDe } = indexerFamilles(etat.familles));
  carte?.definirApparence(apparence());
}

async function refiltrer() {
  etat.filtrees = etat.toutes.filter(creerFiltre(reglages, familleDe));
  blocFiltres.rendre();
  try {
    if (await carte.definirFiltrees(etat.filtrees)) majSelection();
  } catch (erreur) {
    signaler(`Traces non chargées : ${erreur.message}`, true);
  }
}

async function majVue() {
  try {
    if (await carte.majDetail()) majSelection();
  } catch (erreur) {
    signaler(`Traces non chargées : ${erreur.message}`, true);
  }
}

function majSelection() {
  const vue = carte.vue();
  const visibles = etat.filtrees.filter((a) => !a.emprise || carte.estVisible(a, vue));
  const somme = (cle) => visibles.reduce((total, a) => total + a[cle], 0);
  $('kpi-nombre').textContent = nombre(visibles.length);
  $('kpi-nombre-libelle').textContent = visibles.length > 1 ? 'activités' : 'activité';
  $('kpi-distance').textContent = distance(somme('distance'));
  $('kpi-duree').textContent = duree(somme('duree'));
  $('kpi-denivele').textContent = metres(somme('denivele'));
  $('nombre-table').textContent = nombre(visibles.length);
  let vide = 'Aucune activité dans cette partie de la carte.';
  if (!etat.toutes.length) vide = 'Aucune activité importée : enregistrer la clé Garmin (molette Paramètres, module Garmin), puis l’icône Mise à jour.';
  else if (!etat.filtrees.length) vide = 'Aucune activité pour ces filtres : les élargir (bloc Filtres de la carte).';
  table.afficher(visibles, couleurDe, vide);
}

// Effets d'un changement de réglage (le stockage et l'envoi sont dans reglages.js).
surChangement((changement) => {
  const cles = Object.keys(changement);
  if (carte && cles.some((c) => CLES_FILTRES.includes(c))) refiltrer();
  if (cles.some((c) => CLES_FOND.includes(c))) carte?.appliquerFond(reglages);
  if (cles.includes('piscine')) $('c-piscine').checked = changement.piscine;
  if (cles.includes('table')) disposerTable();
});

// --- Cadrage --------------------------------------------------------------------------------------
// Vue de départ : celle quittée dans cet onglet (retour d'une page d'activité), sinon le cadrage retenu,
// sinon l'ensemble des traces filtrées.
function vueInitiale() {
  const quittee = JSON.parse(sessionStorage.getItem(CLE_VUE) ?? 'null');
  if (quittee) return { center: quittee.centre, zoom: quittee.zoom, bearing: quittee.cap ?? 0 };
  const emprise = reglages.cadrage ?? empriseDe(etat.filtrees);
  return emprise ? { bounds: [[emprise[0], emprise[1]], [emprise[2], emprise[3]]] } : { center: [2.6, 46.6], zoom: 5 };
}

function revenirAuCadrage(animer = false) {
  if (reglages.cadrage) carte.appliquerCadrage(reglages.cadrage, animer);
  else carte.cadrer(etat.filtrees, animer);
}

// --- Panneau de la table : rabattable et redimensionnable ---------------------------------------
const panneau = $('panneau-table');
// État final du panneau (DOM seulement) ; le repli lui-même est animé par repli.js.
function appliquerTable(repliee) {
  panneau.classList.toggle('repliee', repliee);
  panneau.style.height = repliee ? '' : `${Math.round(reglages.table.hauteur * 1000) / 10}dvh`;
  $('b-replier').setAttribute('aria-expanded', String(!repliee));
  marquerRepli(panneau, repliee);
}
const disposerTable = () => appliquerTable(reglages.table.repliee);

$('b-replier').addEventListener('click', () => animerRepli(panneau, !reglages.table.repliee, {
  appliquer: appliquerTable,
  apres: (repliee) => modifier({ table: { ...reglages.table, repliee } }),
}));

brancherPoignee($('poignee'), panneau, {
  maximum: 0.9,
  replie: () => reglages.table.repliee,
  classeRepli: 'repliee',
  hauteurClavier: () => (reglages.table.repliee ? 0.1 : reglages.table.hauteur),
  enregistrer: (hauteur) => modifier({ table: { hauteur, repliee: false } }),
});

// --- Données et mise à jour depuis Garmin -------------------------------------------------------
async function lireDonnees() {
  const [familles, activites, traces] = await Promise.all([
    lire('/api/familles'), lire('/api/activites'), lire('/api/traces?niveau=0')]);
  etat.familles = familles;
  etat.version = activites.version;
  etat.toutes = activites.lignes.map(lireLigne);
  enregistrerLibelles(familles.types);
  etat.parId = new Map(etat.toutes.map((a) => [a.id, a]));
  return traces;
}

async function rafraichir() {
  const traces = await lireDonnees();
  indexer();
  carte.definirDonnees(etat.toutes, traces);
  await refiltrer();
}

// Icône de mise à jour : tourne et reste inactive pendant un import.
function majBoutonImport() {
  const enCours = Boolean(etat.import?.en_cours);
  $('b-maj').classList.toggle('en-cours', enCours);
  $('b-maj').disabled = enCours;
}

const importGarmin = suiviImport({ etat, signaler, auChangement: majBoutonImport, donneesChangees: rafraichir });

$('c-piscine').addEventListener('change', (e) => modifier({ piscine: e.target.checked }));
$('b-maj').prepend(picto('maj'));
$('b-parametres').prepend(picto('roue'));
$('b-maj').addEventListener('click', importGarmin.lancer);

// --- Démarrage : la carte naît avec la vue, les couleurs et les fonds définitifs ------------------
suivreHauteurUtile();
activerOndulations();
activerBalayage();

async function demarrer() {
  const [, imports, traces] = await Promise.all([chargerReglages(signaler), lire('/api/import'), lireDonnees()]);
  etat.import = imports;
  majBoutonImport();
  $('c-piscine').checked = reglages.piscine;
  disposerTable();
  indexer();
  etat.filtrees = etat.toutes.filter(creerFiltre(reglages, familleDe));
  carte = new CarteTraces($('carte'), {
    vueInitiale: vueInitiale(),
    auClic: ouvrirBulle,
    auSurvol: survoler,
    auRevenir: () => revenirAuCadrage(true),
    auRetenir: () => {
      modifier({ cadrage: carte.cadrage() });
      signaler('Cadrage retenu : la carte s’ouvrira sur cette vue, sur tous les appareils.');
    },
  });
  carte.carte.addControl(blocFiltres, 'top-left');
  carte.carte.addControl(new BlocFonds('fond'), 'bottom-right');
  await carte.initialiser(reglages, apparence());
  carte.definirDonnees(etat.toutes, traces);
  carte.carte.on('moveend', () => {
    sessionStorage.setItem(CLE_VUE, JSON.stringify({ centre: carte.carte.getCenter().toArray(),
      zoom: carte.carte.getZoom(), cap: carte.carte.getBearing() }));
    majVue();
  });
  await refiltrer();
  if (imports.en_cours) importGarmin.suivre();
}

demarrer().catch((erreur) => signaler(`Chargement impossible : ${erreur.message}`, true));

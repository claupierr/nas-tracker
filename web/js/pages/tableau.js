// Tableau de bord : filtres généraux (familles et types, métrique) ; évolution (histogramme empilé par
// famille, vue glissante : glisser pour remonter le temps, molette ou pincement pour changer d'échelle, de la
// semaine à l'année) ; comparaison des années (cumul jour par jour depuis le 1er janvier, une couleur fixe et
// contrastée par année). KPI en tête (activités, distance, durée, dénivelé + sur 365 jours glissants, selon les
// filtres) ; les deux graphiques se replient. Choix mémorisés sur le serveur (réglage `tableau`).
import { lire } from '../noyau/api.js';
import { activerBalayage } from '../gestes/balayage.js';
import { indexerFamilles } from '../donnees/categories.js';
import { courbes, dimensionner, GAUCHE, histogramme, L } from '../rendu/diagrammes.js';
import { $, activerOndulations, el, telephoneEtroit } from '../noyau/dom.js';
import { basculeur, casesTypes, pictoFamille } from '../rendu/familles.js';
import { TYPE_PISCINE } from '../donnees/filtres.js';
import { dateCourte, distance, duree, enregistrerLibelles, jour, metres, nombre } from '../noyau/format.js';
import { fermerInfobulle, zoneGraphique } from '../rendu/graphique.js';
import { signaler } from '../noyau/message.js';
import { picto } from '../noyau/pictos.js';
import { chargerReglages, modifier, reglages } from '../noyau/reglages.js';
import { animerRepli, marquerRepli } from '../gestes/repli.js';
import { lireLigne } from '../rendu/table.js';

const JOUR_MS = 86400000;
// Dans l'ordre des pictos (et des KPI) : activités, distance, durée, dénivelé +.
const METRIQUES = {
  activites: { libelle: 'Activités', picto: 'activites', entier: true, valeur: () => 1, format: (n) => nombre(n) },
  distance: { libelle: 'Distance', picto: 'distance', valeur: (a) => a.distance / 1000, format: (km) => distance(km * 1000) },
  duree: { libelle: 'Durée', picto: 'duree', valeur: (a) => a.duree / 3600, format: (h) => duree(h * 3600) },
  denivele: { libelle: 'Dénivelé +', picto: 'denivele', valeur: (a) => a.denivele, format: (m) => metres(m) },
};
const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
// Évolution : vue glissante de `jours` jours finissant au jour `fin` (null : aujourd'hui) ; l'échelle des
// barres suit l'étendue (semaines sous 6 mois, mois jusqu'à 3 ans, années au-delà).
const EVOLUTION_DEFAUT = { jours: 365, fin: null };
const JOURS_MIN = 56, JOURS_MAX = 10958;
const granulariteDe = (jours) => (jours < 183 ? 'semaine' : jours <= 1096 ? 'mois' : 'annee');
const NOMS_GRANULARITE = { semaine: 'par semaine', mois: 'par mois', annee: 'par année' };

let choix = null;
let memorise = '';

function memoriser() {
  const { metrique, familles_masquees, types_masques, comparaison, replies } = choix;
  const tableau = { metrique, familles_masquees, types_masques, evolution: { ...choix.evolution }, comparaison, replies };
  const texte = JSON.stringify(tableau);
  if (texte !== memorise) { memorise = texte; modifier({ tableau }); }
}
let donnees = null;

const date = (texte) => new Date(`${texte}T12:00:00`);
const lundi = (d) => { const l = new Date(d); l.setDate(l.getDate() - ((l.getDay() + 6) % 7)); return l; };

function cle(texte, granularite) {
  if (granularite === 'annee') return texte.slice(0, 4);
  if (granularite === 'mois') return texte.slice(0, 7);
  return jour(lundi(date(texte)));
}

// Périodes successives qui recouvrent `debut` à `fin` (« AAAA-MM-JJ »), au pas de la granularité :
// { cle, libelle, debut, fin } (bornes en millisecondes, fin exclue).
function periodes(debut, fin, granularite) {
  const suite = [];
  const d = date(debut);
  if (granularite === 'annee') d.setMonth(0, 1);
  else if (granularite === 'mois') d.setDate(1);
  else d.setTime(lundi(d).getTime());
  while (jour(d) <= fin) {
    const texte = jour(d), depart = d.getTime();
    let periode;
    if (granularite === 'annee') { periode = { cle: texte.slice(0, 4), libelle: texte.slice(0, 4) }; d.setFullYear(d.getFullYear() + 1); }
    else if (granularite === 'mois') {
      periode = { cle: texte.slice(0, 7), libelle: `${MOIS_COURTS[d.getMonth()]} ${String(d.getFullYear()).slice(2)}` };
      d.setMonth(d.getMonth() + 1);
    } else { periode = { cle: texte, libelle: `${texte.slice(8)}/${texte.slice(5, 7)}` }; d.setDate(d.getDate() + 7); }
    suite.push({ ...periode, debut: depart, fin: d.getTime() });
  }
  return suite;
}

// Métrique : boutons segmentés à pictos.
const choixMetrique = () => el('div', { class: 'segments petits', role: 'group', 'aria-label': 'Métrique' },
  Object.entries(METRIQUES).map(([valeur, m]) => el('label', { title: m.libelle },
    el('input', { type: 'radio', name: 'metrique', checked: choix.metrique === valeur, 'aria-label': m.libelle,
      onchange: () => { choix.metrique = valeur; rendre(); } }), el('span', {}, picto(m.picto)))));

// --- Données filtrées -----------------------------------------------------------------------------
function activitesRetenues() {
  const masquees = new Set(choix.familles_masquees), typesMasques = new Set(choix.types_masques);
  return donnees.activites.filter((a) => !masquees.has(donnees.familleDe(a.type)) && !typesMasques.has(a.type));
}

// --- Graphique d'évolution : vue glissante ------------------------------------------------------
const aujourdhui = () => date(jour(new Date())).getTime();

// KPI : activités, distance, durée et dénivelé + des 365 derniers jours (aujourd'hui compris), selon les filtres
// des familles et des types, quelle que soit la métrique ou l'étendue de l'évolution.
function afficherKpi(retenues) {
  const debut = jour(new Date(aujourdhui() - 364 * JOUR_MS));
  const recentes = retenues.filter((a) => a.debut.slice(0, 10) >= debut);
  const somme = (cle) => recentes.reduce((total, a) => total + a[cle], 0);
  const kpi = (valeur, libelle) => el('div', {}, el('dt', {}, libelle), el('dd', {}, valeur));
  $('t-kpi').replaceChildren(el('p', { class: 'legende-kpi' }, '365 derniers jours'),
    el('dl', { class: 'kpi-tableau', 'aria-live': 'polite' },
      kpi(nombre(recentes.length), recentes.length > 1 ? 'activités' : 'activité'), kpi(distance(somme('distance')), 'distance'),
      kpi(duree(somme('duree')), 'durée'), kpi(metres(somme('denivele')), 'dénivelé +')));
}

function bornesEvolution() {
  const { jours, fin } = choix.evolution;
  const t1 = fin ? date(fin).getTime() : aujourdhui();
  return [t1 - (jours - 1) * JOUR_MS, t1 + JOUR_MS];  // dernier jour compris
}

// Nouvelle vue : étendue bornée, fin jamais après aujourd'hui (null quand c'est aujourd'hui).
function reglerEvolution(jours, finMs) {
  jours = Math.min(JOURS_MAX, Math.max(JOURS_MIN, jours));
  const finJour = Math.min(aujourdhui(), Math.max(date('1970-01-01').getTime() + jours * JOUR_MS, finMs));
  choix.evolution = { jours, fin: finJour >= aujourdhui() ? null : jour(new Date(finJour)) };
}

// Total de la barre la plus haute sur tout l'historique, au pas de la granularité : l'axe vertical de l'évolution
// se cale sur la série complète, y compris les périodes hors de la vue. Mis en cache par jeu d'activités retenues
// (renouvelé à chaque changement de filtre ou de métrique) et par granularité.
const maximums = new WeakMap();
function maximumSerie(retenues, metrique, granularite) {
  if (!maximums.has(retenues)) maximums.set(retenues, new Map());
  const memo = maximums.get(retenues);
  if (!memo.has(granularite)) {
    const totaux = new Map();
    for (const a of retenues) {
      const periode = cle(a.debut.slice(0, 10), granularite);
      totaux.set(periode, (totaux.get(periode) ?? 0) + metrique.valeur(a));
    }
    memo.set(granularite, Math.max(0, ...totaux.values()));
  }
  return memo.get(granularite);
}

function dessinEvolution(retenues, metrique) {
  const [t0, t1] = bornesEvolution();
  const debut = jour(new Date(t0)), fin = jour(new Date(t1 - JOUR_MS));
  const granularite = granulariteDe(choix.evolution.jours);
  const suite = periodes(debut, fin, granularite);
  const index = new Map(suite.map((p, k) => [p.cle, k]));
  const premiere = jour(new Date(suite[0].debut));
  const parFamille = new Map();
  for (const a of retenues) {
    const texte = a.debut.slice(0, 10);
    if (texte < premiere || texte > fin) continue;
    const k = index.get(cle(texte, granularite));
    if (k === undefined) continue;
    const famille = donnees.familleDe(a.type);
    if (!parFamille.has(famille)) parFamille.set(famille, new Array(suite.length).fill(0));
    parFamille.get(famille)[k] += metrique.valeur(a);
  }
  const series = donnees.familles.filter((f) => parFamille.has(f.id))
    .map((f) => ({ famille: f, nom: f.nom, couleur: f.couleur, valeurs: parFamille.get(f.id) }));
  return {
    titre: `${dateCourte(debut)} au ${dateCourte(fin)}, ${NOMS_GRANULARITE[granularite]}`,
    ...(series.length ? histogramme(suite, series, metrique, t0, t1, maximumSerie(retenues, metrique, granularite))
      : { racine: el('p', { class: 'aide vide' }, 'Aucune activité sur cette période.'), survol: null }),
    legende: series.map((s) => el('li', { style: { '--couleur': s.couleur } }, pictoFamille(s.famille), s.nom)),
  };
}

// Carte repliable (comme celsius) : chevron dans le titre, repli animé (repli.js), état mémorisé sur le serveur. Un
// clic sur l'en-tête, hors boutons d'action, replie ou déplie.
function carteRepliable(id, intitule, complement, actions, ...corps) {
  const replie = choix.replies.includes(id);
  const section = el('section', { class: `carte-tableau ensemble${replie ? ' replie' : ''}` });
  marquerRepli(section, replie);
  const bouton = el('button', { type: 'button', class: 'replier', 'aria-expanded': String(!replie), 'aria-controls': `contenu-${id}` },
    picto('chevron'), intitule);
  const basculer = () => animerRepli(section, !section.classList.contains('replie'), {
    appliquer: (ferme) => { section.classList.toggle('replie', ferme); bouton.setAttribute('aria-expanded', String(!ferme)); },
    apres: (ferme) => {
      choix.replies = ferme ? [...choix.replies.filter((x) => x !== id), id] : choix.replies.filter((x) => x !== id);
      memoriser();
    },
  });
  section.append(
    el('header', { onclick: (e) => { if (!e.target.closest('.bouton')) basculer(); } }, el('h2', {}, bouton, complement), actions),
    el('div', { class: 'repliable', id: `contenu-${id}` }, ...corps));
  return section;
}

function graphiqueEvolution(retenues, metrique) {
  const titre = el('small', {});
  const legende = el('ul', { class: 'legende familles' });
  const parDefaut = el('button', { type: 'button', class: 'bouton petit', title: 'Revenir aux 12 derniers mois, par mois',
    onclick: () => { choix.evolution = { ...EVOLUTION_DEFAUT }; redessiner(); memoriser(); } }, picto('retablir'), 'Par défaut');
  let graphique = null;
  const redessiner = () => {
    const dessin = dessinEvolution(retenues, metrique);
    titre.textContent = dessin.titre;
    graphique.afficher(dessin.racine, dessin.survol);
    legende.replaceChildren(...dessin.legende);
    parDefaut.disabled = choix.evolution.jours === EVOLUTION_DEFAUT.jours && choix.evolution.fin === null;
  };
  graphique = zoneGraphique({
    titre: 'Glisser pour remonter le temps ; molette ou pincement pour changer d’échelle',
    geometrie: () => ({ gauche: GAUCHE, largeur: L }),
    vue: () => { const [t0, t1] = bornesEvolution(); return [t0, t1 - t0]; },
    regler: (debut, etendue) => reglerEvolution(etendue / JOUR_MS, debut + etendue - JOUR_MS),
    redessiner,
    memoriser,
  });
  redessiner();
  return carteRepliable('evolution', 'Évolution', titre, parDefaut, graphique.zone, legende);
}

// --- Comparaison des années : cumul jour par jour depuis le 1er janvier ----------------------------
// Couleur fixe par année (année modulo 8), dans un ordre qui fait se suivre des teintes très contrastées.
const COULEURS_ANNEES = ['#0070C0', '#FFC000', '#00B050', '#FF0000', '#00B0F0', '#FFFF00', '#C00000', '#92D050'];
const TEINTES_CLAIRES = new Set(['#FFFF00']);
const couleurAnnee = (an) => COULEURS_ANNEES[an % COULEURS_ANNEES.length];
const ANNEE_BISSEXTILE = 2024;  // libellés des jours (366)
// Vue de la comparaison : fenêtre de l'axe des jours, [debut, debut + jours] (indices 0 à 365), de 4 semaines à l'année.
const COMPARAISON_DEFAUT = { debut: 0, jours: 365 };
const JOURS_COMPARAISON_MIN = 28;

function graphiqueComparaison(retenues, metrique) {
  const c = choix.comparaison;
  const quantieme = (texte) => Math.round((date(texte) - date(`${texte.slice(0, 4)}-01-01`)) / JOUR_MS);
  const parAnnee = new Map();
  for (const a of retenues) {
    const an = Number(a.debut.slice(0, 4));
    if (!parAnnee.has(an)) parAnnee.set(an, new Array(366).fill(0));
    parAnnee.get(an)[quantieme(a.debut.slice(0, 10))] += metrique.valeur(a);
  }
  const anneeCourante = new Date().getFullYear();
  const rangCourant = quantieme(jour(new Date()));
  const annees = [...parAnnee.keys()].sort((a, b) => a - b);
  const series = annees.filter((an) => !c.masquees.includes(an)).map((an) => {
    let cumul = 0;
    const valeurs = parAnnee.get(an).map((v, k) => {
      if (an === anneeCourante && k > rangCourant) return null; // pas de futur pour l'année en cours
      cumul += v;
      return cumul;
    });
    const couleur = couleurAnnee(an);
    return { nom: String(an), valeurs, actuelle: an === anneeCourante, dernier: rangCourant, couleur, claire: TEINTES_CLAIRES.has(couleur) };
  });
  const libelles = Array.from({ length: 366 }, (_, k) => {
    const d = new Date(ANNEE_BISSEXTILE, 0, 1 + k);
    return `${d.getDate()} ${MOIS_COURTS[d.getMonth()]}`;
  });
  const basculerAnnee = (changement) => { Object.assign(choix.comparaison, changement); rendre(); };
  const parDefaut = el('button', { type: 'button', class: 'bouton petit', title: 'Voir toute l’année',
    onclick: () => { choix.comparaison.vue = { ...COMPARAISON_DEFAUT }; redessiner(); memoriser(); } }, picto('retablir'), 'Par défaut');
  let graphique = null;
  const redessiner = () => {
    const { debut, jours } = choix.comparaison.vue;
    if (series.length) {
      const dessin = courbes(libelles, series, metrique, [debut, jours]);
      graphique.afficher(dessin.racine, dessin.survol);
    } else {
      graphique.afficher(el('p', { class: 'aide' }, 'Aucune activité pour ces choix.'), null);
    }
    parDefaut.disabled = debut === COMPARAISON_DEFAUT.debut && jours === COMPARAISON_DEFAUT.jours;
  };
  graphique = zoneGraphique({
    titre: 'Glisser pour se déplacer ; molette ou pincement pour zoomer',
    geometrie: () => ({ gauche: GAUCHE, largeur: L }),
    vue: () => [choix.comparaison.vue.debut, choix.comparaison.vue.jours],
    regler: (debut, etendue) => {
      const jours = Math.min(COMPARAISON_DEFAUT.jours, Math.max(JOURS_COMPARAISON_MIN, etendue));
      choix.comparaison.vue = { jours, debut: Math.min(COMPARAISON_DEFAUT.jours - jours, Math.max(0, debut)) };
    },
    redessiner,
    memoriser,
  });
  redessiner();
  return carteRepliable('comparaison', 'Comparaison des années', el('small', {}, 'cumul jour par jour depuis le 1er janvier'), parDefaut,
    graphique.zone,
    el('ul', { class: 'legende annees' }, annees.map((an) => {
      const masquee = c.masquees.includes(an);
      return el('li', {}, el('button', { type: 'button', 'aria-pressed': String(!masquee), style: { '--couleur': couleurAnnee(an) },
        onclick: () => basculerAnnee({ masquees: masquee ? c.masquees.filter((x) => x !== an) : [...c.masquees, an] }) }, String(an)));
    })));
}

// --- Filtres généraux et rendu --------------------------------------------------------------------
// Familles : une barre de pictos colorés (appui : famille affichée ou masquée) ; le petit triangle ouvre la
// liste des types de la famille.
let familleOuverte = null;

function barreFamilles() {
  const { familles, types } = donnees.typesFamilles;
  const masquees = new Set(choix.familles_masquees), typesMasques = new Set(choix.types_masques);
  const basculer = basculeur(choix, (changement) => { Object.assign(choix, changement); rendre(); });
  const presentes = familles.filter((f) => types.some((t) => t.famille === f.id && t.nombre > 0));
  return el('div', { class: 'barre-familles', role: 'group', 'aria-label': 'Familles affichées' }, presentes.map((f, rang) => {
    const liste = types.filter((t) => t.famille === f.id && t.nombre > 0);
    const visible = !masquees.has(f.id);
    const ouverte = familleOuverte === f.id;
    const partielle = visible && liste.some((t) => typesMasques.has(t.type));
    return el('div', { class: 'famille-barre', style: { '--couleur': f.couleur } },
      el('button', { type: 'button', class: `picto-indicateur${partielle ? ' partielle' : ''}`, 'aria-pressed': String(visible),
        title: `${f.nom}${partielle ? ' (certains types masqués)' : ''}`, 'aria-label': f.nom,
        onclick: () => basculer('familles_masquees', f.id, !visible) }, pictoFamille(f)),
      el('button', { type: 'button', class: 'triangle', 'aria-expanded': String(ouverte), title: `Types de ${f.nom}`,
        'aria-label': `Types de ${f.nom}`, onclick: () => { familleOuverte = ouverte ? null : f.id; rendre(); } }, '▾'),
      ouverte ? el('div', { class: `contenu-deroulant${rang >= presentes.length / 2 ? ' a-droite' : ''}` },
        el('p', { class: 'titre-deroulant' }, f.nom), casesTypes(liste, typesMasques, !visible, basculer)) : null);
  }));
}

function rendre() {
  dimensionner();
  fermerInfobulle();
  const metrique = METRIQUES[choix.metrique];
  $('t-commandes').replaceChildren(el('div', { class: 'ligne' }, barreFamilles(), choixMetrique()));
  const retenues = activitesRetenues();
  afficherKpi(retenues);
  $('t-contenu').replaceChildren(graphiqueEvolution(retenues, metrique), graphiqueComparaison(retenues, metrique));
  memoriser();
}

// Clic hors de la liste des types ouverte : elle se referme.
document.addEventListener('click', (e) => {
  if (familleOuverte !== null && !e.target.closest('.famille-barre')) { familleOuverte = null; rendre(); }
});

telephoneEtroit.addEventListener('change', () => { if (donnees) rendre(); });

async function demarrer() {
  const [activites, familles] = await Promise.all([lire('/api/activites'), lire('/api/familles'), chargerReglages(signaler)]);
  const { metrique, familles_masquees, types_masques, evolution, comparaison, replies = [] } = reglages.tableau;
  choix = { metrique, familles_masquees: [...familles_masquees], types_masques: [...types_masques],
    evolution: { jours: evolution.jours, fin: evolution.fin },
    comparaison: { masquees: [...comparaison.masquees], vue: { ...(comparaison.vue ?? COMPARAISON_DEFAUT) } },
    replies: [...replies] };
  memorise = JSON.stringify(choix);
  enregistrerLibelles(familles.types);
  // activités sans trace ignorées, sauf la natation en piscine
  const liste = activites.lignes.map(lireLigne).filter((a) => a.emprise || a.type === TYPE_PISCINE);
  donnees = {
    activites: liste,
    familles: familles.familles,
    typesFamilles: familles,  // { familles, types } pour le filtre
    familleDe: indexerFamilles(familles).familleDe,
  };
  rendre();
}

activerOndulations();
activerBalayage();
demarrer().catch((erreur) => signaler(`Chargement impossible : ${erreur.message}`, true));

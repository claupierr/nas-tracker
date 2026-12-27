// Carnet d'entretien : composants rangés par groupe (un type d'activité, un nom, des zones d'inclusion et
// d'exclusion) ; usage cumulé des activités du groupe et indicateur d'usure. Chaque activité compte dans un
// seul groupe : les groupes à zones d'abord, puis les autres, chacun dans l'ordre du carnet.
import { envoyer, lire } from '../noyau/api.js';
import { activerBalayage } from '../gestes/balayage.js';
import { $, activerOndulations, el } from '../noyau/dom.js';
import { dateCourte, distance, duree, enregistrerLibelles, libelleType, metres, nombre } from '../noyau/format.js';
import { dansPolygone } from '../donnees/geo.js';
import { signaler } from '../noyau/message.js';
import { picto } from '../noyau/pictos.js';
import { decoder } from '../donnees/polyline.js';
import { brancherDetails } from '../gestes/repli.js';
import { chargerReglages, modifier, reglages } from '../noyau/reglages.js';
import { lireLigne } from '../rendu/table.js';
import { rendreTriable } from '../gestes/triable.js';
import { editerZones } from '../rendu/zones.js';

const INDICATEURS = {
  '': 'Aucun',
  km: 'Distance (km)',
  heures_mouvement: 'Durée en mouvement (h)',
  heures_totales: 'Durée totale (h)',
  echeance: 'Échéance (date)',
};
const JOUR_MS = 86400000;
const POIGNEE = 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01';
const etat = {
  composants: [], groupes: [], activites: [], familles: [], types: [],
  traces: new Map(),        // id d'activité → morceaux de la trace (niveau 0), pour l'éditeur de zones
  extremites: new Map(),    // id d'activité → [départ, arrivée] en [lng, lat]
  groupeDe: new Map(),      // id d'activité → id du groupe où elle compte
};

const aujourdhui = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const jours = (de, a) => Math.round((new Date(`${a}T12:00:00`) - new Date(`${de}T12:00:00`)) / JOUR_MS);

// --- Groupes ---------------------------------------------------------------------------------------
// Nom affiché : celui choisi ; sinon le type, numéroté quand le type a plusieurs groupes (Vélo 1, Vélo 2…).
function nomGroupe(g) {
  if (g.nom) return g.nom;
  const memeType = etat.groupes.filter((x) => x.type === g.type);
  return memeType.length > 1 ? `${libelleType(g.type)} ${memeType.indexOf(g) + 1}` : libelleType(g.type);
}

// Ordre mémorisé (réglage `carnet`) : éléments connus dans l'ordre enregistré, les autres ensuite.
function trier(liste, cleDe, ordre, secours) {
  const rang = new Map(ordre.map((c, i) => [String(c), i]));
  return [...liste].sort((a, b) => (rang.get(String(cleDe(a))) ?? Infinity) - (rang.get(String(cleDe(b))) ?? Infinity) || secours(a, b));
}
const groupesOrdonnes = () => trier(etat.groupes, (g) => g.id, reglages.carnet.groupes, (a, b) => a.id - b.id);

// Une activité relève d'un groupe : exclue si son départ ou son arrivée est dans une zone d'exclusion ;
// avec des zones d'inclusion, départ et arrivée doivent y être tous les deux (sans trace : écartée).
function releve(g, extremites) {
  const inclusions = g.zones.filter((z) => z.sens === 'inclusion').map((z) => z.anneau);
  const exclusions = g.zones.filter((z) => z.sens === 'exclusion').map((z) => z.anneau);
  if (!extremites) return !inclusions.length;
  const dans = (anneaux, p) => anneaux.some((anneau) => dansPolygone(p, anneau));
  if (extremites.some((p) => dans(exclusions, p))) return false;
  return !inclusions.length || extremites.every((p) => dans(inclusions, p));
}

// Chaque activité dans un seul groupe : le premier qui la retient, groupes à zones d'abord.
function affecter() {
  const ordre = groupesOrdonnes();
  const prioritaires = [...ordre.filter((g) => g.zones.length), ...ordre.filter((g) => !g.zones.length)];
  etat.groupeDe.clear();
  for (const a of etat.activites) {
    const groupe = prioritaires.find((g) => g.type === a.type && releve(g, etat.extremites.get(a.id)));
    if (groupe) etat.groupeDe.set(a.id, groupe.id);
  }
}

// --- Usage d'un composant : activités de son groupe, de la mise en place au retrait (ou à aujourd'hui) ----
function usage(c) {
  const fin = c.retrait ?? aujourdhui();
  const total = { nombre: 0, distance: 0, duree: 0, dureeTotale: 0, denivele: 0 };
  for (const a of etat.activites) {
    const date = a.debut.slice(0, 10);
    if (etat.groupeDe.get(a.id) !== c.groupe || date < c.pose || date > fin) continue;
    total.nombre += 1;
    total.distance += a.distance;
    total.duree += a.duree;
    total.dureeTotale += a.dureeTotale ?? a.duree;
    total.denivele += a.denivele;
  }
  let part = null, indicateur = null;
  if (c.indicateur === 'km') { part = total.distance / 1000 / c.seuil; indicateur = `${distance(total.distance)} sur ${nombre(c.seuil)} km`; }
  if (c.indicateur === 'heures_mouvement') { part = total.duree / 3600 / c.seuil; indicateur = `${duree(total.duree)} en mouvement sur ${nombre(c.seuil)} h`; }
  if (c.indicateur === 'heures_totales') { part = total.dureeTotale / 3600 / c.seuil; indicateur = `${duree(total.dureeTotale)} au total sur ${nombre(c.seuil)} h`; }
  if (c.indicateur === 'echeance') {
    part = jours(c.pose, fin) / Math.max(1, jours(c.pose, c.echeance));
    const reste = jours(fin, c.echeance);
    indicateur = `échéance le ${dateCourte(c.echeance)}, ${reste >= 0 ? `dans ${nombre(reste)} jours` : `dépassée de ${nombre(-reste)} jours`}`;
  }
  const detail = `${nombre(total.nombre)} activité${total.nombre > 1 ? 's' : ''}, ${distance(total.distance)}, `
    + `${duree(total.duree)} en mouvement, ${duree(total.dureeTotale)} au total, ${metres(total.denivele)} de dénivelé +`;
  return { part, indicateur, detail };
}

// --- Éléments d'interface ---------------------------------------------------------------------------
function poignee(libelle) {
  const bouton = el('span', { class: 'poignee-tri', role: 'img', 'aria-label': libelle, title: 'Glisser pour réordonner' });
  bouton.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${POIGNEE}"/></svg>`;
  return bouton;
}

// Molette : petit menu d'actions sous le bouton ; un appui ailleurs ou Échap le referme.
let menuOuvert = null;
function fermerMenu() { menuOuvert?.remove(); menuOuvert = null; }
document.addEventListener('pointerdown', (e) => { if (menuOuvert && !e.target.closest('.menu, .molette')) fermerMenu(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fermerMenu(); });

function molette(libelle, actions) {
  return el('button', { type: 'button', class: 'icone petite molette', title: libelle, 'aria-label': libelle, 'aria-haspopup': 'menu',
    onclick: (e) => {
      e.preventDefault();  // dans un <summary> : ne replie pas la section
      e.stopPropagation();
      const bouton = e.currentTarget;
      if (menuOuvert?.dataset.pour === libelle) { fermerMenu(); return; }
      fermerMenu();
      const r = bouton.getBoundingClientRect();
      menuOuvert = el('div', { class: 'menu actions', role: 'menu', 'data-pour': libelle,
        style: { position: 'fixed', top: `${r.bottom + 4}px`, right: `${Math.max(8, innerWidth - r.right)}px` } },
      actions.filter(Boolean).map(([texte, action, classe]) => el('button', { type: 'button', role: 'menuitem', class: classe ?? '',
        onclick: () => { fermerMenu(); action(); } }, texte)));
      document.body.append(menuOuvert);
    } }, picto('roue'));
}

const modifierCarnet = (changement) => modifier({ carnet: { ...reglages.carnet, ...changement } });

function ligneComposant(c, avecGroupe = false) {
  const u = usage(c);
  const pourcent = u.part === null ? null : Math.round(u.part * 100);
  const niveau = pourcent === null ? '' : pourcent > 100 ? 'depasse' : pourcent > 80 ? 'alerte' : 'ok';
  const groupe = etat.groupes.find((g) => g.id === c.groupe);
  return el('li', { class: `composant ${niveau}`, 'data-cle': c.id },
    el('div', { class: 'tete' },
      c.retrait ? null : poignee(`Déplacer ${c.nom}`),
      el('strong', {}, c.nom, avecGroupe && groupe ? el('small', {}, ` ${nomGroupe(groupe)}`) : null),
      el('span', { class: 'dates' }, c.retrait ? `du ${dateCourte(c.pose)} au ${dateCourte(c.retrait)}` : `depuis le ${dateCourte(c.pose)}`),
      pourcent === null ? null : el('span', { class: 'pourcent' }, `${nombre(pourcent)} %`),
      molette(`Actions sur ${c.nom}`, [
        ['Modifier', () => ouvrirFormulaire(c)],
        c.retrait ? null : ['Retirer', () => retirer(c)],
        ['Supprimer', () => supprimer(c), 'supprimer'],
      ])),
    pourcent === null ? null : el('div', { class: 'jauge' }, el('span', { style: { width: `${Math.min(100, pourcent)}%` } })),
    u.indicateur ? el('p', { class: 'indicateur' }, u.indicateur) : null,
    el('p', { class: 'detail' }, u.detail));
}

function resumeZones(g) {
  const n = { inclusion: 0, exclusion: 0 };
  for (const z of g.zones) n[z.sens]++;
  return [n.inclusion ? `${n.inclusion} zone${n.inclusion > 1 ? 's' : ''} d’inclusion` : null,
    n.exclusion ? `${n.exclusion} zone${n.exclusion > 1 ? 's' : ''} d’exclusion` : null].filter(Boolean).join(', ');
}

function rendre() {
  affecter();
  const couleurType = new Map(etat.types.map((t) => [t.type, etat.familles.find((f) => f.id === t.famille)?.couleur]));
  const enService = etat.composants.filter((c) => !c.retrait);
  const retires = etat.composants.filter((c) => c.retrait);
  const { composants: ordreComposants, replies } = reglages.carnet;
  const sections = el('div', { class: 'types-carnet' }, groupesOrdonnes().map((g) => {
    const composants = enService.filter((c) => c.groupe === g.id);
    const liste = el('ul', { class: 'composants' },
      trier(composants, (c) => c.id, ordreComposants, (a, b) => (a.pose < b.pose ? 1 : -1)).map((c) => ligneComposant(c)));
    rendreTriable(liste, 'li', '.poignee-tri', (ids) => {
      const autres = reglages.carnet.composants.filter((id) => !ids.includes(String(id)));
      modifierCarnet({ composants: [...ids.map(Number), ...autres] });
    });
    const zones = resumeZones(g);
    return el('section', { class: 'type-carnet', 'data-cle': g.id, style: { '--couleur': couleurType.get(g.type) ?? '#868e96' } },
      brancherDetails(el('details', { open: !replies.includes(g.id), ontoggle: (e) => {
        const ensemble = new Set(reglages.carnet.replies);
        if (e.target.open) ensemble.delete(g.id); else ensemble.add(g.id);
        modifierCarnet({ replies: [...ensemble] });
      } },
      el('summary', {}, poignee(`Déplacer ${nomGroupe(g)}`), el('h2', {}, nomGroupe(g)),
        el('small', {}, nombre(composants.length)),
        zones ? el('small', { class: 'zones' }, zones) : null,
        molette(`Réglages du groupe ${nomGroupe(g)}`, [
          ['Renommer', () => renommer(g)],
          ['Zones géographiques…', () => ouvrirZones(g)],
          ['Supprimer le groupe', () => supprimerGroupe(g), 'supprimer'],
        ])),
      composants.length ? liste : el('p', { class: 'aide' }, 'Aucun composant en service dans ce groupe.'))));
  }));
  rendreTriable(sections, 'section', 'summary > .poignee-tri', (ordre) => { modifierCarnet({ groupes: ordre.map(Number) }); rendre(); });
  $('c-contenu').replaceChildren(...[
    ...(etat.groupes.length ? [sections] : [el('p', { class: 'aide' }, 'Aucun composant : « Ajouter un composant ».')]),
    retires.length ? brancherDetails(el('details', { class: 'retires' }, el('summary', {}, `Composants retirés (${nombre(retires.length)})`),
      el('ul', { class: 'composants' }, retires.map((c) => ligneComposant(c, true))))) : null,
  ].filter(Boolean));
}

// --- Actions ---------------------------------------------------------------------------------------
async function enregistrer(promesse, cle = 'composants') {
  try {
    etat[cle] = await promesse;
    rendre();
    return true;
  } catch (erreur) {
    signaler(erreur.message, true);
    return false;
  }
}

function retirer(c) {
  const date = prompt(`Date de retrait de « ${c.nom} » (AAAA-MM-JJ)`, aujourdhui());
  if (date) enregistrer(envoyer('PUT', `/api/composants/${c.id}`, { ...c, retrait: date }));
}

function supprimer(c) {
  if (confirm(`Supprimer « ${c.nom} » du carnet ? (Retirer le garde dans les archives.)`)) {
    enregistrer(envoyer('DELETE', `/api/composants/${c.id}`));
  }
}

function renommer(g) {
  const nom = prompt(`Nom du groupe (vide : nom du type, ${libelleType(g.type)})`, g.nom ?? '');
  if (nom !== null) enregistrer(envoyer('PUT', `/api/groupes/${g.id}`, { nom: nom.trim() || null, zones: g.zones }), 'groupes');
}

function supprimerGroupe(g) {
  if (confirm(`Supprimer le groupe « ${nomGroupe(g)} » ?`)) enregistrer(envoyer('DELETE', `/api/groupes/${g.id}`), 'groupes');
}

function ouvrirZones(g) {
  const traces = etat.activites.filter((a) => a.type === g.type && etat.traces.has(a.id)).map((a) => etat.traces.get(a.id));
  editerZones($('d-zones'), { titre: `Zones de « ${nomGroupe(g)} »`, zones: g.zones, traces,
    auEnregistrement: (zones) => enregistrer(envoyer('PUT', `/api/groupes/${g.id}`, { nom: g.nom, zones }), 'groupes') });
}

function ouvrirFormulaire(c = null) {
  const dialogue = $('d-composant');
  $('titre-composant').textContent = c ? `Modifier « ${c.nom} »` : 'Ajouter un composant';
  const champSeuil = el('label', {}, el('span', {}, 'Seuil'), el('input', { name: 'seuil', type: 'number', min: 0.1, step: 'any',
    value: c?.seuil ?? '' }));
  const champEcheance = el('label', {}, el('span', {}, 'Échéance'), el('input', { name: 'echeance', type: 'date', value: c?.echeance ?? '' }));
  const ajuster = (indicateur) => {
    champSeuil.hidden = !indicateur || indicateur === 'echeance';
    champEcheance.hidden = indicateur !== 'echeance';
  };
  const formulaire = el('form', { class: 'formulaire', onsubmit: async (e) => {
    e.preventDefault();
    const f = e.target.elements;
    const indicateur = f.indicateur.value || null;
    let groupe = Number(f.groupe.value);
    if (f.groupe.value.startsWith('nouveau:')) {  // nouveau groupe du type choisi
      try {
        const reponse = await envoyer('POST', '/api/groupes', { type: f.groupe.value.slice('nouveau:'.length) });
        etat.groupes = reponse.groupes;
        groupe = reponse.id;
      } catch (erreur) {
        signaler(erreur.message, true);
        return;
      }
    }
    const donnees = { groupe, nom: f.nom.value, pose: f.pose.value, retrait: f.retrait.value || null, indicateur,
      seuil: indicateur && indicateur !== 'echeance' ? Number(f.seuil.value) : null,
      echeance: indicateur === 'echeance' ? f.echeance.value : null };
    const ok = await enregistrer(c ? envoyer('PUT', `/api/composants/${c.id}`, donnees) : envoyer('POST', '/api/composants', donnees));
    if (ok) dialogue.close();
  } },
  el('label', {}, el('span', {}, 'Groupe'), el('select', { name: 'groupe', required: true },
    etat.groupes.length ? el('optgroup', { label: 'Groupes du carnet' }, groupesOrdonnes().map((g) =>
      el('option', { value: g.id, selected: g.id === c?.groupe }, nomGroupe(g)))) : null,
    el('optgroup', { label: 'Nouveau groupe' }, etat.familles.flatMap((fam) => etat.types.filter((t) => t.famille === fam.id)
      .map((t) => el('option', { value: `nouveau:${t.type}` }, `${libelleType(t.type)} (nouveau)`)))))),
  el('label', {}, el('span', {}, 'Nom'), el('input', { name: 'nom', required: true, maxLength: 60, value: c?.nom ?? '',
    placeholder: 'chaîne, cassette, fartage…' })),
  el('label', {}, el('span', {}, 'Mise en place'), el('input', { name: 'pose', type: 'date', required: true, value: c?.pose ?? aujourdhui() })),
  el('label', {}, el('span', {}, 'Retrait (vide : en service)'), el('input', { name: 'retrait', type: 'date', value: c?.retrait ?? '' })),
  el('label', {}, el('span', {}, 'Indicateur d’usure'), el('select', { name: 'indicateur', onchange: (e) => ajuster(e.target.value) },
    Object.entries(INDICATEURS).map(([valeur, libelle]) => el('option', { value: valeur, selected: (c?.indicateur ?? '') === valeur }, libelle)))),
  champSeuil, champEcheance,
  el('button', { type: 'submit', class: 'bouton principal' }, 'Enregistrer'));
  ajuster(c?.indicateur ?? '');
  dialogue.querySelector('.contenu').replaceChildren(formulaire);
  dialogue.showModal();
}

// --- Démarrage ------------------------------------------------------------------------------------
async function demarrer() {
  const [composants, groupes, activites, { familles, types }, traces] = await Promise.all([
    lire('/api/composants'), lire('/api/groupes'), lire('/api/activites'), lire('/api/familles'),
    lire('/api/traces?niveau=0'), chargerReglages(signaler)]);
  enregistrerLibelles(types);
  Object.assign(etat, { composants, groupes, activites: activites.lignes.map(lireLigne), familles, types });
  for (const [id, polyligne] of Object.entries(traces)) {
    const morceaux = decoder(polyligne);
    etat.traces.set(Number(id), morceaux);
    etat.extremites.set(Number(id), [morceaux[0][0], morceaux.at(-1).at(-1)]);
  }
  $('c-ajouter').addEventListener('click', () => ouvrirFormulaire());
  for (const dialogue of [$('d-composant'), $('d-zones')]) {
    dialogue.addEventListener('click', (e) => {
      if (e.target === e.currentTarget || e.target.closest('[data-fermer]')) e.currentTarget.close();
    });
  }
  rendre();
}

activerOndulations();
activerBalayage();
demarrer().catch((erreur) => signaler(`Chargement impossible : ${erreur.message}`, true));

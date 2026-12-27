// Course de la heatmap : les traces qui passent près d'un point choisi (à `heatmap.course.rayon` mètres au plus, 15 par défaut :
// roue du bloc Passages) partent ensemble de ce point (serveur : /api/course, analyse/course.py ; chacune depuis son premier
// passage). Tout est effacé au départ (le cadrage ne change pas, la lecture attend Lancer), puis les traînées se superposent comme
// la heatmap. Lecture en temps réel × vitesse réglée (minutes de course par minute réelle), curseur, pauses comprises ou non (temps
// écoulé, ou temps en mouvement seul), Quitter (bouton ou Échap). Vitesse, pauses et rayon : réglages `heatmap.course`. Survol
// d'une tête (ordinateur) : date de son activité.
import { lire } from '../../noyau/api.js';
import { el } from '../../noyau/dom.js';
import { dateAbregee } from '../../noyau/format.js';
import { effacerMessage, signaler } from '../../noyau/message.js';
import { modifier, reglages } from '../../noyau/reglages.js';
import { dureeCourse, empaqueter, positionsA } from '../../donnees/passages.js';
import { bulleSurvol } from '../../rendu/bulles.js';
import { LecteurCourse } from '../../rendu/lecteur-course.js';

const TOLERANCE_MAX = 2000;  // m, comme le serveur (analyse/course.py)
const DATES_MAX = 8;         // info-bulle des têtes : au-delà, « et N autres »

let course = null;      // course en cours (une à la fois)
let recherche = false;  // /api/course en cours de lecture

export const enCours = () => course !== null || recherche;

// carte : CarteHeatmap ; position : LngLat du clic, calé par le serveur sur la trace la plus proche (tolérance du clic) ; idsVisibles : Set des activités qui passent les filtres ; rangDe : Map id → rang ;
// debutDe(id) : départ de l'activité (« AAAA-MM-JJTHH:MM:SS ») ; survol : vrai si l'appareil a un pointeur qui survole (pas
// d'info-bulle des têtes au doigt) ; basculer(oui) : la page masque (vrai) ou rétablit (faux) ses commandes (filtres, info-bulles).
export async function lancer(carte, position, { idsVisibles, rangDe, debutDe, survol, basculer }) {
  if (enCours()) return;
  recherche = true;
  const { rayon } = reglages.heatmap.course;
  signaler(`Recherche des traces qui passent à ${rayon} m de ce point…`);
  let portions;
  try {
    const tolerance = Math.min(TOLERANCE_MAX, Math.round(carte.toleranceClic(position.lat)));
    portions = await lire(`/api/course?lat=${position.lat}&lng=${position.lng}&tolerance=${tolerance}&rayon=${rayon}`);
  } finally {
    recherche = false;
  }
  const ids = Object.keys(portions).filter((id) => idsVisibles.has(Number(id)));
  if (!ids.length) {
    signaler(Object.keys(portions).length ? `Aucune des traces qui passent à ${rayon} m de ce point n’est visible avec ces filtres.`
      : 'Aucune trace près de ce point.');
    return;
  }
  effacerMessage();  // le lecteur montre les traces en course
  const traces = Object.fromEntries(ids.map((id) => [id, portions[id].polyligne]));
  const paquets = Object.fromEntries(['temps', 'mouvement'].map((cle) => [cle,
    empaqueter(traces, rangDe, (id) => portions[id][cle])]));
  course = { carte, paquets, t: 0, enLecture: false, horloge: 0, image: null, basculer, debutDe, survol, bulle: null,
    texteBulle: '' };
  course.lecteur = new LecteurCourse(carte.carte.getContainer(), reglages.heatmap.course, {
    basculer: basculerLecture, aller, vitesse: choisirVitesse, pauses: choisirPauses, quitter,
  });
  basculer(true);
  choisirPaquet();
  course.tetes = new Float32Array(3 * course.paquet.activites.length);  // une par activité empaquetée (pas par id reçu)
  addEventListener('keydown', surTouche);
  carte.carte.on('moveend', majBulle);  // geste fini : info-bulle de nouveau sous le pointeur resté immobile
  afficher();  // en attente de Lancer, sans toucher au cadrage
}

// Survol pendant la course : pointeur déplacé, sorti de la carte ou geste commencé (la carte les retient : rendu/heatmap.js).
export function survolerCourse() {
  if (course) majBulle();
}

// Info-bulle des têtes sous le pointeur : dates de leurs activités (une par jour, dans l'ordre), suivie à chaque image ; cachée
// pendant un geste.
function majBulle() {
  const { carte, paquet, debutDe, survol } = course;
  const sous = survol && carte.tetesSousPointeur();
  if (!sous) {
    course.bulle?.remove();
    return;
  }
  const dates = [...new Set(sous.indices.map((a) => debutDe(paquet.activites[a].id)).sort().map(dateAbregee))];
  const lignes = dates.length > DATES_MAX ? [...dates.slice(0, DATES_MAX - 1), `et ${dates.length - DATES_MAX + 1} autres`] : dates;
  course.bulle ??= bulleSurvol('tetes');
  if (lignes.join() !== course.texteBulle) {
    course.texteBulle = lignes.join();
    course.bulle.setDOMContent(el('div', {}, lignes.map((ligne) => el('div', {}, ligne))));
  }
  course.bulle.setLngLat(sous.position);
  if (!course.bulle.isOpen()) course.bulle.addTo(carte.carte);
}

// Paquet selon le réglage Pauses (temps écoulé ou en mouvement) ; l'instant reste dans la nouvelle durée.
function choisirPaquet() {
  course.paquet = course.paquets[reglages.heatmap.course.pauses ? 'temps' : 'mouvement'];
  course.duree = dureeCourse(course.paquet);
  course.t = Math.min(course.t, course.duree);
  course.carte.definirCourse(course.paquet);
}

function afficher() {
  const { carte, paquet, t, tetes } = course;
  const arrivees = positionsA(paquet, t, tetes);
  carte.definirInstant(t);
  carte.definirTetes(tetes);
  course.lecteur.afficher({ t, duree: course.duree, enCourse: paquet.activites.length - arrivees, arrivees, enLecture: course.enLecture });
  majBulle();
}

// Une image : la course avance du temps réel écoulé × vitesse, jusqu'à l'arrivée de la dernière trace.
function avancer(maintenant) {
  course.image = null;
  if (!course.enLecture) return;
  course.t = Math.min(course.duree, course.t + ((maintenant - course.horloge) / 1000) * reglages.heatmap.course.vitesse);
  course.horloge = maintenant;
  if (course.t >= course.duree) course.enLecture = false;
  else course.image = requestAnimationFrame(avancer);
  afficher();
}

function basculerLecture() {
  if (course.t >= course.duree) course.t = 0;
  course.enLecture = !course.enLecture;
  cancelAnimationFrame(course.image);
  course.image = null;
  if (course.enLecture) {
    course.horloge = performance.now();
    course.image = requestAnimationFrame(avancer);
  }
  afficher();
}

function aller(t) {
  course.t = t;
  course.horloge = performance.now();
  afficher();
}

const enregistrer = (changement) => modifier({ heatmap: { ...reglages.heatmap, course: { ...reglages.heatmap.course, ...changement } } });

function choisirVitesse(vitesse) {
  course.horloge = performance.now();
  enregistrer({ vitesse });
}

function choisirPauses(pauses) {
  enregistrer({ pauses });
  choisirPaquet();
  afficher();
}

function surTouche(e) {
  if (e.key === 'Escape') quitter();
}

// Retour à la heatmap : la course est oubliée, la vue reste.
function quitter() {
  if (!course) return;
  cancelAnimationFrame(course.image);
  removeEventListener('keydown', surTouche);
  course.lecteur.retirer();
  course.bulle?.remove();
  const { carte, basculer } = course;
  carte.carte.off('moveend', majBulle);
  course = null;
  carte.definirTetes(null);
  carte.definirCourse(null);
  carte.definirInstant(null);
  basculer(false);
}

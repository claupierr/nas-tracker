// Lecteur de la course (heatmap) : barre en bas de la carte, comme un lecteur vidéo. Lancer, pause ou recommencer ; curseur du
// temps de course ; temps écoulé et durée ; traces en course et arrivées ; vitesse ; pauses comprises ; Quitter. DOM seul : la
// page fait avancer la course et l'affiche (`afficher`), les commandes lui sont transmises par rappels.
import { el } from '../noyau/dom.js';
import { duree as formatDuree } from '../noyau/format.js';
import { picto } from '../noyau/pictos.js';
import { VITESSES_COURSE } from '../donnees/passages.js';

const libelleVitesse = (minutes) => `1 min = ${minutes < 60 ? `${minutes} min` : `${minutes / 60} h`}`;
const TITRES = { lecture: 'Lancer', pause: 'Pause', retablir: 'Recommencer' };

export class LecteurCourse {
  // conteneur : celui de la carte ; reglage : { vitesse, pauses } au départ ;
  // rappels : { basculer(), aller(t), vitesse(minutes), pauses(oui), quitter() }.
  constructor(conteneur, { vitesse, pauses }, rappels) {
    this.etat = null;
    this.bouton = el('button', { type: 'button', class: 'icone', onclick: rappels.basculer });
    this.curseur = el('input', { type: 'range', min: 0, max: 1, step: 'any', value: 0, 'aria-label': 'Temps de course',
      oninput: (e) => rappels.aller(Number(e.target.value)) });
    this.temps = el('span', { class: 'temps' });
    this.compte = el('span', { class: 'compte' });
    const menu = el('select', { 'aria-label': 'Vitesse', title: 'Vitesse : temps de course par minute réelle',
      onchange: (e) => rappels.vitesse(Number(e.target.value)) },
    VITESSES_COURSE.map((v) => el('option', { value: v, selected: v === vitesse }, libelleVitesse(v))));
    const casePauses = el('label', { class: 'pauses', title: 'Décoché : chaque trace ne court que pendant ses temps en mouvement '
      + '(arrêts retirés, course équitable)' },
    el('input', { type: 'checkbox', checked: pauses, onchange: (e) => rappels.pauses(e.target.checked) }), 'Pauses comprises');
    const quitter = el('button', { type: 'button', class: 'icone', title: 'Quitter la course (Échap)', 'aria-label': 'Quitter la course',
      onclick: rappels.quitter }, picto('fermer'));
    this.element = el('div', { class: 'bloc-carte lecteur-course' },
      this.bouton, this.curseur, this.temps, quitter, el('div', { class: 'options' }, this.compte, menu, casePauses));
    conteneur.append(this.element);
  }

  // t, duree : secondes de course ; enCourse, arrivees : nombres de traces ; enLecture : la course avance.
  afficher({ t, duree, enCourse, arrivees, enLecture }) {
    const etat = enLecture ? 'pause' : t >= duree ? 'retablir' : 'lecture';
    if (etat !== this.etat) {
      this.etat = etat;
      this.bouton.replaceChildren(picto(etat));
      this.bouton.dataset.etat = etat;
      this.bouton.title = TITRES[etat];
      this.bouton.setAttribute('aria-label', TITRES[etat]);
    }
    this.curseur.max = duree;
    this.curseur.value = t;
    this.temps.textContent = `${formatDuree(t)} / ${formatDuree(duree)}`;
    this.compte.textContent = `${enCourse} en course · ${arrivees} arrivée${arrivees > 1 ? 's' : ''}`;
  }

  retirer() {
    this.element.remove();
  }
}

// Page d'une activité : profil (abscisse temps ou distance, indicateurs tracés), zoom synchronisé, vue entière.
import { cadrerSur } from './carte.js';
import { $, el } from '../../noyau/dom.js';
import { horloge, modifierPage, page, reglagesPage } from './etat.js';
import { distance } from '../../noyau/format.js';
import { afficherKpi, bulleProfil, montrerCurseur, survoler } from './indicateurs.js';
import { picto } from '../../noyau/pictos.js';
import { Profil } from '../../rendu/profil.js';

// --- Profil ---------------------------------------------------------------------------------------
function abscissesMonotones(serie) {
  let precedent = 0;
  return serie.map((v) => (precedent = Math.max(precedent, v ?? precedent)));
}

function afficherProfil() {
  const r = reglagesPage();
  const abscisse = r.abscisse === 'distance' && page.abscisses.distance ? 'distance' : 'temps';
  const courbes = Object.keys(page.valeurs).filter((k) => r.variables.includes(k)).map((k) => ({
    valeurs: page.traces[k], couleur: page.defs[k].couleur, aplat: page.defs[k].aplat, inverse: page.defs[k].inverse }));
  const formatX = abscisse === 'distance' ? (v) => distance(v) : horloge;
  page.profil.definir(page.abscisses[abscisse], courbes, formatX);
  afficherCommandes(abscisse);
}

function afficherCommandes(abscisse) {
  const r = reglagesPage();
  const basculer = (cle) => {
    const variables = r.variables.includes(cle) ? r.variables.filter((v) => v !== cle) : [...r.variables, cle];
    modifierPage({ variables });
    afficherProfil();
  };
  // indicateurs du profil : un picto par indicateur, dans la couleur de sa courbe
  $('a-commandes').replaceChildren(el('div', { class: 'pictos-indicateurs', role: 'group', 'aria-label': 'Courbes du profil' },
    Object.keys(page.valeurs).map((cle) => el('button', {
      type: 'button', class: 'picto-indicateur', 'aria-pressed': String(r.variables.includes(cle)), title: page.defs[cle].libelle,
      'aria-label': page.defs[cle].libelle, style: { '--couleur': page.defs[cle].couleur }, onclick: () => basculer(cle) },
    picto(cle)))));
  // abscisse : temps ou distance
  const choixAbscisse = $('a-abscisse');
  choixAbscisse.hidden = !page.abscisses.distance;
  choixAbscisse.replaceChildren(...[['temps', 'Temps'], ['distance', 'Distance']].map(([valeur, libelle]) =>
    el('label', { title: `Abscisse : ${libelle.toLocaleLowerCase('fr')}` },
      el('input', { type: 'radio', name: 'abscisse', checked: abscisse === valeur, 'aria-label': libelle,
        onchange: () => { modifierPage({ abscisse: valeur }); afficherProfil(); } }), el('span', {}, picto(valeur)))));
}

// Sync (zoom synchronisé) : bouton de l'en-tête.
export function installerOutils() {
  const sync = $('a-sync');
  sync.prepend(picto('sync'));
  sync.hidden = !page.carte;
  const montrer = () => sync.setAttribute('aria-pressed', String(reglagesPage().synchro));
  montrer();
  sync.addEventListener('click', () => { modifierPage({ synchro: !reglagesPage().synchro }); montrer(); });
}

export function vueEntiere() {
  page.portion = null;
  page.profil?.complet();
  if (page.carte) {
    const e = page.activite.emprise;
    page.cadrageProgramme = true;
    page.carte.fitBounds([[e[0], e[1]], [e[2], e[3]]], { padding: 40, duration: 400 });
  }
  afficherKpi();
}

export function construireProfil() {
  const s = page.activite.series;
  page.abscisses.temps = s.temps;
  if (s.distance) page.abscisses.distance = abscissesMonotones(s.distance);
  const bulle = $('a-bulle');
  let synchroEnAttente = null;
  page.profil = new Profil($('a-profil'), {
    auCurseur: (i, x) => survoler(i, 'profil', x),
    auDomaine: ([a, b]) => {
      page.portion = [a, b];
      afficherKpi();
      bulle.hidden = true;
      if (!page.carte || !reglagesPage().synchro) return;
      cancelAnimationFrame(synchroEnAttente);
      synchroEnAttente = requestAnimationFrame(() => cadrerSur(a, b));
    },
    // Clic à la souris : rien de plus que le survol ; appui au doigt : info-bulle et curseur.
    auClic: (i, x, typePointeur) => {
      if (typePointeur === 'mouse') return;
      montrerCurseur(i);
      bulleProfil(i, x);
    },
  });
  afficherProfil();
}

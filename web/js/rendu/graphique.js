// Graphiques du tableau de bord : zone de gestes et info-bulle.
//
// La zone est un élément qui ne change jamais : le dessin SVG qu'elle contient est remplacé à chaque image d'un
// geste, mais c'est elle qui reçoit les doigts (le SVG et ses enfants ne captent aucun événement). Un geste
// tactile reste en effet adressé à l'élément touché au départ : s'il était retiré de la page en cours de route,
// les événements ne remonteraient plus (pincement perdu, zoom de la page à la place, appui sans info-bulle).
//   - un doigt ou la souris : glisser (vue décalée) ; appui bref : info-bulle ;
//   - deux doigts (événements tactiles, comme celsius) ou molette : zoom autour du pivot ;
//   - souris : info-bulle au survol.
import { el } from '../noyau/dom.js';

const SEUIL_GLISSE = 4;    // px avant qu'un appui devienne un glissement
const SEUIL_APPUI = 10;    // px au-delà desquels ce n'est plus un appui bref

// --- Info-bulle commune, au style des info-bulles de survol du site (carte, profil) ---------------------
// Souris : au survol, elle suit le pointeur. Doigt : un appui l'affiche, elle reste jusqu'à un appui ailleurs
// (ou un défilement de la page).
const infobulle = el('div', { class: 'infobulle-graphique', role: 'status', hidden: true });
document.body.append(infobulle);
let fermerEpinglee = null;

export function montrerInfobulle(titre, lignes, e) {
  infobulle.replaceChildren(el('p', { class: 'titre' }, titre), el('dl', { class: 'valeurs' }, lignes.map(([couleur, nom, valeur]) =>
    el('div', { style: { '--couleur': couleur } }, el('dt', {}, nom), el('dd', {}, valeur)))));
  infobulle.hidden = false;
  const marge = 14, l = infobulle.offsetWidth, h = infobulle.offsetHeight;
  infobulle.style.left = `${e.clientX + marge + l > innerWidth ? e.clientX - marge - l : e.clientX + marge}px`;
  infobulle.style.top = `${Math.max(8, Math.min(e.clientY - h / 2, innerHeight - h - 8))}px`;
}

export const cacherInfobulle = () => { infobulle.hidden = true; };
export const fermerInfobulle = () => { fermerEpinglee?.(); fermerEpinglee = null; };
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.zone-graphique')) fermerInfobulle(); });
addEventListener('scroll', fermerInfobulle, { passive: true });

// --- Zone de gestes ---------------------------------------------------------------------------------------
// options : titre (aide au survol) ;
//   geometrie() → { gauche, largeur } : marge gauche et largeur du dessin, en unités du viewBox ;
//   vue() → [debut, etendue] : fenêtre affichée (unités libres : ms, jours…) ;
//   regler(debut, etendue) : applique une nouvelle fenêtre (bornée par l'appelant) ;
//   redessiner() : redessine d'après la fenêtre courante (au plus une fois par image) ;
//   memoriser() : fin d'un geste (enregistrement des réglages).
// afficher(racine, survol) : remplace le dessin ; survol = { n, xDe, montrer(k, e), cacher() } ou null.
export function zoneGraphique({ titre, geometrie, vue, regler, redessiner, memoriser }) {
  const zone = el('div', { class: 'zone-graphique', title: titre });
  let courant = null;   // { racine, n, xDe, montrer, cacher } du dessin affiché

  const fraction = (clientX) => {
    const { gauche, largeur } = geometrie();
    const r = zone.getBoundingClientRect();
    return Math.min(1, Math.max(0, ((clientX - r.left) / r.width * largeur - gauche) / (largeur - gauche)));
  };
  const largeurUtile = () => {
    const { gauche, largeur } = geometrie();
    return zone.clientWidth * ((largeur - gauche) / largeur);
  };
  // colonne (ou jour) la plus proche du pointeur ; null dans la marge des graduations
  const versIndice = (e) => {
    if (!courant) return null;
    const { gauche, largeur } = geometrie();
    const r = courant.racine.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * largeur;
    let meilleur = 0;
    for (let k = 1; k < courant.n; k++) if (Math.abs(courant.xDe(k) - x) < Math.abs(courant.xDe(meilleur) - x)) meilleur = k;
    return x < gauche - 10 ? null : meilleur;
  };

  let image = null;
  const planifier = () => { if (!image) image = requestAnimationFrame(() => { image = null; redessiner(); }); };
  // étendue `nouvelle` autour d'un point fixe (fraction de la largeur) de la fenêtre `depart`
  const zoomer = ([debut, etendue], nouvelle, f) => {
    const pivot = debut + f * etendue;
    regler(pivot - f * nouvelle, nouvelle);
    planifier();
  };

  let finMolette = null;
  zone.addEventListener('wheel', (e) => {
    e.preventDefault();
    fermerInfobulle();
    zoomer(vue(), vue()[1] * 1.0015 ** e.deltaY, fraction(e.clientX));
    clearTimeout(finMolette);
    finMolette = setTimeout(memoriser, 400);
  }, { passive: false });

  // Un doigt ou la souris. La capture du pointeur ne commence qu'avec un vrai glissement : un appui bref reste un
  // appui (info-bulle).
  const pointeurs = new Map();
  let geste = null, appui = null, pince = null;
  zone.addEventListener('pointerdown', (e) => {
    if (pince || (e.pointerType === 'mouse' && e.button !== 0)) return;
    pointeurs.set(e.pointerId, e.clientX);
    if (pointeurs.size === 1) {
      geste = { vue: vue(), x0: e.clientX, glisse: false };
      appui = e.pointerType === 'mouse' ? null : [e.clientX, e.clientY];
    } else {   // deuxième doigt : le pincement prend le relais
      geste = null;
      appui = null;
    }
  });
  zone.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' && !pointeurs.size) {   // survol à la souris
      const k = versIndice(e);
      if (k === null) courant?.cacher(); else courant?.montrer(k, e);
      return;
    }
    if (!geste || pince || !pointeurs.has(e.pointerId)) return;
    const dx = e.clientX - geste.x0;
    if (!geste.glisse) {
      if (Math.abs(dx) < SEUIL_GLISSE) return;
      geste.glisse = true;
      appui = null;
      fermerInfobulle();
      zone.setPointerCapture(e.pointerId);
      zone.classList.add('glisse');
    }
    // vers la droite, on remonte la fenêtre
    regler(geste.vue[0] - (dx / largeurUtile()) * geste.vue[1], geste.vue[1]);
    planifier();
  });
  zone.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') courant?.cacher(); });
  const finir = (e) => {
    if (!pointeurs.delete(e.pointerId)) return;
    zone.classList.remove('glisse');
    if (e.type === 'pointerup' && appui && Math.hypot(e.clientX - appui[0], e.clientY - appui[1]) <= SEUIL_APPUI) {
      const k = versIndice(e);   // appui bref : info-bulle, épinglée jusqu'à un appui ailleurs
      fermerInfobulle();
      if (k !== null && courant) { courant.montrer(k, e); fermerEpinglee = courant.cacher; }
    }
    appui = null;
    if (!pointeurs.size) {
      const avaitGlisse = geste?.glisse;
      geste = null;
      if (avaitGlisse) memoriser();
    }
  };
  zone.addEventListener('pointerup', finir);
  zone.addEventListener('pointercancel', finir);

  // Deux doigts : pincement.
  const ecart = (t) => Math.max(Math.abs(t[0].clientX - t[1].clientX), 10);
  const milieu = (t) => (t[0].clientX + t[1].clientX) / 2;
  zone.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 2) return;
    geste = null;
    appui = null;
    zone.classList.remove('glisse');
    fermerInfobulle();
    pince = { vue: vue(), ecart: ecart(e.touches), centre: fraction(milieu(e.touches)) };
  }, { passive: true });
  zone.addEventListener('touchmove', (e) => {
    if (!pince || e.touches.length !== 2) return;
    if (e.cancelable) e.preventDefault();
    zoomer(pince.vue, pince.vue[1] * pince.ecart / ecart(e.touches), pince.centre);
  }, { passive: false });
  const finPince = (e) => {
    if (!pince || e.touches.length >= 2) return;
    pince = null;
    memoriser();
  };
  zone.addEventListener('touchend', finPince);
  zone.addEventListener('touchcancel', finPince);
  zone.addEventListener('gesturestart', (e) => e.preventDefault());   // Safari : pas de zoom de la page

  return {
    zone,
    afficher(racine, survol) {
      courant = survol ? { racine, ...survol } : null;
      zone.replaceChildren(racine);
    },
  };
}

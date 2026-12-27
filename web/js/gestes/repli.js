// Repli générique : un seul mouvement pour tout ce qui se replie dans l'application (cartes du tableau de bord,
// table de Traces, profil d'une activité, groupes du carnet, bloc Filtres et ses listes de types). La hauteur de
// l'élément passe de sa valeur actuelle à la nouvelle en 250 ms (courbe standard) ; le contenu reste visible et
// rogné pendant tout le mouvement, puis l'état final est appliqué. Le chevron suit `data-repli` (« ferme » ou
// « ouvert »), posé dès le début du mouvement. Sans animation si le système demande de réduire les mouvements.
import { mouvementReduit } from '../noyau/dom.js';

const DUREE_MS = 250;
const COURBE = 'cubic-bezier(0.2, 0, 0, 1)';   // même courbe que --standard (app.css)
const enCours = new WeakMap();                   // élément → { mouvement, debordement } du mouvement en cours

export const marquerRepli = (element, replie) => { element.dataset.repli = replie ? 'ferme' : 'ouvert'; };

// Replie (`replie` vrai) ou déplie `element`.
//   appliquer(replie) : pose l'état final dans le DOM, sans effet de bord (classes, attributs, hauteur) ;
//   apres(replie)     : (facultatif) enregistrement de l'état, une fois le mouvement terminé ;
//   hauteurReplie()   : (facultatif) hauteur de l'élément replié, quand on la connaît sans l'appliquer (sinon mesurée
//                       en appliquant l'état replié puis en le retirant aussitôt).
export function animerRepli(element, replie, { appliquer, apres, hauteurReplie }) {
  const avant = element.getBoundingClientRect().height;   // hauteur actuelle, même en plein mouvement
  const precedent = enCours.get(element);
  if (precedent) {   // repli inversé en plein mouvement : on repart de la hauteur actuelle
    precedent.mouvement.cancel();
    element.style.overflow = precedent.debordement;
    enCours.delete(element);
  }
  marquerRepli(element, replie);
  const terminer = () => { appliquer(replie); apres?.(replie); };
  if (mouvementReduit.matches || !element.animate) { terminer(); return; }
  let cible;
  if (replie) {
    if (hauteurReplie) cible = hauteurReplie();
    else { appliquer(true); cible = element.getBoundingClientRect().height; appliquer(false); }
  } else {
    appliquer(false);
    cible = element.getBoundingClientRect().height;
  }
  if (Math.abs(avant - cible) < 1) { terminer(); return; }
  const debordement = element.style.overflow;
  element.style.overflow = 'hidden';
  const mouvement = element.animate([{ height: `${avant}px` }, { height: `${cible}px` }], { duration: DUREE_MS, easing: COURBE });
  enCours.set(element, { mouvement, debordement });
  mouvement.addEventListener('finish', () => {
    if (enCours.get(element)?.mouvement !== mouvement) return;
    element.style.overflow = debordement;
    enCours.delete(element);
    if (replie) appliquer(true);
    apres?.(replie);
  });
}

// <details> animé : un clic sur le <summary> (hors boutons et poignées) replie ou déplie. L'enregistrement reste
// celui de l'événement « toggle » de l'appelant. Renvoie le <details>.
export function brancherDetails(details, exclus = 'button, a, input, label, select, .poignee-tri, .molette') {
  const resume = details.querySelector(':scope > summary');
  marquerRepli(details, !details.open);
  resume.addEventListener('click', (e) => {
    if (e.target.closest(exclus)) return;
    e.preventDefault();
    animerRepli(details, details.open, {
      appliquer: (replie) => { details.open = !replie; },
      hauteurReplie: () => resume.getBoundingClientRect().height,
    });
  });
  return details;
}

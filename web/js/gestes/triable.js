// Réordonnancement par glisser-déposer (souris et doigt) des enfants d'une liste, saisis par leur poignée.
// Chaque élément porte data-cle ; auOrdre reçoit les clés dans le nouvel ordre. L'élément saisi est soulevé
// (classe `deplace`) ; à chaque changement de place, les éléments déplacés glissent de leur ancienne position
// à la nouvelle (technique FLIP), sauf si le système demande de réduire les animations.
import { mouvementReduit } from '../noyau/dom.js';

export function rendreTriable(liste, selecteurElement, selecteurPoignee, auOrdre) {
  // une poignée placée dans un <summary> ne doit pas replier la section
  liste.addEventListener('click', (e) => { if (e.target.closest(selecteurPoignee)) e.preventDefault(); });
  liste.addEventListener('pointerdown', (depart) => {
    const poignee = depart.target.closest(selecteurPoignee);
    const element = poignee?.closest(selecteurElement);
    if (!element || element.parentElement !== liste || depart.button !== 0) return;
    depart.preventDefault();
    element.classList.add('deplace');
    const ordreInitial = [...liste.children].map((e) => e.dataset.cle).join();
    // écoute sur le document : déplacer l'élément dans la page ferait perdre une capture du pointeur
    const bouger = (e) => {
      if (e.pointerId !== depart.pointerId) return;
      e.preventDefault();
      const sous = document.elementFromPoint(e.clientX, e.clientY)?.closest(selecteurElement);
      if (!sous || sous === element || sous.parentElement !== liste) return;
      const r = sous.getBoundingClientRect();
      const avant = e.clientY < r.top + r.height / 2 ? sous : sous.nextSibling;
      if (avant === element || avant === element.nextSibling) return;
      const elements = [...liste.children];
      const positions = new Map(elements.map((x) => [x, x.getBoundingClientRect().top]));
      liste.insertBefore(element, avant);
      if (mouvementReduit.matches) return;
      for (const x of elements) {
        const ecart = positions.get(x) - x.getBoundingClientRect().top;
        if (ecart) x.animate([{ translate: `0 ${ecart}px` }, { translate: '0 0' }], { duration: 220, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
      }
    };
    const finir = (e) => {
      if (e.pointerId !== depart.pointerId) return;
      document.removeEventListener('pointermove', bouger);
      document.removeEventListener('pointerup', finir);
      document.removeEventListener('pointercancel', finir);
      element.classList.remove('deplace');
      const ordre = [...liste.children].filter((x) => x.matches(selecteurElement)).map((x) => x.dataset.cle);
      if (ordre.join() !== ordreInitial) auOrdre(ordre);
    };
    document.addEventListener('pointermove', bouger, { passive: false });
    document.addEventListener('pointerup', finir);
    document.addEventListener('pointercancel', finir);
  });
}

// Poignée qui règle la hauteur d'un panneau ancré en bas de l'écran (table de Traces, profil d'une activité),
// en fraction de la hauteur de la fenêtre : glisser (pointeur capturé ; un panneau replié repart de 10 %) ou
// flèches haut et bas du clavier (pas de 5 %).
import { marquerRepli } from './repli.js';

// options : maximum (fraction), replie() → bool, classeRepli, hauteurClavier() → fraction de départ au
// clavier, enregistrer(fraction) en fin de geste.
export function brancherPoignee(poignee, zone, { maximum, replie, classeRepli, hauteurClavier, enregistrer }) {
  const borner = (fraction) => Math.min(maximum, Math.max(0.1, fraction));
  poignee.addEventListener('pointerdown', (depart) => {
    if (depart.button !== 0) return;
    depart.preventDefault();
    poignee.setPointerCapture(depart.pointerId);
    const hauteurInitiale = replie() ? 0.1 * innerHeight : zone.offsetHeight;
    zone.classList.remove(classeRepli);
    marquerRepli(zone, false);
    const bouger = (e) => {
      zone.style.height = `${borner((hauteurInitiale + depart.clientY - e.clientY) / innerHeight) * innerHeight}px`;
    };
    const finir = () => {
      poignee.removeEventListener('pointermove', bouger);
      enregistrer(borner(zone.offsetHeight / innerHeight));
    };
    poignee.addEventListener('pointermove', bouger);
    poignee.addEventListener('pointerup', finir, { once: true });
    poignee.addEventListener('pointercancel', finir, { once: true });
  });
  poignee.addEventListener('keydown', (e) => {
    const pas = { ArrowUp: 0.05, ArrowDown: -0.05 }[e.key];
    if (!pas) return;
    e.preventDefault();
    enregistrer(borner(hauteurClavier() + pas));
  });
}

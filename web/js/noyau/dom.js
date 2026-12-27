export const $ = (id) => document.getElementById(id);

// Construction d'éléments : el('button', { class: 'x', onclick: f }, 'texte', enfant…).
export function el(balise, proprietes = {}, ...enfants) {
  const element = document.createElement(balise);
  for (const [cle, valeur] of Object.entries(proprietes)) {
    if (valeur === undefined || valeur === null || valeur === false) continue;
    if (cle.startsWith('on')) element.addEventListener(cle.slice(2), valeur);
    else if (cle === 'class') element.className = valeur;
    else if (cle === 'style') for (const [propriete, v] of Object.entries(valeur)) element.style.setProperty(propriete, v);
    else if (cle in element) element[cle] = valeur;
    else element.setAttribute(cle, valeur === true ? '' : valeur);
  }
  element.append(...enfants.flat().filter((e) => e !== null && e !== undefined && e !== false));
  return element;
}

// Hauteur réellement visible de la fenêtre (barres du navigateur déduites, y compris sur les navigateurs de
// téléphone où 100dvh peut déborder), publiée dans --hauteur-utile pour les pages tenant sur un seul écran.
// innerHeight ne bouge pas à l'ouverture du clavier virtuel : la page ne saute pas pendant une saisie.
export function suivreHauteurUtile() {
  const publier = () => document.documentElement.style.setProperty('--hauteur-utile', `${innerHeight}px`);
  publier();
  addEventListener('resize', publier);
  addEventListener('orientationchange', () => setTimeout(publier, 300));
}

// Effet ripple (Material) : au toucher ou au clic d'un élément interactif, un cercle s'étend depuis le point
// d'appui puis s'efface au relâchement. Un seul écouteur pour toute la page ; rien si l'animation est réduite.
const ONDULABLES = '.bouton, .icone, .segments label, .pastilles label, .onglets button, .onglets-page a, .boutons-fonds button, '
  + '.puce-variable, .menu button, .legende.annees button, .titre-table, .type';
// Requêtes média partagées : mouvement réduit (système), téléphone (même seuil que la feuille de style).
export const mouvementReduit = matchMedia('(prefers-reduced-motion: reduce)');
export const telephoneEtroit = matchMedia('(max-width: 760px)');

export function activerOndulations() {
  document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || mouvementReduit.matches) return;
    const cible = e.target.closest(ONDULABLES);
    if (!cible || cible.matches(':disabled')) return;
    const r = cible.getBoundingClientRect(), taille = 2 * Math.hypot(r.width, r.height);
    const onde = document.createElement('i');
    onde.className = 'ondulation';
    onde.setAttribute('aria-hidden', 'true');
    Object.assign(onde.style, { width: `${taille}px`, height: `${taille}px`,
      left: `${e.clientX - r.left - taille / 2}px`, top: `${e.clientY - r.top - taille / 2}px` });
    cible.append(onde);
    const effacer = () => {
      removeEventListener('pointerup', effacer);
      removeEventListener('pointercancel', effacer);
      onde.classList.add('fin');
      setTimeout(() => onde.remove(), 300);
    };
    addEventListener('pointerup', effacer);
    addEventListener('pointercancel', effacer);
  }, { capture: true, passive: true });
}

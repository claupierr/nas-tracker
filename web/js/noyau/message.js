// Message passager en bas de l'écran, au premier plan (aussi par-dessus une fenêtre ouverte).
let minuterie = null;

export function signaler(texte, erreur = false) {
  const boite = document.getElementById('message');
  boite.textContent = texte;
  boite.classList.toggle('erreur', erreur);
  if (boite.matches(':popover-open')) boite.hidePopover();
  boite.showPopover();
  clearTimeout(minuterie);
  minuterie = setTimeout(() => boite.hidePopover(), erreur ? 9000 : 5000);
}

// Retire le message affiché (devenu inutile : la page montre déjà la suite).
export function effacerMessage() {
  clearTimeout(minuterie);
  const boite = document.getElementById('message');
  if (boite.matches(':popover-open')) boite.hidePopover();
}

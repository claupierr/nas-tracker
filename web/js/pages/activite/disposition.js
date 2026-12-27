// Page d'une activité : disposition (panneau de gauche et profil rabattables, profil redimensionnable,
// téléphone en un seul écran et volet Stats).
import { $ } from '../../noyau/dom.js';
import { modifierPage, page, paysageTel, reglagesPage, telephone } from './etat.js';
import { brancherPoignee } from '../../gestes/poignee.js';
import { animerRepli, marquerRepli } from '../../gestes/repli.js';

// --- Panneau de gauche et profil : rabattables (et profil redimensionnable) ------------------------
export function disposer() {
  const r = reglagesPage();
  $('a-fiche').classList.toggle('panneau-replie', r.panneau_replie);
  const poignee = $('a-panneau');
  poignee.setAttribute('aria-expanded', String(!r.panneau_replie));
  poignee.setAttribute('aria-label', r.panneau_replie ? 'Déplier les statistiques' : 'Replier les statistiques');
  poignee.firstElementChild.textContent = r.panneau_replie ? '›' : '‹';
  appliquerProfil(r.profil_replie);
}

// État final du profil (DOM seulement) ; le repli lui-même est animé par repli.js.
function appliquerProfil(replie) {
  const r = reglagesPage();
  const libre = !paysageTel.matches;  // profil rabattable et redimensionnable (téléphone en portrait et plein écran compris)
  const zone = $('a-zone-profil');
  const ferme = replie && libre;
  zone.classList.toggle('replie', ferme);
  zone.style.height = ferme || !libre ? '' : `${Math.round(r.profil_hauteur * 1000) / 10}dvh`;
  // le volet Stats du téléphone recouvre au moins la place du profil
  $('a-analyse').style.setProperty('--h-profil', zone.style.height || '42%');
  $('a-replier-profil').setAttribute('aria-expanded', String(!ferme));
  marquerRepli(zone, ferme);
}

// Téléphone : volet Stats dans la zone d'analyse (il glisse à la place du profil), Sync et Rétablir dans
// l'en-tête de l'activité, abscisse dans la barre du profil. Ailleurs : statistiques dans le panneau de
// gauche, outils dans l'en-tête de la page.
function placerElements() {
  const details = $('a-details');
  if (telephone.matches) {
    $('a-analyse').append(details);
    $('a-commandes').after($('a-abscisse'));
    $('a-stats').before($('a-sync'));
  } else {
    $('a-fiche').insertBefore(details, $('a-analyse'));
    $('a-outils').append($('a-abscisse'), $('a-sync'));
    basculerStats(false);
  }
}

function basculerStats(ouvert) {
  $('a-analyse').classList.toggle('stats-ouvert', ouvert);
  $('a-stats').setAttribute('aria-expanded', String(ouvert));
  $('a-stats').classList.toggle('actif', ouvert);
}

export function installerDisposition() {
  placerElements();
  const apresChangement = () => {
    placerElements();
    disposer();
    requestAnimationFrame(() => { page.carte?.resize(); page.profil?.dessiner(); });
  };
  telephone.addEventListener('change', apresChangement);
  paysageTel.addEventListener('change', apresChangement);
  $('a-stats').addEventListener('click', () => basculerStats(!$('a-analyse').classList.contains('stats-ouvert')));
  $('a-panneau').addEventListener('click', () => { modifierPage({ panneau_replie: !reglagesPage().panneau_replie }); disposer(); });
  const basculerProfil = () => animerRepli($('a-zone-profil'), !reglagesPage().profil_replie, {
    appliquer: appliquerProfil,
    apres: (replie) => { modifierPage({ profil_replie: replie }); disposer(); },
  });
  $('a-replier-profil').addEventListener('click', basculerProfil);
  // un clic sur l'en-tête du profil, hors boutons et choix, le rabat vers le bas (comme la table de Traces)
  $('a-zone-profil').querySelector('.barre-profil').addEventListener('click', (e) => {
    if (!e.target.closest('button, label, input, a')) basculerProfil();
  });
  brancherPoignee($('a-poignee-profil'), $('a-zone-profil'), {
    maximum: 0.8,
    replie: () => reglagesPage().profil_replie,
    classeRepli: 'replie',
    hauteurClavier: () => reglagesPage().profil_hauteur,
    enregistrer: (hauteur) => { modifierPage({ profil_hauteur: hauteur, profil_replie: false }); disposer(); },
  });
  $('a-editer-type').addEventListener('click', (e) => {
    const zoneType = $('a-reclasser');
    zoneType.hidden = !zoneType.hidden;
    e.currentTarget.setAttribute('aria-expanded', String(!zoneType.hidden));
    if (!zoneType.hidden) zoneType.querySelector('select')?.focus();
  });
}

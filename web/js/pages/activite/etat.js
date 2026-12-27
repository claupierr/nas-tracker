// Page d'une activité : état partagé par ses modules (activité, séries, carte, profil, portion) et réglages
// de la page.
import { modifier, reglages } from '../../noyau/reglages.js';

export const SEGMENTS_MAX = 20000;   // au-delà, la trace colorée est allégée (un point sur k)
// Téléphone, en portrait comme en paysage (même requête que la feuille de style) : un seul écran, en-tête
// d'une ligne, carte et profil, volet Stats à la place du profil.
export const telephone = matchMedia('(max-width: 760px), (max-height: 540px) and (pointer: coarse)');
// Téléphone en paysage : carte et profil côte à côte à parts égales (ni repli ni hauteur réglée du profil).
export const paysageTel = matchMedia('(max-height: 540px) and (pointer: coarse) and (orientation: landscape)');
export const survolPossible = matchMedia('(hover: hover)').matches;  // pas d'info-bulle de survol au doigt

export const page = {
  activite: null, defs: null, valeurs: {}, kpi: null, positions: null, abscisses: {},
  traces: {},              // séries dessinées (carte, profil) : valeurs absolues pour la pente
  couleurFamille: null,    // couleur unie de la trace (indicateur « aucun »)
  carte: null, profil: null, segments: [], portion: null, cadrageProgramme: false, survolCarte: null,
  avancee: false,          // réglages avancés de la coloration ouverts (molette)
  paletteOuverte: null,    // palier dont on choisit la couleur
  legendeVue: false,       // légende affichée au dernier rendu (animation d'apparition seulement quand elle revient)
  en3d: false,             // vue 3D affichée (relief, inclinaison) ; la dernière vue choisie est le réglage `activite.en3d`
  vue3d: null,             // état de la vue 3D (vue3d.js) : source du relief, panneau x3D
  blocFonds: null,         // bloc des fonds de la carte (bouton x3D en 3D)
};
export const reglagesPage = () => reglages.activite;
export const modifierPage = (changement) => modifier({ activite: { ...reglages.activite, ...changement } });
export const horloge = (s) => {
  const t = Math.round(s);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};

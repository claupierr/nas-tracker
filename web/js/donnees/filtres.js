// Filtres de l'accueil et de la heatmap (chacun les siens) : période, distance, familles et types. Activités sans trace ignorées, sauf la natation en
// piscine, montrée sur option (« Piscine » dans l'en-tête).
import { jour } from '../noyau/format.js';

export const TYPE_PISCINE = 'lap_swimming';
// `court` : abréviation des pastilles du bloc Filtres (1m : 30 jours, 3m, 6m, 1a : 12 mois, 2a : 24 mois).
const GLISSANTES = {
  '30j': { jours: 30, court: '1m', libelle: '30 derniers jours' },
  '3m': { mois: 3, court: '3m', libelle: '3 derniers mois' },
  '6m': { mois: 6, court: '6m', libelle: '6 derniers mois' },
  '1a': { mois: 12, court: '1a', libelle: '12 derniers mois' },
  '2a': { mois: 24, court: '2a', libelle: '24 derniers mois' },
};
export const CHOIX_GLISSANTS = Object.entries(GLISSANTES).map(([valeur, { court, libelle }]) => ({ valeur, court, libelle }));
export const SEUILS_DISTANCE = [20, 40, 60, 80, 100];
export const libelleDistance = ({ mode, seuil }) => (mode === 'toutes' ? '' : `${mode === 'moins' ? '< ' : '> '}${seuil} km`);
export const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre',
  'octobre', 'novembre', 'décembre'];

// Bornes « AAAA-MM-JJ » : début compris, fin exclue ; null = sans borne.
export function bornes(periode, aujourdhui = new Date()) {
  if (periode.mode === 'glissante') {
    const { jours, mois } = GLISSANTES[periode.valeur];
    const debut = new Date(aujourdhui);
    if (jours) debut.setDate(debut.getDate() - jours + 1);
    else debut.setMonth(debut.getMonth() - mois);
    return [jour(debut), null];
  }
  if (periode.mode === 'annee') return [`${periode.annee}-01-01`, `${periode.annee + 1}-01-01`];
  if (periode.mode === 'mois') {
    const suivant = periode.mois === 12 ? [periode.annee + 1, 1] : [periode.annee, periode.mois + 1];
    const deux = (n) => String(n).padStart(2, '0');
    return [`${periode.annee}-${deux(periode.mois)}-01`, `${suivant[0]}-${deux(suivant[1])}-01`];
  }
  return [null, null];
}

export function libellePeriode(periode) {
  if (periode.mode === 'glissante') return GLISSANTES[periode.valeur].libelle;
  if (periode.mode === 'annee') return `Année ${periode.annee}`;
  if (periode.mode === 'mois') return `${MOIS[periode.mois - 1].replace(/^./, (c) => c.toUpperCase())} ${periode.annee}`;
  return 'Toute la période';
}

// Prédicat appliqué à chaque activité. filtres : { periode, distance, familles_masquees, types_masques, piscine (facultatif) },
// les réglages de Traces ou `filtres_heatmap` ; familleDe(type) donne l'identifiant de famille.
export function creerFiltre(filtres, familleDe) {
  const [debut, fin] = bornes(filtres.periode);
  const famillesMasquees = new Set(filtres.familles_masquees);
  const typesMasques = new Set(filtres.types_masques);
  const { mode, seuil } = filtres.distance;
  const seuilM = seuil * 1000;
  return (a) => {
    const date = a.debut.slice(0, 10);
    return (debut === null || date >= debut) && (fin === null || date < fin)
      && (mode === 'toutes' || (mode === 'moins' ? a.distance < seuilM : a.distance > seuilM))
      && !famillesMasquees.has(familleDe(a.type)) && !typesMasques.has(a.type)
      && (a.emprise !== null || (a.type === TYPE_PISCINE && filtres.piscine));
  };
}

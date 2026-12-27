// Réglages de l'utilisateur, enregistrés sur le serveur (communs à tous les appareils) :
// appliqués aussitôt, envoyés peu après, et au plus tard quand la page se ferme.
import { envoyer, lire } from './api.js';

export const reglages = {};
const abonnes = [];
let aEnregistrer = {};
let minuterie = null;
let signalerErreur = () => {};

export async function chargerReglages(signaler) {
  signalerErreur = signaler;
  Object.assign(reglages, await lire('/api/reglages'));
  return reglages;
}

export const surChangement = (fonction) => abonnes.push(fonction);

async function enregistrer(options = {}) {
  const corps = aEnregistrer;
  aEnregistrer = {};
  if (!Object.keys(corps).length) return;
  try {
    await envoyer('PATCH', '/api/reglages', corps, options);
  } catch (erreur) {
    signalerErreur(`Réglages non enregistrés : ${erreur.message}`, true);
  }
}

export function modifier(changement) {
  Object.assign(reglages, changement);
  Object.assign(aEnregistrer, changement);
  clearTimeout(minuterie);
  minuterie = setTimeout(enregistrer, 500);
  for (const abonne of abonnes) abonne(changement);
}

addEventListener('pagehide', () => {
  clearTimeout(minuterie);
  enregistrer({ keepalive: true });
});

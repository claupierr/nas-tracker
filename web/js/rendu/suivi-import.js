// Suivi de l'import Garmin, commun à Traces (icône Mise à jour) et à la page Paramètres : lancement, relevé de
// l'état toutes les 2 s tant que l'import tourne, bilan à la fin.
//   etat.import : dernier état connu ; auChangement() : à chaque nouvel état ;
//   donneesChangees() : (facultatif) les activités ont changé pendant l'import, à relire.
import { envoyer, lire } from '../noyau/api.js';
import { nombre } from '../noyau/format.js';

export function suiviImport({ etat, signaler, auChangement, donneesChangees }) {
  let minuterie = null;

  function annoncerBilan() {
    const dernier = etat.import.dernier;
    if (!dernier) return;
    if (dernier.statut === 'erreur') signaler(dernier.message, true);
    else if (dernier.statut === 'quota') signaler(dernier.message);
    else signaler(dernier.nouvelles ? `${nombre(dernier.nouvelles)} nouvelle${dernier.nouvelles > 1 ? 's' : ''} activité${dernier.nouvelles > 1 ? 's' : ''}`
      : 'Aucune nouvelle activité');
  }

  function suivre() {
    clearTimeout(minuterie);
    minuterie = setTimeout(async () => {
      const etapePrecedente = etat.import.etape;
      try {
        etat.import = await lire('/api/import');
      } catch (erreur) {
        signaler(`Suivi de l’import interrompu : ${erreur.message}`, true);
        suivre();
        return;
      }
      auChangement();
      const i = etat.import;
      if (donneesChangees && i.version !== etat.version && (!i.en_cours || i.pause_jusqu_a || etapePrecedente !== i.etape)) {
        await donneesChangees().catch((erreur) => signaler(erreur.message, true));
      }
      if (i.en_cours) suivre();
      else annoncerBilan();
    }, 2000);
  }

  async function lancer() {
    try {
      etat.import = await envoyer('POST', '/api/import');
      auChangement();
      suivre();
    } catch (erreur) {
      signaler(erreur.message, true);
    }
  }

  return { lancer, suivre };
}

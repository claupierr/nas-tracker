// Page Paramètres : onglets Données (Garmin, Import GPX, Statistiques), Catégories et Application. Retour à Traces par le
// bouton en haut à gauche.
import { lire } from '../noyau/api.js';
import { activerOndulations } from '../noyau/dom.js';
import { enregistrerLibelles } from '../noyau/format.js';
import { signaler } from '../noyau/message.js';
import { chargerReglages } from '../noyau/reglages.js';
import { preparerParametres } from './parametres/contenu.js';
import { suiviImport } from '../rendu/suivi-import.js';

const etat = { familles: null, import: null };
let parametres = null;

const importGarmin = suiviImport({ etat, signaler, auChangement: () => parametres?.majImports() });

async function demarrer() {
  const [familles, imports] = await Promise.all([lire('/api/familles'), lire('/api/import'), chargerReglages(signaler)]);
  etat.familles = familles;
  etat.import = imports;
  enregistrerLibelles(familles.types);
  // Traces relit les activités et les catégories à son chargement : rien à lui signaler d'ici.
  parametres = preparerParametres(document.getElementById('parametres'), { etat, signaler, lancerImport: importGarmin.lancer });
  if (imports.en_cours) importGarmin.suivre();
}

activerOndulations();
demarrer().catch((erreur) => signaler(`Chargement impossible : ${erreur.message}`, true));

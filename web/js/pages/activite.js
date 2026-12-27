// Page d'une activité : indicateurs de la portion affichée, carte colorée par indicateur, profil, zoom
// synchronisé. En-tête : retour, abscisse du profil, Sync (sur téléphone, répartis dans l'en-tête de l'activité
// et la barre du profil) ; « Rétablir la vue entière » est un bouton de la carte, sous le plein écran.
import { lire } from '../noyau/api.js';
import { construireCarte } from './activite/carte.js';
import { indexerFamilles } from '../donnees/categories.js';
import { disposer, installerDisposition } from './activite/disposition.js';
import { $, activerOndulations, el, suivreHauteurUtile } from '../noyau/dom.js';
import { afficherReclassement } from './activite/edition.js';
import { page } from './activite/etat.js';
import { dateLongue, enregistrerLibelles, libelleType } from '../noyau/format.js';
import { afficherKpi } from './activite/indicateurs.js';
import { signaler } from '../noyau/message.js';
import { definitions, modeVitesse, preparerKpi, valeursAffichees } from '../donnees/mesures.js';
import { picto } from '../noyau/pictos.js';
import { construireProfil, installerOutils } from './activite/profil.js';
import { chargerReglages } from '../noyau/reglages.js';

// --- Démarrage ------------------------------------------------------------------------------------
globalThis.pageActivite = page;   // état de la page, pour la console et les essais
suivreHauteurUtile();
activerOndulations();

async function demarrer() {
  const id = Number(new URLSearchParams(location.search).get('id'));
  const [a, , { familles, types }] = await Promise.all([
    lire(`/api/activites/${id}`), chargerReglages(signaler), lire('/api/familles')]);
  enregistrerLibelles(types);
  page.activite = a;
  installerDisposition();
  disposer();
  const { autres, parId, familleDe } = indexerFamilles({ familles, types });
  const famille = parId.get(familleDe(a.type)) ?? autres;
  document.title = `${a.nom || 'Activité'} – Tracker`;
  document.body.style.setProperty('--couleur', famille.couleur);
  page.couleurFamille = famille.couleur;
  const libelle = libelleType(a.type);
  $('a-type').textContent = libelle.toLocaleLowerCase('fr') === famille.nom.toLocaleLowerCase('fr')
    ? libelle : `${libelle}, ${famille.nom.toLocaleLowerCase('fr')}`;
  $('a-nom').textContent = a.nom || 'Sans titre';
  $('a-date').textContent = dateLongue(a.debut);

  page.defs = definitions(modeVitesse(a.type));
  page.valeurs = valeursAffichees(a.series, page.defs);
  page.traces = Object.fromEntries(Object.entries(page.valeurs).map(([cle, valeurs]) =>
    [cle, page.defs[cle].absolu ? valeurs.map((v) => (v === null ? null : Math.abs(v))) : valeurs]));
  page.kpi = preparerKpi(a, page.defs, page.valeurs);
  page.positions = a.series.latlng?.some(Boolean) ? a.series.latlng : null;
  afficherKpi();
  $('a-actions').replaceChildren(...[
    page.positions ? el('a', { class: 'bouton petit', href: `/api/activites/${id}/gpx`, download: '', title: 'Exporter la trace en GPX' },
      picto('telecharger'), 'GPX') : null,
    a.lien ? el('a', { class: 'bouton petit', href: a.lien, target: '_blank', rel: 'noopener', title: 'Voir dans Garmin Connect' },
      picto('externe'), 'Garmin Connect') : null,
  ].filter(Boolean));

  afficherReclassement(familles, types);
  const analyse = $('a-analyse');
  analyse.classList.toggle('sans-carte', !page.positions);
  analyse.classList.toggle('sans-profil', !a.series.temps);
  if (page.positions) construireCarte();
  if (a.series.temps) construireProfil();
  installerOutils();
  if (!page.positions && !a.series.temps) {
    analyse.replaceChildren(el('p', { class: 'sans-trace' }, 'Aucune mesure enregistrée pour cette activité.'));
  }
}

demarrer().catch((erreur) => {
  $('a-nom').textContent = 'Activité introuvable';
  signaler(erreur.message, true);
});

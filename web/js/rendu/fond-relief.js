// Fonds « Relief » et « Pente » de la page d'une activité : couleurs selon l'altitude (`color-relief`, en dégradé) ou selon la pente
// (tuiles calculées dans le navigateur, protocole `pente://`, classes nettes), et toujours un ombrage (`hillshade`) translucide
// par-dessus, dont l'opacité se règle. Apparence par défaut : config/relief.js ; seuils, couleurs et opacité de l'ombrage : réglages
// de l'utilisateur (roue crantée, panneau-relief.js). Ce sont des fonds « personnalisés » de fonds.js : ils se posent et se retirent
// eux-mêmes. Repris de Cockpit (web/js/rendu/fond-relief.js, décision D13), avec la pente et les réglages en plus.
import { FOND_PENTE, FOND_RELIEF, SOURCES_MNT } from '../config/relief.js';
import { tuilePente } from '../donnees/pente.js';
import {
  ajusterCouleurs, classesPente, coderClasses, couleursOmbrage, decoderClasses, libellesAltitude, libellesPente, peintureAltitude,
  peintureOmbrage,
} from '../donnees/style-relief.js';
import { signaler } from '../noyau/message.js';
import { panneauRelief } from './panneau-relief.js';
import { ajouterSourceMnt, idSource, lireTuile, sourceMnt } from './relief.js';

const SOURCE_MNT = 'mnt-fond';        // altitudes : couleurs d'altitude et ombrage
const SOURCE_PENTE = 'pente-fond';    // tuiles colorées selon la pente
const COUCHE_COULEURS = 'fond-relief-couleurs';
const COUCHE_OMBRAGE = 'fond-relief-ombrage';

// « pente://<source>/<classes codées>/z/x/y » : tuile terrarium de la source lue, pente de chaque pixel coloriée selon les classes de
// l'adresse (donnees/pente.js). Tuile absente : transparente.
maplibregl.addProtocol('pente', async (parametres, abandon) => {
  const [id, classes, z, x, y] = parametres.url.replace('pente://', '').split('/');
  const source = SOURCES_MNT[id];
  const tuile = await lireTuile(source, Number(z), Number(x), Number(y), abandon.signal);
  const taille = tuile?.largeur ?? source.taille;
  const pixels = tuile ? tuilePente(tuile, Number(z), Number(y), decoderClasses(classes)) : new Uint8ClampedArray(taille * taille * 4);
  return { data: await createImageBitmap(new ImageData(pixels, taille, tuile?.hauteur ?? taille)) };
});

// Couleurs propres à chaque fond : nombre de couleurs pour ces seuils, couche à ajouter, mise à jour quand les réglages changent.
const RELIEF = {
  definition: FOND_RELIEF, libelles: libellesAltitude, nombreCouleurs: (seuils) => seuils.length,
  ajouter: (carte, _source, seuils, couleurs, sous) => carte.addLayer({ id: COUCHE_COULEURS, type: 'color-relief', source: SOURCE_MNT,
    paint: peintureAltitude(seuils, couleurs) }, sous),
  regler: (carte, _source, seuils, couleurs) => carte.setPaintProperty(COUCHE_COULEURS, 'color-relief-color',
    peintureAltitude(seuils, couleurs)['color-relief-color']),
};

const adressePente = (source, seuils, couleurs) => `pente://${idSource(source)}/${coderClasses(classesPente(seuils, couleurs))}/{z}/{x}/{y}`;
const PENTE = {
  definition: FOND_PENTE, libelles: libellesPente, nombreCouleurs: (seuils) => seuils.length + 1,
  ajouter: (carte, source, seuils, couleurs, sous) => {
    carte.addSource(SOURCE_PENTE, { type: 'raster', tiles: [adressePente(source, seuils, couleurs)], tileSize: source.taille,
      maxzoom: source.max, attribution: source.attribution });
    carte.addLayer({ id: COUCHE_COULEURS, type: 'raster', source: SOURCE_PENTE, paint: { 'raster-fade-duration': 150 } }, sous);
  },
  // nouvelles classes : nouvelle adresse, donc tuiles recalculées (celles d'un jeu de classes déjà vu restent en cache)
  regler: (carte, source, seuils, couleurs) => {
    const adresse = adressePente(source, seuils, couleurs), tuiles = carte.getSource(SOURCE_PENTE);
    if (tuiles.tiles?.[0] !== adresse) tuiles.setTiles([adresse]);
  },
};

// Pose en cours : un nouveau choix de fond pendant le choix de la source abandonne la pose précédente (aucune couche orpheline).
let numeroPose = 0;

function retirer(carte) {
  numeroPose++;
  [COUCHE_OMBRAGE, COUCHE_COULEURS].forEach((id) => { if (carte.getLayer(id)) carte.removeLayer(id); });
  [SOURCE_PENTE, SOURCE_MNT].forEach((id) => { if (carte.getSource(id)) carte.removeSource(id); });
}

// Définition d'un fond pour fonds.js et blocs.js (page d'une activité seulement). Poser une seconde fois (réglage changé) met à jour
// les couleurs et l'ombrage sans retirer les couches.
function fondRelief(fond) {
  const { definition } = fond;
  async function poser(carte, reglage, avant) {
    const numero = ++numeroPose;
    let source;
    try {
      const centre = carte.getCenter();
      source = await sourceMnt([centre.lng, centre.lat]);
    } catch (erreur) {
      signaler(`Fond ${definition.nom} indisponible : ${erreur.message}`, true);
      return;
    }
    if (numero !== numeroPose) return;
    const { seuils, ombrage } = reglage;
    const couleurs = ajusterCouleurs(reglage.couleurs, definition.defauts.couleurs, fond.nombreCouleurs(seuils));
    ajouterSourceMnt(carte, SOURCE_MNT, source);
    if (!carte.getLayer(COUCHE_COULEURS)) {      // sous la trace : couleurs, puis ombrage par-dessus
      const sous = carte.getLayer(avant) ? avant : undefined;
      fond.ajouter(carte, source, seuils, couleurs, sous);
      carte.addLayer({ id: COUCHE_OMBRAGE, type: 'hillshade', source: SOURCE_MNT, paint: peintureOmbrage(ombrage) }, sous);
      return;
    }
    fond.regler(carte, source, seuils, couleurs);
    for (const [propriete, valeur] of Object.entries(couleursOmbrage(ombrage))) carte.setPaintProperty(COUCHE_OMBRAGE, propriete, valeur);
  }
  return {
    id: definition.id, picto: definition.picto, nom: definition.nom, detail: definition.detail, defauts: definition.defauts,
    poser, retirer, panneau: panneauRelief(fond),
  };
}

export const FOND_RELIEF_CARTE = fondRelief(RELIEF);
export const FOND_PENTE_CARTE = fondRelief(PENTE);

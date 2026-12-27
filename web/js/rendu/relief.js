// Relief de la page d'une activité : choix de la source MNT (une fois par page), lecture décodée d'une tuile, sources `raster-dem`
// de MapLibre, terrain 3D (exagération). Gratuit et sans clé ; lu par le navigateur seulement en 3D ou avec les fonds Relief et Pente. Repris de
// Cockpit (web/js/rendu/relief.js). Sources dans config/relief.js ; `?mnt=aws` impose le secours, `?mnt=essai` un relief généré dans
// le navigateur (tests sans Internet). Le terrain 3D et les fonds Relief et Pente ont chacun leur source (`mnt`, `mnt-fond`) : MapLibre déconseille
// de partager celle du terrain. `maplibregl` est global (script chargé avant les modules).
import { SOURCES_MNT } from '../config/relief.js';
import { positionTuile, tuileEssai } from '../donnees/mnt.js';
import { signaler } from '../noyau/message.js';

const ID_TERRAIN = 'mnt';

// « mnt-essai://z/x/y » : tuile terrarium générée (PNG), sans réseau.
maplibregl.addProtocol('mnt-essai', async (parametres) => {
  const [z, x, y] = parametres.url.replace('mnt-essai://', '').split('/').map(Number);
  const { largeur, hauteur, donnees } = tuileEssai(z, x, y, SOURCES_MNT.essai.taille);
  const toile = new OffscreenCanvas(largeur, hauteur);
  toile.getContext('2d').putImageData(new ImageData(donnees, largeur, hauteur), 0, 0);
  return { data: await (await toile.convertToBlob({ type: 'image/png' })).arrayBuffer() };
});

const adresse = (source, z, x, y) => source.tuiles.replace('{z}', z).replace('{x}', x).replace('{y}', y);

// Tuile décodée { largeur, hauteur, donnees (RGBA) } ; null si la source n'a pas cette tuile (404, hors couverture) ; erreur pour toute
// autre panne. Pixels lus sans correction de couleur ni prémultiplication : ce sont des altitudes, pas une image.
export async function lireTuile(source, z, x, y, signal) {
  if (source.tuiles.startsWith('mnt-essai://')) return tuileEssai(z, x, y, source.taille);
  const reponse = await fetch(adresse(source, z, x, y), { signal });
  if (reponse.status === 404) return null;
  if (!reponse.ok) throw new Error(`${source.nom} : HTTP ${reponse.status}`);
  const image = await createImageBitmap(await reponse.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const toile = new OffscreenCanvas(image.width, image.height);
  const contexte = toile.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
  contexte.drawImage(image, 0, 0);
  image.close();
  return { largeur: toile.width, hauteur: toile.height, donnees: contexte.getImageData(0, 0, toile.width, toile.height).data };
}

// La source répond-elle ? Une tuile absente (404) compte comme une réponse ; toute autre panne est une erreur.
async function sonder(source, { z, x, y }) {
  const reponse = await fetch(adresse(source, z, x, y));
  if (!reponse.ok && reponse.status !== 404) throw new Error(`${source.nom} : HTTP ${reponse.status}`);
}

// Source retenue : celle imposée par l'adresse, sinon Mapterhorn s'il répond sous [lng, lat], sinon AWS ; erreur si aucune ne répond.
async function choisirSourceMnt([lng, lat]) {
  const impose = new URLSearchParams(location.search).get('mnt');
  if (SOURCES_MNT[impose]) return SOURCES_MNT[impose];
  const tuile = positionTuile(lng, lat, 10);
  try {
    await sonder(SOURCES_MNT.mapterhorn, tuile);
    return SOURCES_MNT.mapterhorn;
  } catch (erreur) {
    signaler(`Relief Mapterhorn indisponible (${erreur.message}) : relief AWS utilisé.`);
  }
  await sonder(SOURCES_MNT.aws, tuile);
  return SOURCES_MNT.aws;
}

// Source de la page, choisie une seule fois (vue 3D, fonds Relief et Pente) ; un échec n'est pas retenu : l'essai suivant recommence.
let choix = null;
export function sourceMnt(position) {
  choix ??= choisirSourceMnt(position).catch((erreur) => { choix = null; throw erreur; });
  return choix;
}

// Identifiant d'une source dans SOURCES_MNT (adresses des tuiles calculées : `pente://<identifiant>/…`).
export const idSource = (source) => Object.keys(SOURCES_MNT).find((cle) => SOURCES_MNT[cle] === source);

// Source `raster-dem` de la carte, avec son attribution (une par usage).
export function ajouterSourceMnt(carte, id, source) {
  if (carte.getSource(id)) return;
  carte.addSource(id, { type: 'raster-dem', tiles: [source.tuiles], encoding: 'terrarium', tileSize: source.taille, maxzoom: source.max,
    attribution: source.attribution });
}

// Terrain 3D, avec son attribution ; retiré en 2D (source comprise : son attribution ne reste pas).
export function activerRelief(carte, source, exageration) {
  ajouterSourceMnt(carte, ID_TERRAIN, source);
  carte.setTerrain({ source: ID_TERRAIN, exaggeration: exageration });
}

export const reglerRelief = (carte, exageration) => carte.setTerrain({ source: ID_TERRAIN, exaggeration: exageration });

export function retirerRelief(carte) {
  carte.setTerrain(null);
  if (carte.getSource(ID_TERRAIN)) carte.removeSource(ID_TERRAIN);
}

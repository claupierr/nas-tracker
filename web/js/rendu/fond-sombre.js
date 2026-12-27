// Fond « Sombre » de la heatmap : style « dark » d'OpenFreeMap (vectoriel, gratuit, sans clé ni limite ; attribution portée par ses
// sources). Fond « personnalisé » de fonds.js : il se pose et se retire lui-même. Les réglages des fonds raster (gamma, saturation…)
// ne s'appliquent pas à un fond vectoriel : un voile noir (réglage `voile`, 0 à VOILE_MAX) l'assombrit pour que le bleu d'un seul
// passage reste lisible. Le style est lu une fois, avant de créer la carte (chargerStyleSombre).
const STYLE = 'https://tiles.openfreemap.org/styles/dark';
const PREFIXE = 'sombre-';
const COUCHE_VOILE = `${PREFIXE}voile`;
export const VOILE_MAX = 0.8;  // mêmes bornes que le serveur (stockage/reglages.py)

let style = null;

export async function chargerStyleSombre() {
  const reponse = await fetch(STYLE);
  if (!reponse.ok) throw new Error(`fond sombre : HTTP ${reponse.status}`);
  style = await reponse.json();
}

function poser(carte, { voile }, avant) {
  const sous = carte.getLayer(avant) ? avant : undefined;
  if (!carte.getLayer(COUCHE_VOILE)) {
    carte.setGlyphs(style.glyphs);
    carte.setSprite(style.sprite);
    for (const [id, source] of Object.entries(style.sources)) carte.addSource(PREFIXE + id, source);
    for (const couche of style.layers) {
      carte.addLayer({ ...couche, id: PREFIXE + couche.id, ...(couche.source && { source: PREFIXE + couche.source }) }, sous);
    }
    carte.addLayer({ id: COUCHE_VOILE, type: 'background', paint: { 'background-color': '#000000' } }, sous);
  }
  carte.setPaintProperty(COUCHE_VOILE, 'background-opacity', voile);
}

function retirer(carte) {
  carte.removeLayer(COUCHE_VOILE);
  for (const couche of style.layers) carte.removeLayer(PREFIXE + couche.id);
  for (const id of Object.keys(style.sources)) carte.removeSource(PREFIXE + id);
}

export const FOND_SOMBRE = { id: 'sombre', court: 'Sombre', nom: 'OpenFreeMap sombre', detail: 'Plan sombre, monde',
  defauts: { voile: 0 }, poser, retirer };

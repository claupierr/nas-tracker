// Fonds de plan ; gamma (tuiles retouchées dans le navigateur) et saturation réglés pour chaque fond.
const IGN = (couche, format) => [`https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${couche}`
  + `&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=${format}`];

export const FONDS = [
  { id: 'plan-ign', court: 'IGN', nom: 'Plan IGN', detail: 'France détaillée, monde aux petites échelles',
    tuiles: IGN('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2', 'image/png'), max: 19,
    attribution: '<a href="https://geoservices.ign.fr/" target="_blank" rel="noopener">© IGN</a>' },
  { id: 'photo-ign', court: 'Ortho', nom: 'Photographies aériennes IGN', detail: 'France',
    tuiles: IGN('ORTHOIMAGERY.ORTHOPHOTOS', 'image/jpeg'), max: 19,
    attribution: '<a href="https://geoservices.ign.fr/" target="_blank" rel="noopener">© IGN</a>' },
  { id: 'opentopomap', court: 'Topo', nom: 'OpenTopoMap', detail: 'Topographique, monde',
    tuiles: ['a', 'b', 'c'].map((s) => `https://${s}.tile.opentopomap.org/{z}/{x}/{y}.png`), max: 17,
    attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>, '
      + 'SRTM, rendu <a href="https://opentopomap.org" target="_blank" rel="noopener">OpenTopoMap</a> (CC-BY-SA)' },
  { id: 'osm', court: 'OSM', nom: 'OpenStreetMap', detail: 'Plan, monde',
    tuiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], max: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' },
  { id: 'sentinel', court: 'SENT', nom: 'Sentinel-2 sans nuages', detail: 'Image satellite, monde, 10 m',
    tuiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg'], max: 14,
    attribution: '<a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless 2024</a> '
      + 'by EOX IT Services GmbH (modified Copernicus Sentinel data 2024)' },
];

const tables = new Map();
function tableGamma(gamma) {
  if (!tables.has(gamma)) {
    const table = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) table[i] = Math.round(255 * (i / 255) ** (1 / gamma));
    tables.set(gamma, table);
  }
  return tables.get(gamma);
}

// « gamma://1.25/https://… » : tuile lue (cache HTTP du navigateur), corrigée pixel par pixel.
maplibregl.addProtocol('gamma', async (parametres, abandon) => {
  const [, gamma, url] = parametres.url.match(/^gamma:\/\/([\d.]+)\/(.+)$/);
  const reponse = await fetch(url, { signal: abandon.signal });
  if (!reponse.ok) throw new Error(`Tuile : HTTP ${reponse.status}`);
  const image = await createImageBitmap(await reponse.blob());
  const toile = new OffscreenCanvas(image.width, image.height);
  const contexte = toile.getContext('2d', { willReadFrequently: true });
  contexte.drawImage(image, 0, 0);
  image.close();
  const pixels = contexte.getImageData(0, 0, toile.width, toile.height);
  const table = tableGamma(Number(gamma));
  const d = pixels.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = table[d[i]];
    d[i + 1] = table[d[i + 1]];
    d[i + 2] = table[d[i + 2]];
  }
  contexte.putImageData(pixels, 0, 0);
  return { data: await createImageBitmap(toile) };
});

const poses = new WeakMap(); // carte → { id, tuiles } du fond raster affiché, ou { id, retirer } d'un fond personnalisé
const REGLAGES_RASTER = { gamma: 1, saturation: 0, luminosite: 0, contraste: 0 };

// Fond choisi (réglage `cle` : `fond` pour l'accueil, `fond_activite` pour une activité) et ses réglages propres (fonds raster :
// gamma, saturation, luminosité, contraste, communs aux deux pages ; fond personnalisé : les siens), enregistrés par fond.
// fonds : ceux de la page (FONDS, plus les fonds Relief et Pente sur la page d’une activité).
export function reglageFond(reglages, cle, fonds = FONDS) {
  const choix = fonds.find((f) => f.id === reglages[cle]) ?? fonds[0];
  return { fond: choix.id, ...(choix.defauts ?? REGLAGES_RASTER), ...reglages.fonds_reglages[choix.id] };
}

function retirerPose(carte, pose) {
  if (pose.retirer) pose.retirer(carte);
  else if (carte.getLayer('fond')) { carte.removeLayer('fond'); carte.removeSource('fond'); }
}

// Pose ou met à jour le fond sous la couche `avant` (première couche des traces) ; le fond précédent, s'il est autre, est retiré.
// Un fond personnalisé (page d’une activité : fonds Relief et Pente, fond-relief.js) a `poser`, `retirer`, ses réglages par défaut (`defauts`)
// et le contenu de sa roue (`panneau`).
export function appliquerFond(carte, reglage, avant, fonds = FONDS) {
  const choix = fonds.find((f) => f.id === reglage.fond) ?? fonds[0];
  let pose = poses.get(carte);
  if (pose && pose.id !== choix.id) {
    retirerPose(carte, pose);
    pose = null;
  }
  if (choix.poser) {
    choix.poser(carte, reglage, avant);
    poses.set(carte, { id: choix.id, retirer: choix.retirer });
    return;
  }
  const { gamma, saturation, luminosite, contraste } = reglage;
  const tuiles = gamma === 1 ? choix.tuiles : choix.tuiles.map((u) => `gamma://${gamma}/${u}`);
  if (!pose) {
    carte.addSource('fond', { type: 'raster', tiles: tuiles, tileSize: 256, maxzoom: choix.max, attribution: choix.attribution });
    carte.addLayer({ id: 'fond', type: 'raster', source: 'fond', paint: { 'raster-fade-duration': 150 } },
      carte.getLayer(avant) ? avant : undefined);
  } else if (pose.tuiles.join() !== tuiles.join()) {
    carte.getSource('fond').setTiles(tuiles);
  }
  carte.setPaintProperty('fond', 'raster-saturation', saturation);
  carte.setPaintProperty('fond', 'raster-contrast', contraste);
  // luminosité : éclaircit (relève le noir) ou assombrit (abaisse le blanc)
  carte.setPaintProperty('fond', 'raster-brightness-min', Math.max(0, luminosite));
  carte.setPaintProperty('fond', 'raster-brightness-max', Math.min(1, 1 + luminosite));
  poses.set(carte, { id: choix.id, tuiles });
}

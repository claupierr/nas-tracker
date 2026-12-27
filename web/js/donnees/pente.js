// Pente du terrain dans une tuile terrarium, et sa couleur : le fond Pente (rendu/fond-relief.js). Module pur, testé
// par Deno. MapLibre ne sait colorer le relief que selon l'altitude : la pente est donc calculée ici, pixel par pixel.
import { coinTuile, decoderTerrarium } from './mnt.js';
import { rvb, verifierClasses } from './style-relief.js';

const RAYON_MERCATOR = 6378137;      // m : Web Mercator, comme les tuiles

// Pixels RGBA d'une tuile terrarium → altitudes (m).
export function altitudesTuile(donnees) {
  const n = donnees.length / 4, altitudes = new Float32Array(n);
  for (let k = 0; k < n; k++) altitudes[k] = decoderTerrarium(donnees[4 * k], donnees[4 * k + 1], donnees[4 * k + 2]);
  return altitudes;
}

// Côté au sol (m) d'un pixel de la ligne `ligne` d'une tuile (z, y) de `taille` pixels : il rétrécit avec la latitude (Mercator).
export function metresParPixel(z, y, taille, ligne) {
  const lat = coinTuile(z, 0, y + (ligne + 0.5) / taille)[1];
  return (2 * Math.PI * RAYON_MERCATOR * Math.cos((lat * Math.PI) / 180)) / (taille * 2 ** z);
}

// Carré de la tangente de la pente de chaque pixel (tan² : ni racine ni arc tangente par pixel, les seuils sont convertis une fois),
// méthode de Horn (voisinage 3 × 3, pondéré 1-2-1). Au bord de la tuile, le voisin manquant est remplacé par le pixel lui-même et
// l'écart divisé d'autant (différence d'un seul côté) : la pente y reste juste, un peu plus bruitée. cote(ligne) : côté d'un pixel
// de cette ligne, en mètres.
export function pentesCarrees(altitudes, largeur, hauteur, cote) {
  const carres = new Float32Array(largeur * hauteur);
  for (let y = 0; y < hauteur; y++) {
    const h = (y > 0 ? y - 1 : y) * largeur, m = y * largeur, b = (y < hauteur - 1 ? y + 1 : y) * largeur;
    const d = cote(y), ky = 1 / (4 * ((b - h) / largeur || 1) * d);
    for (let x = 0; x < largeur; x++) {
      const g = x > 0 ? x - 1 : x, r = x < largeur - 1 ? x + 1 : x, kx = 1 / (4 * (r - g || 1) * d);
      const dzdx = (altitudes[h + r] - altitudes[h + g] + 2 * (altitudes[m + r] - altitudes[m + g]) + altitudes[b + r] - altitudes[b + g]) * kx;
      const dzdy = (altitudes[b + g] - altitudes[h + g] + 2 * (altitudes[b + x] - altitudes[h + x]) + altitudes[b + r] - altitudes[h + r]) * ky;
      carres[m + x] = dzdx * dzdx + dzdy * dzdy;
    }
  }
  return carres;
}

// Pente en degrés à partir de tan² (tests, info-bulles).
export const degres = (carre) => (Math.atan(Math.sqrt(carre)) * 180) / Math.PI;

// tan² des pentes → pixels RGBA : couleur de la classe dont le seuil bas est atteint ; alpha = opacité.
export function colorierPentes(carres, classes, opacite = 1) {
  const seuils = verifierClasses(classes).map(([s]) => Math.tan((s * Math.PI) / 180) ** 2);
  const alpha = Math.round(opacite * 255);
  // une couleur RGBA par classe, en mot de 32 bits dans l'ordre des octets de la machine
  const mots = classes.map(([, c]) => new Uint32Array(Uint8ClampedArray.from([...rvb(c), alpha]).buffer)[0]);
  const pixels = new Uint8ClampedArray(carres.length * 4), sortie = new Uint32Array(pixels.buffer);
  const derniere = seuils.length - 1;
  for (let k = 0; k < carres.length; k++) {
    let c = derniere;
    while (c > 0 && carres[k] < seuils[c]) c--;
    sortie[k] = mots[c];
  }
  return pixels;
}

// Tuile terrarium décodée { largeur, hauteur, donnees } de coordonnées (z, y) → pixels RGBA colorés selon la pente (classes
// [[0, c0], [s1, c1], …]).
export function tuilePente({ largeur, hauteur, donnees }, z, y, classes, opacite = 1) {
  const carres = pentesCarrees(altitudesTuile(donnees), largeur, hauteur, (ligne) => metresParPixel(z, y, hauteur, ligne));
  return colorierPentes(carres, classes, opacite);
}

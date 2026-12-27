// Fond Pente : pente d'une tuile terrarium et sa couleur (donnees/pente.js).
import assert from 'node:assert/strict';
import { altitudesTuile, colorierPentes, degres, metresParPixel, pentesCarrees, tuilePente } from '../../web/js/donnees/pente.js';
import { encoderTerrarium, positionTuile } from '../../web/js/donnees/mnt.js';
import { classesPente } from '../../web/js/donnees/style-relief.js';
import { FOND_PENTE } from '../../web/js/config/relief.js';

const pentesDegres = (...args) => Array.from(pentesCarrees(...args), degres);
const proche = (a, b, tolerance) => assert.ok(Math.abs(a - b) <= tolerance, `${a} ≠ ${b}`);

// Tuile terrarium dont l'altitude est une fonction des pixels (x, y).
function tuile(taille, altitude) {
  const donnees = new Uint8ClampedArray(taille * taille * 4);
  for (let y = 0; y < taille; y++) for (let x = 0; x < taille; x++) donnees.set([...encoderTerrarium(altitude(x, y)), 255], (y * taille + x) * 4);
  return { largeur: taille, hauteur: taille, donnees };
}

Deno.test('taille d’un pixel : ≈ 13,5 m au zoom 12 (512 px) vers Lyon, plus petite vers le pôle', () => {
  const t = positionTuile(4.85, 45.75, 12);
  const lyon = metresParPixel(12, t.y, 512, 256);
  proche(lyon, (40075016.686 * Math.cos(45.75 * Math.PI / 180)) / (512 * 4096), 0.05);
  assert.ok(metresParPixel(12, positionTuile(4.85, 70, 12).y, 512, 256) < lyon);
});

Deno.test('pente : 0° sur un plan, pente exacte d’un plan incliné, au centre comme aux bords et aux coins', () => {
  const n = 16, cote = () => 10;
  for (const [pas, attendu] of [[0, 0], [10, 45], [1, Math.atan(0.1) * 180 / Math.PI]]) {
    const enX = pentesDegres(altitudesTuile(tuile(n, (x) => 500 + pas * x).donnees), n, n, cote);
    const enY = pentesDegres(altitudesTuile(tuile(n, (_, y) => 500 + pas * y).donnees), n, n, cote);
    const enDiagonale = pentesDegres(altitudesTuile(tuile(n, (x, y) => 500 + pas * (x + y) / Math.SQRT2).donnees), n, n, cote);
    for (const k of [0, n - 1, 5 * n + 7, n * n - 1]) {
      proche(enX[k], attendu, 0.05);
      proche(enY[k], attendu, 0.05);
      proche(enDiagonale[k], attendu, 0.05);
    }
  }
});

Deno.test('pente : la taille du pixel compte (même dénivelé sur des pixels deux fois plus grands : pente plus douce)', () => {
  const alt = altitudesTuile(tuile(8, (x) => 10 * x).donnees);
  proche(pentesDegres(alt, 8, 8, () => 10)[27], 45, 0.05);
  proche(pentesDegres(alt, 8, 8, () => 20)[27], Math.atan(0.5) * 180 / Math.PI, 0.05);
});

Deno.test('couleurs des pentes : classe dont le seuil bas est atteint, opacité en alpha', () => {
  const classes = classesPente(FOND_PENTE.defauts.seuils, FOND_PENTE.defauts.couleurs);
  const pixels = colorierPentes(Float32Array.from([0, 4.99, 5, 29.9, 30, 44.9, 45, 80], (d) => Math.tan(d * Math.PI / 180) ** 2), classes, 0.5);
  const classe = (k) => classes.findIndex(([, c]) => c === '#' + [...pixels.slice(4 * k, 4 * k + 3)].map((v) => v.toString(16).padStart(2, '0')).join(''));
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(classe), [0, 0, 1, 3, 4, 6, 7, 7]);
  assert.equal(pixels[3], 128);
  const t = tuilePente(tuile(4, () => 300), 12, 1500, classes);   // plan : première classe partout, opaque
  assert.equal(t.length, 64);
  for (let k = 0; k < 16; k++) assert.deepEqual([...t.slice(4 * k, 4 * k + 4)], [0xee, 0xf6, 0xe6, 255]);
});

// Vue 3D : MNT en tuiles terrarium (donnees/mnt.js) et portion visible de la trace (donnees/geo.js). Lancer :
// ~/.deno/bin/deno test tests/js/
import assert from 'node:assert/strict';
import { coinTuile, decoderTerrarium, encoderTerrarium, positionTuile, reliefEssai, tuileEssai } from '../../web/js/donnees/mnt.js';
import { portionEchantillonnee } from '../../web/js/donnees/geo.js';

const proche = (a, b, tolerance = 1e-6) => assert.ok(Math.abs(a - b) <= tolerance, `${a} ≠ ${b}`);

Deno.test('terrarium : codage puis décodage au 1/256 m près, bornes tenues', () => {
  for (const altitude of [0, 1.5, 236.75, 4808.3, -12.25, -32768]) {
    proche(decoderTerrarium(...encoderTerrarium(altitude)), altitude, 1 / 256);
  }
  assert.deepEqual(encoderTerrarium(-40000), [0, 0, 0]);
  assert.ok(decoderTerrarium(...encoderTerrarium(1e6)) < 32768);
});

Deno.test('position dans une tuile, cohérente avec le coin de la tuile', () => {
  const t = positionTuile(4.85, 45.75, 12);           // Lyon
  assert.equal(t.z, 12);
  assert.ok(t.u >= 0 && t.u < 1 && t.v >= 0 && t.v < 1);
  const [lng, lat] = coinTuile(12, t.x + t.u, t.y + t.v);
  proche(lng, 4.85, 1e-9);
  proche(lat, 45.75, 1e-9);
  assert.deepEqual(positionTuile(-180, 89.9, 3), { ...positionTuile(-180, 89.9, 3), x: 0, y: 0 });   // pôle borné à la grille
  assert.equal(positionTuile(180, -89.9, 3).x, 7);
});

Deno.test('tuile d’essai : chaque pixel porte le relief d’essai de son centre', () => {
  const taille = 8, tuile = tuileEssai(10, 525, 365, taille);
  assert.equal(tuile.donnees.length, taille * taille * 4);
  for (const [px, py] of [[0, 0], [3, 5], [7, 7]]) {
    const k = (py * taille + px) * 4, d = tuile.donnees;
    const [lng, lat] = coinTuile(10, 525 + (px + 0.5) / taille, 365 + (py + 0.5) / taille);
    proche(decoderTerrarium(d[k], d[k + 1], d[k + 2]), reliefEssai(lng, lat), 1 / 256);
    assert.equal(d[k + 3], 255);
  }
});

Deno.test('portion visible : bornes exactes, au plus `maximum` points essayés hors affinage', () => {
  const indices = Array.from({ length: 10000 }, (_, k) => 2 * k + 1);          // points valides : impairs (les pairs sont sans position)
  const essayes = new Set();
  const vue = (a, b) => (i) => { essayes.add(i); return i >= a && i <= b; };
  assert.deepEqual(portionEchantillonnee(indices, vue(4001, 12345), 250), [4001, 12345]);
  assert.ok(essayes.size <= 250 + 2 * 40, `${essayes.size} points essayés`);
  assert.deepEqual(portionEchantillonnee(indices, vue(0, 1e9)), [1, 19999]);  // tout visible : premier et dernier
  assert.equal(portionEchantillonnee(indices, () => false), null);
  assert.equal(portionEchantillonnee([], () => true), null);
  assert.deepEqual(portionEchantillonnee([7], () => true), [7, 7]);
  assert.deepEqual(portionEchantillonnee([1, 2, 3], (i) => i === 2), [2, 2]);  // moins de points que le maximum : tous essayés
});

// Fonds Relief et Pente : peintures, classes, libellés, couleurs réparties et classes dans l'adresse des tuiles (donnees/style-relief.js).
import assert from 'node:assert/strict';
import {
  classesPente, coderClasses, couleursReparties, couleurTranslucide, decoderClasses, libellesAltitude, libellesPente, peintureAltitude,
  peintureOmbrage, verifierClasses,
} from '../../web/js/donnees/style-relief.js';
import { FOND_PENTE, FOND_RELIEF, MER, TEINTES_RELIEF } from '../../web/js/config/relief.js';

const { seuils: seuilsPente, couleurs: couleursPente } = FOND_PENTE.defauts;
const { seuils: seuilsAltitude, couleurs: couleursAltitude } = FOND_RELIEF.defauts;

Deno.test('configuration : valeurs par défaut cohérentes, teintes valides', () => {
  assert.equal(couleursPente.length, seuilsPente.length + 1);
  assert.equal(couleursAltitude.length, seuilsAltitude.length);
  assert.equal(TEINTES_RELIEF.length, 16);
  TEINTES_RELIEF.forEach(([t]) => couleurTranslucide(t, 1));
});

Deno.test('pente : classes, libellés, contrôles', () => {
  assert.deepEqual(classesPente([5, 10], ['#000000', '#111111', '#222222']), [[0, '#000000'], [5, '#111111'], [10, '#222222']]);
  assert.throws(() => classesPente([5, 10], ['#000000', '#111111']));                 // une couleur manque
  assert.deepEqual(libellesPente(seuilsPente), ['< 5°', '5-10°', '10-20°', '20-30°', '30-35°', '35-40°', '40-45°', '> 45°']);
  assert.deepEqual(libellesPente([2.5]), ['< 2,5°', '> 2,5°']);
  assert.throws(() => verifierClasses([[5, '#ffffff'], [10, '#000000']]));          // ne part pas de 0°
  assert.throws(() => verifierClasses([[0, '#ffffff'], [0, '#000000']]));           // seuils non croissants
});

Deno.test('altitude : la mer en bleus fixes, puis la terre ; un seuil à 0 m posé juste au-dessus', () => {
  const peinture = peintureAltitude(seuilsAltitude, couleursAltitude)['color-relief-color'];
  assert.deepEqual(peinture.slice(0, 3), ['interpolate', ['linear'], ['elevation']]);
  assert.deepEqual(peinture.slice(3, 3 + 2 * MER.length), MER.flat());
  assert.deepEqual(peinture.slice(3 + 2 * MER.length, 3 + 2 * MER.length + 4), [0.5, '#5e9e55', 200, '#8dbb6a']);
  assert.equal(peintureAltitude([0, 0.4], ['#000000', '#ffffff'])['color-relief-color'][11], 0.2);   // reste sous le seuil suivant
  assert.equal(peintureAltitude([100, 900], ['#000000', '#ffffff'])['color-relief-color'][11], 100);
  assert.deepEqual(libellesAltitude([0, 1500.5]), ['0 m', '1500,5 m']);
  assert.throws(() => peintureAltitude([0, 200], ['#000000']));
});

Deno.test('ombrage : opacité de l’ombre, lumière et accent en proportion', () => {
  const p = peintureOmbrage(0.55);
  assert.equal(p['hillshade-shadow-color'], 'rgba(31, 43, 37, 0.55)');
  assert.equal(p['hillshade-highlight-color'], 'rgba(255, 255, 255, 0.352)');
  assert.equal(p['hillshade-accent-color'], 'rgba(31, 43, 37, 0.149)');
  assert.equal(peintureOmbrage(0)['hillshade-shadow-color'], 'rgba(31, 43, 37, 0)');
  assert.throws(() => peintureOmbrage(1.5));
  assert.throws(() => couleurTranslucide('#fff', 1));
});

Deno.test('couleurs réparties : mêmes couleurs au même nombre, extrémités gardées, interpolation entre deux', () => {
  assert.deepEqual(couleursReparties(couleursPente, 8), couleursPente);
  assert.deepEqual(couleursReparties(['#000000', '#ffffff'], 3), ['#000000', '#808080', '#ffffff']);
  const quatre = couleursReparties(couleursPente, 4);
  assert.equal(quatre.length, 4);
  assert.equal(quatre[0], couleursPente[0]);
  assert.equal(quatre[3], couleursPente[7]);
  assert.deepEqual(couleursReparties(couleursPente, 1), [couleursPente[0]]);
});

Deno.test('classes dans l’adresse des tuiles : aller-retour exact', () => {
  const classes = classesPente([2.5, 30], ['#eef6e6', '#ffd92f', '#8e44ad']);
  assert.equal(coderClasses(classes), '0-eef6e6_2.5-ffd92f_30-8e44ad');
  assert.deepEqual(decoderClasses(coderClasses(classes)), classes);
  assert.throws(() => decoderClasses('5-ffffff_10-000000'));
});

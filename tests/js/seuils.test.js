// Seuils saisis dans un champ (donnees/seuils.js) : coloration par paliers, fonds Relief et Pente.
import assert from 'node:assert/strict';
import { lireSeuils } from '../../web/js/donnees/seuils.js';

Deno.test('seuils : séparateurs, décimales, ordre croissant, nombre', () => {
  assert.deepEqual(lireSeuils('0, 2.5;5  10'), [0, 2.5, 5, 10]);
  assert.deepEqual(lireSeuils('-3, 4'), [-3, 4]);
  assert.throws(() => lireSeuils('5, 5'), /de 1 à 12 nombres croissants, séparés/);
  assert.throws(() => lireSeuils('5, a'));
  assert.throws(() => lireSeuils(','));
  assert.throws(() => lireSeuils('Infinity'));
  assert.throws(() => lireSeuils(Array.from({ length: 13 }, (_, k) => k).join(',')));
});

Deno.test('seuils : bornes incluses ou exclues, nombre minimum', () => {
  const pente = { min: 0, max: 90, exclus: true };
  assert.deepEqual(lireSeuils('0.5, 89.9', pente), [0.5, 89.9]);
  assert.throws(() => lireSeuils('0, 10', pente), /strictement entre 0 et 90/);
  assert.throws(() => lireSeuils('10, 90', pente));
  const altitude = { min: 0, max: 9000, nombreMin: 2 };
  assert.deepEqual(lireSeuils('0, 9000', altitude), [0, 9000]);
  assert.throws(() => lireSeuils('500', altitude), /de 2 à 12/);
  assert.throws(() => lireSeuils('-1, 500', altitude));
});

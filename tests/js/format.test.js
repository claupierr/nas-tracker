// Mise en forme (noyau/format.js) : dates des activités, à l'heure du lieu, sans conversion de fuseau.
import assert from 'node:assert/strict';
import { dateAbregee } from '../../web/js/noyau/format.js';

Deno.test('date abrégée : jour et année sur 2 chiffres, mois abrégé, heure du lieu gardée', () => {
  assert.equal(dateAbregee('2026-12-07T23:59:00'), '07 déc. 26');
  assert.equal(dateAbregee('2025-07-01T00:10:00.000'), '01 juil. 25');
  assert.equal(dateAbregee('2024-05-31T12:00:00'), '31 mai 24');
});

// Données de la heatmap (donnees/passages.js) : empaquetage des traces, activités visibles, épaisseur, palette, traces d'essai ;
// polylignes et niveaux de détail (donnees/polyline.js).
import assert from 'node:assert/strict';
import { CENTILE_ROUGE, dureeCourse, empaqueter, epaisseurPourZoom, nmaxCentile, NMAX, POINT, positionsA, tablePalette, tableVisibles,
  tetesProches, tracesEssai } from '../../web/js/donnees/passages.js';
import { compterPoints, decoder, encoder, niveauPourZoom } from '../../web/js/donnees/polyline.js';

const proche = (a, b, ecart = 1e-9) => assert.ok(Math.abs(a - b) < ecart, `${a} ≠ ${b}`);

Deno.test('polyligne : encodage relu à l’identique, points comptés sans décoder', () => {
  const points = [[4.85, 45.75], [4.85123, 45.74987], [-0.5, 51.5]];
  const texte = encoder(points);
  assert.deepEqual(decoder(texte), [points]);
  assert.equal(compterPoints(`${texte} ${encoder(points.slice(0, 2))}`), 5);
});

Deno.test('empaquetage : amorce, rang et début de morceau, temps à 0, étendue de chaque activité, origine précise', () => {
  const a = [[4.85, 45.75], [4.851, 45.751], [4.852, 45.75]];
  const b = [[4.9, 45.8], [4.901, 45.8]];
  const rangDe = new Map([[7, 3], [9, 0]]);
  const paquet = empaqueter({ 7: `${encoder(a)} ${encoder(b)}`, 9: encoder(b), 11: encoder(b), 12: '' }, rangDe);
  assert.equal(paquet.nombre, 2 + 7);  // 2 points d'amorce ; l'activité 11, sans rang, est ignorée
  assert.deepEqual(paquet.activites, [{ id: 7, debut: 2, fin: 7 }, { id: 9, debut: 7, fin: 9 }]);
  const colonne = (k) => Array.from({ length: paquet.nombre }, (_, i) => paquet.points[i * POINT + k]);
  assert.deepEqual(colonne(3), [1, 1, 7, 6, 6, 7, 6, 1, 0]);  // 2 × rang + 1 au début de chaque morceau
  assert.deepEqual(colonne(2), Array(9).fill(0));              // temps : en attendant series.temps
  // origine : médiane des départs ; Mercator relatif à l'origine, à reconstituer au millionième de degré près
  const [ox, oy] = paquet.origine;
  const premier = 2 * POINT;
  proche(ox + paquet.points[premier], (4.85 + 180) / 360, 1e-9);
  proche(paquet.points[premier + POINT] - paquet.points[premier], 0.001 / 360, 1e-11);
  assert.ok(paquet.points[premier + POINT + 1] < paquet.points[premier + 1]);  // vers le nord : y diminue
  proche(oy, 0.5 - Math.log(Math.tan(Math.PI / 4 + (45.75 * Math.PI) / 360)) / (2 * Math.PI), 1e-12);  // 2 départs : le 2e trié
});

Deno.test('course : temps de chaque point, têtes à l’instant t (interpolées, figées dans un saut, arrivées), durée', () => {
  const a = [[4.85, 45.75], [4.852, 45.75], [4.854, 45.75]];
  const b = [[4.86, 45.76], [4.86, 45.762]];
  const temps = { 7: [0, 10, 20, 100, 110], 9: [0, 5] };
  const paquet = empaqueter({ 7: `${encoder(a)} ${encoder(b)}`, 9: encoder(b) }, new Map([[7, 0], [9, 1]]), (id) => temps[id]);
  const colonne = Array.from({ length: paquet.nombre }, (_, i) => paquet.points[i * POINT + 2]);
  assert.deepEqual(colonne, [0, 0, 0, 10, 20, 100, 110, 0, 5]);
  assert.equal(dureeCourse(paquet), 110);
  const [ox, oy] = paquet.origine;
  const position = (sortie, k) => [sortie[k * 3] + ox, sortie[k * 3 + 1] + oy, sortie[k * 3 + 2]];
  const x = (lng) => (lng + 180) / 360;
  const sortie = new Float32Array(6);
  assert.equal(positionsA(paquet, 0, sortie), 0);
  proche(position(sortie, 0)[0], x(4.85), 1e-9);
  assert.equal(positionsA(paquet, 15, sortie), 1);                      // 9 arrivée à 5 s
  proche(position(sortie, 0)[0], x(4.853), 1e-9);                        // 7 à mi-chemin du 2e segment
  assert.deepEqual(position(sortie, 1)[2], 1);
  positionsA(paquet, 60, sortie);                                         // dans le saut : au dernier point avant lui
  proche(position(sortie, 0)[0], x(4.854), 1e-9);
  assert.equal(position(sortie, 0)[2], 0);
  assert.equal(positionsA(paquet, 500, sortie), 2);
  proche(position(sortie, 0)[0], x(4.86), 1e-9);
  assert.throws(() => empaqueter({ 9: encoder(b) }, new Map([[9, 0]]), () => [0]), /1 temps pour 2 points/);
});

Deno.test('têtes sous le pointeur : dans le rayon en pixels, de la plus proche à la plus lointaine', () => {
  const tetes = new Float32Array([0, 0, 0, 3e-6, 0, 1, 1e-6, 1e-6, 0, 1e-4, 0, 0]);
  const echelle = 2e6;  // pixels par unité Mercator : 1e-6 = 2 px
  assert.deepEqual(tetesProches(tetes, 2.9e-6, 0, 7, echelle), [1, 2, 0]);  // 0,2 px, 4,3 px et 5,8 px ; la 4e à 194 px
  assert.deepEqual(tetesProches(tetes, 0, 0, 3, echelle), [0, 2]);
  assert.deepEqual(tetesProches(tetes, 0.5, 0.5, 7, echelle), []);
  assert.deepEqual(tetesProches(new Float32Array(0), 0, 0, 7, echelle), []);
});

Deno.test('activités visibles : une case par rang, lignes de 1024', () => {
  const { donnees, largeur, hauteur } = tableVisibles([0, 5, 1030], 1500);
  assert.deepEqual([largeur, hauteur], [1024, 2]);
  assert.deepEqual([donnees[0], donnees[1], donnees[5], donnees[1030]], [255, 0, 255, 255]);
  assert.equal(tableVisibles([], 0).hauteur, 1);
});

Deno.test('épaisseur et niveau de détail selon le zoom', () => {
  assert.deepEqual([3, 5, 10, 15, 18].map((z) => epaisseurPourZoom(z)), [2, 2, 3.5, 5, 5]);
  assert.equal(epaisseurPourZoom(15, 2), 10);
  assert.deepEqual([5, 9, 11.9, 12, 14, 18].map(niveauPourZoom), [0, 1, 1, 2, 3, 3]);
});

Deno.test('palette : 0 transparent, 1 bleu, nmax et au-delà rouge, JET de mesures.js', () => {
  const table = tablePalette(30);
  const couleur = (n) => Array.from(table.subarray(n * 4, n * 4 + 4));
  assert.deepEqual(couleur(0), [0, 0, 0, 0]);
  assert.deepEqual(couleur(1), [0, 0, 128, 255]);
  assert.deepEqual(couleur(30), [128, 0, 0, 255]);
  assert.deepEqual(couleur(255), [128, 0, 0, 255]);
  assert.deepEqual(Array.from(tablePalette(2).subarray(8, 12)), [128, 0, 0, 255]);  // plus petit rouge possible : 2
});

Deno.test('rouge au centile des pixels comptés (98e par défaut, 0 ignoré), au moins NMAX.min', () => {
  const comptes = (...paires) => Uint8Array.from(paires.flatMap(([n, fois]) => Array(fois).fill(n)));
  assert.deepEqual([CENTILE_ROUGE, NMAX.min], [0.98, 10]);
  assert.equal(nmaxCentile(comptes([0, 500], [12, 49], [40, 1])), 12);     // 49 sur 50 : 98 % pile (rang 49)
  assert.equal(nmaxCentile(comptes([12, 48], [40, 2])), 40);                // 48 sur 50 : il manque un pixel
  assert.equal(nmaxCentile(comptes([0, 500], [3, 49], [40, 1])), 10);      // centile à 3 : plancher 10
  assert.equal(nmaxCentile(comptes([20, 17], [40, 3]), 1, 0.85), 20);       // 17 sur 20 (rang 17)
  assert.equal(nmaxCentile(comptes([0, 9])), null);                        // rien de compté
  assert.equal(nmaxCentile(comptes([255, 1])), 255);
  // lecture RGBA : un compte tous les 4 octets (les autres canaux ne comptent pas)
  assert.equal(nmaxCentile(Uint8Array.from([70, 99, 99, 255, 70, 99, 99, 255]), 4), 70);
});

Deno.test('traces d’essai : quatre traces, aller-retour symétrique', () => {
  const traces = tracesEssai();
  assert.deepEqual(Object.keys(traces), ['1', '2', '3', '4']);
  const [allerRetour] = decoder(traces[4]);
  assert.deepEqual(allerRetour[0], allerRetour.at(-1));
  assert.equal(allerRetour.length % 2, 1);
});

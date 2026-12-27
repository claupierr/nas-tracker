// Fonds Relief et Pente : peintures MapLibre tirées de la configuration (config/relief.js) et des réglages de l'utilisateur (seuils,
// couleurs, opacité de l'ombrage) ; classes de pente, libellés de la légende, couleurs réparties, classes dans l'adresse des tuiles.
// Module pur, testé par Deno : aucune valeur d'apparence ici, seulement leur mise en forme et leur contrôle. Repris de Cockpit
// (web/js/donnees/style-relief.js).
import { MER, OMBRAGE } from '../config/relief.js';

const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;

const opaciteValide = (o) => typeof o === 'number' && o >= 0 && o <= 1;
const nombre = (v) => String(v).replace('.', ',');

// « #rrggbb » → [r, g, b] entiers de 0 à 255.
export function rvb(couleur) {
  const m = HEX.exec(couleur ?? '');
  if (!m) throw new Error(`Relief : couleur ${couleur} invalide`);
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

const hex = (composantes) => '#' + composantes.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

// « #rrggbb » et une opacité dans [0, 1] → « rgba(r, g, b, a) ».
export function couleurTranslucide(couleur, opacite) {
  if (!opaciteValide(opacite)) throw new Error(`Relief : opacité ${opacite} invalide`);
  return `rgba(${rvb(couleur).join(', ')}, ${Math.round(opacite * 1000) / 1000})`;
}

// Paliers [valeur, couleur] : au moins deux, valeurs strictement croissantes, couleurs « #rrggbb ».
export function verifierPalette(palette) {
  if (!Array.isArray(palette) || palette.length < 2) throw new Error('Relief : deux paliers au moins attendus');
  palette.forEach(([valeur, couleur], i) => {
    if (!Number.isFinite(valeur) || !HEX.test(couleur ?? '')) throw new Error(`Relief : palier ${i} invalide`);
    if (i && valeur <= palette[i - 1][0]) throw new Error(`Relief : valeurs non croissantes au palier ${i}`);
  });
  return palette;
}

// Classes de pente : une palette dont la première classe part de 0°.
export function verifierClasses(classes) {
  verifierPalette(classes);
  if (classes[0][0] !== 0) throw new Error('Relief : la première classe de pente part de 0°');
  return classes;
}

// Seuils et couleurs de la pente → classes [[0, c0], [s1, c1], …] (une couleur de plus que de seuils).
export function classesPente(seuils, couleurs) {
  if (couleurs.length !== seuils.length + 1) throw new Error('Relief : une couleur par classe de pente attendue');
  return verifierClasses(couleurs.map((c, i) => [i ? seuils[i - 1] : 0, c]));
}

// Libellés de la légende : « < 5° », « 5-10° », …, « > 45° » ; altitudes : « 0 m », « 200 m », …
export const libellesPente = (seuils) => [`< ${nombre(seuils[0])}°`,
  ...seuils.slice(0, -1).map((s, i) => `${nombre(s)}-${nombre(seuils[i + 1])}°`), `> ${nombre(seuils.at(-1))}°`];
export const libellesAltitude = (seuils) => seuils.map((s) => `${nombre(s)} m`);

// Couleurs d'altitude : la mer (bleus fixes, ≤ 0 m), puis la terre, une couleur par seuil, en dégradé. Un seuil à 0 m est posé juste
// au-dessus (un demi-mètre au plus) : la mer, à 0 m pile dans les MNT, reste bleue.
export function peintureAltitude(seuils, couleurs) {
  if (couleurs.length !== seuils.length) throw new Error('Relief : une couleur par seuil d’altitude attendue');
  const terre = seuils.map((s, i) => [s === 0 ? Math.min(0.5, seuils[1] / 2) : s, couleurs[i]]);
  return { 'color-relief-color': ['interpolate', ['linear'], ['elevation'], ...verifierPalette([...MER, ...terre]).flat()],
    'color-relief-opacity': 1 };
}

// Couleurs de l'ombrage pour une opacité de l'ombre (0 à 1) : lumière et accent dans leurs proportions.
export function couleursOmbrage(opacite) {
  if (!opaciteValide(opacite)) throw new Error(`Relief : opacité ${opacite} invalide`);
  return {
    'hillshade-shadow-color': couleurTranslucide(OMBRAGE.ombre, opacite),
    'hillshade-highlight-color': couleurTranslucide(OMBRAGE.lumiere.couleur, opacite * OMBRAGE.lumiere.part),
    'hillshade-accent-color': couleurTranslucide(OMBRAGE.accent.couleur, opacite * OMBRAGE.accent.part),
  };
}

export const peintureOmbrage = (opacite) => ({
  'hillshade-exaggeration': OMBRAGE.exageration,
  'hillshade-illumination-direction': OMBRAGE.direction,
  ...couleursOmbrage(opacite),
});

// `n` couleurs réparties le long d'une palette (interpolation RVB entre ses couleurs) : nouvelles classes après un changement du
// nombre de seuils.
export function couleursReparties(couleurs, n) {
  if (n === couleurs.length) return [...couleurs];
  const composantes = couleurs.map(rvb), derniere = couleurs.length - 1;
  return Array.from({ length: n }, (_, k) => {
    const t = n === 1 ? 0 : (k * derniere) / (n - 1), i = Math.min(Math.floor(t), derniere - 1), f = t - i;
    return hex(composantes[i].map((v, c) => v + (composantes[i + 1][c] - v) * f));
  });
}

// Classes de pente dans l'adresse des tuiles (« 0-eef6e6_5-b8dca2_… ») : une adresse par jeu de classes, donc un nouveau calcul
// des tuiles quand elles changent, et le cache de MapLibre pour celles déjà calculées.
export const coderClasses = (classes) => verifierClasses(classes).map(([s, c]) => `${s}-${c.slice(1)}`).join('_');
export const decoderClasses = (texte) => verifierClasses(texte.split('_').map((classe) => {
  const [s, c] = classe.split('-');
  return [Number(s), `#${c}`];
}));

// Couleurs enregistrées si leur nombre convient aux seuils, sinon celles d'origine réparties sur `n` classes.
export const ajusterCouleurs = (couleurs, origine, n) => (couleurs?.length === n ? couleurs : couleursReparties(origine, n));

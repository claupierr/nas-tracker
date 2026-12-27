// Données de la heatmap, sans affichage : traces → points prêts pour la carte graphique, activités visibles, épaisseur, palette et
// son rouge (centile des comptes), traces d'essai.
//
// Un point = 4 nombres (POINT) : x, y en coordonnées Mercator (0 à 1), relatives à une origine commune pour garder la précision
// des float32 ; temps (secondes depuis le départ de la course, 0 hors course : le segment qui finit à ce point n'est dessiné en
// entier qu'une fois l'instant atteint) ; 2 × rang de l'activité + 1 si le point commence un morceau (pas de segment depuis le
// point précédent). Le rang indexe la table des activités visibles (filtres).
// Les points commencent par AMORCE points fictifs (débuts de morceau) : la carte graphique lit pour chaque segment ses deux
// segments précédents (points n à n + 3, segment n + 2 → n + 3) ; il y a donc `nombre - 3` segments à dessiner.
import { jetRgb } from './mesures.js';
import { compterPoints, encoder, parcourirMorceau } from './polyline.js';

export const POINT = 4;
const AMORCE = 2;
export const NMAX = { min: 10, defaut: 30 };  // passages au rouge : au moins 10 (30 avant la première mesure) ; 255 au plus (compte de 8 bits)
export const CENTILE_ROUGE = 0.98;  // rouge au 98e centile des pixels comptés de la vue, s'il dépasse NMAX.min
export const EPAISSEUR = { min: 0.5, max: 3, pas: 0.25, defaut: 1 };  // facteur de l'épaisseur des traits
export const LARGEUR_VISIBLES = 1024;  // table des activités visibles : 1024 rangs par ligne
// Course : minutes de course par minute réelle (1 min = 10 min … 8 h), comme le serveur (stockage/reglages.py)
export const VITESSES_COURSE = [10, 30, 60, 120, 240, 480];
export const RAYON_COURSE = { min: 5, max: 100, pas: 5 };  // distance des traces au point choisi (m) ; 15 par défaut (serveur)

// Épaisseur d'un passage en pixels CSS selon le zoom, comme les traces de l'accueil (plus fines en vue large) : 2 px au zoom 5,
// 5 px au zoom 15, entre les deux en proportion ; multipliée par le facteur réglé.
export function epaisseurPourZoom(zoom, facteur = 1) {
  const t = Math.min(1, Math.max(0, (zoom - 5) / 10));
  return (2 + 3 * t) * facteur;
}

const mercatorX = (lng) => (lng + 180) / 360;
const mercatorY = (lat) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);

function mediane(valeurs) {
  const triees = [...valeurs].sort((a, b) => a - b);
  return triees.length ? triees[triees.length >> 1] : 0.5;
}

// Origine : médiane des départs des activités (Mercator), près du gros des traces ; un seul point décodé par activité.
function origine(polylignes) {
  const xs = [], ys = [];
  for (const texte of polylignes) {
    parcourirMorceau(texte, (lng, lat) => {
      xs.push(mercatorX(lng));
      ys.push(mercatorY(lat));
      return false;
    });
  }
  return [mediane(xs), mediane(ys)];
}

// traces : { id: polyligne } (GET /api/traces ou /api/course) ; rangDe : Map id → rang (activités inconnues ignorées) ;
// tempsDe(id) : temps de chaque point de la polyligne (course), 0 sans lui.
// → { points (Float32Array), nombre, origine [x, y], activites [{ id, debut, fin }] } (indices de points, fin exclue : position de
// chaque activité à un instant donné, `positionsA`).
export function empaqueter(traces, rangDe, tempsDe = null) {
  const entrees = Object.entries(traces).filter(([id, texte]) => texte && rangDe.has(Number(id)));
  const [ox, oy] = origine(entrees.map(([, texte]) => texte));
  const total = AMORCE + entrees.reduce((somme, [, texte]) => somme + compterPoints(texte), 0);
  const points = new Float32Array(total * POINT);
  for (let n = 0; n < AMORCE; n++) points[n * POINT + 3] = 1;
  const activites = [];
  let n = AMORCE;
  for (const [id, texte] of entrees) {
    const debut = n;
    const rang2 = 2 * rangDe.get(Number(id));
    const temps = tempsDe?.(Number(id));
    for (const morceau of texte.split(' ')) {
      let premier = 1;
      parcourirMorceau(morceau, (lng, lat) => {
        const i = n++ * POINT;
        points[i] = mercatorX(lng) - ox;
        points[i + 1] = mercatorY(lat) - oy;
        points[i + 2] = temps ? temps[n - 1 - debut] : 0;
        points[i + 3] = rang2 + premier;
        premier = 0;
      });
    }
    if (temps && temps.length !== n - debut) throw new Error(`course : ${temps.length} temps pour ${n - debut} points (${id})`);
    activites.push({ id: Number(id), debut, fin: n });
  }
  return { points, nombre: n, origine: [ox, oy], activites };
}

// Durée de la course : temps du dernier point de la plus longue.
export function dureeCourse({ points, activites }) {
  return activites.reduce((duree, { fin }) => Math.max(duree, points[(fin - 1) * POINT + 2]), 0);
}

// Position de chaque activité à l'instant t (têtes de la course), dans `sortie` (3 nombres par activité, dans l'ordre de
// `activites`) : x, y (comme les points), 1 si elle est arrivée. Entre deux points, en proportion du temps ; dans un saut (perte
// de signal : nouveau morceau), au dernier point avant lui. → nombre d'arrivées.
export function positionsA({ points, activites }, t, sortie) {
  let arrivees = 0;
  activites.forEach(({ debut, fin }, a) => {
    const temps = (k) => points[k * POINT + 2];
    let bas = debut, haut = fin - 1;  // dernier point atteint : temps(k) ≤ t (le premier, au départ)
    while (bas < haut) {
      const milieu = (bas + haut + 1) >> 1;
      if (temps(milieu) <= t) bas = milieu; else haut = milieu - 1;
    }
    const k = bas, arrivee = k === fin - 1;
    const suivant = arrivee || points[(k + 1) * POINT + 3] % 2 ? k : k + 1;
    const f = suivant === k ? 0 : Math.min(1, Math.max(0, (t - temps(k)) / (temps(suivant) - temps(k))));
    sortie[a * 3] = points[k * POINT] + f * (points[suivant * POINT] - points[k * POINT]);
    sortie[a * 3 + 1] = points[k * POINT + 1] + f * (points[suivant * POINT + 1] - points[k * POINT + 1]);
    sortie[a * 3 + 2] = arrivee ? 1 : 0;
    arrivees += arrivee;
  });
  return arrivees;
}

// Têtes (3 nombres chacune, comme `positionsA`) à `rayon` pixels au plus du point x, y (Mercator relatif à l'origine, comme
// elles) ; echelle : pixels par unité Mercator (taille du monde au zoom actuel). → indices des têtes, de la plus proche à la plus
// lointaine.
export function tetesProches(tetes, x, y, rayon, echelle) {
  const proches = [];
  for (let a = 0; a < tetes.length / 3; a++) {
    const d = Math.hypot(tetes[a * 3] - x, tetes[a * 3 + 1] - y) * echelle;
    if (d <= rayon) proches.push([d, a]);
  }
  return proches.sort((p, q) => p[0] - q[0]).map(([, a]) => a);
}

// Table des activités visibles (texture de 8 bits, LARGEUR_VISIBLES rangs par ligne) : 255 si le rang est visible, 0 sinon.
export function tableVisibles(rangs, nombreRangs) {
  const hauteur = Math.max(1, Math.ceil(nombreRangs / LARGEUR_VISIBLES));
  const donnees = new Uint8Array(LARGEUR_VISIBLES * hauteur);
  for (const rang of rangs) donnees[rang] = 255;
  return { donnees, largeur: LARGEUR_VISIBLES, hauteur };
}

// Passages au rouge : centile des comptes non nuls (rang le plus proche : le plus petit compte atteint par 98 % des pixels comptés),
// au moins NMAX.min. octets : texture de compte relue, un compte tous les `pas` octets (les 0, pixels sans passage ou remplissage
// des lignes, sont ignorés) ; null si rien n'est compté.
export function nmaxCentile(octets, pas = 1, centile = CENTILE_ROUGE) {
  const effectifs = new Uint32Array(256);
  for (let i = 0; i < octets.length; i += pas) effectifs[octets[i]]++;
  effectifs[0] = 0;
  const rang = Math.ceil(effectifs.reduce((a, b) => a + b, 0) * centile - 1e-9);  // 1e-9 : 20 × 0,85 vaut 17,000…04 en flottant
  if (!rang) return null;
  for (let n = 1, cumul = 0; ; n++) {
    cumul += effectifs[n];
    if (cumul >= rang) return Math.max(NMAX.min, n);
  }
}

// Table de 256 couleurs RGBA : compte 0 transparent, n de 1 à nmax en JET du bleu au rouge, au-delà de nmax rouge.
export function tablePalette(nmax) {
  const table = new Uint8Array(256 * 4);
  for (let n = 1; n < 256; n++) {
    table.set([...jetRgb((Math.min(n, nmax) - 1) / (nmax - 1)), 255], n * 4);
  }
  return table;
}

// Traces de synthèse (`heatmap.html?essai=lignes`) autour de `centre`, pour vérifier le comptage : une droite en segments inégaux
// (dont certains plus courts qu'un pixel), une diagonale, un arc, un aller-retour. Chacune vaut 1 sur toute sa largeur et sa
// longueur, sauf l'aller-retour (2, et 1 autour du demi-tour). Vue conseillée : `VUE_ESSAI`.
export const VUE_ESSAI = { center: [4.85, 45.75], zoom: 14 };
export function tracesEssai([lng, lat] = VUE_ESSAI.center) {
  const segmentsInegaux = (a, b, nombre) => Array.from({ length: nombre + 1 }, (_, k) => {
    const t = (k + 0.37 * Math.sin(k * 1.7) * (k > 0 && k < nombre)) / nombre;  // pas irréguliers, extrémités fixes
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  });
  const droite = segmentsInegaux([lng - 0.02, lat + 0.008], [lng + 0.02, lat + 0.0083], 400);
  const diagonale = segmentsInegaux([lng - 0.02, lat - 0.002], [lng - 0.004, lat + 0.006], 300);
  const arc = Array.from({ length: 241 }, (_, k) => {
    const a = (k / 240) * 1.5 * Math.PI;
    return [lng + 0.01 + 0.006 * Math.cos(a), lat - 0.001 + 0.004 * Math.sin(a)];
  });
  const aller = segmentsInegaux([lng - 0.015, lat - 0.007], [lng + 0.015, lat - 0.0055], 250);
  return {
    1: encoder(droite),
    2: encoder(diagonale),
    3: encoder(arc),
    4: encoder([...aller, ...aller.slice(0, -1).reverse()]),
  };
}

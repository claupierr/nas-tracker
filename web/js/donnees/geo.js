// Géométrie de la vue d'une carte (rotation comprise) : emprise englobante et quadrilatère réellement visible.
export const ECART_MAX_M = 500;
// Lien Google Maps vers la vue Street View la plus proche d'un point.
export const STREET_VIEW = (lat, lng) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}`;

// Point [lng, lat] dans un polygone quelconque (anneau de sommets [lng, lat]) : règle pair-impair.
export function dansPolygone([x, y], anneau) {
  let dedans = false;
  for (let i = 0, j = anneau.length - 1; i < anneau.length; j = i++) {
    const [xi, yi] = anneau[i], [xj, yj] = anneau[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}

export const coupe = (e, v) => e[0] <= v[2] && e[2] >= v[0] && e[1] <= v[3] && e[3] >= v[1];

// Vue : quadrilatère des quatre coins de l'écran en [lng, lat], et son emprise englobante.
export function vueCarte(carte) {
  const toile = carte.getCanvas();
  const l = toile.clientWidth, h = toile.clientHeight;
  const quad = [[0, 0], [l, 0], [l, h], [0, h]].map((p) => carte.unproject(p).toArray());
  const lngs = quad.map((p) => p[0]), lats = quad.map((p) => p[1]);
  return { quad, emprise: [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)] };
}

const aire = (poly) => poly.reduce((s, p, i) => {
  const q = poly[(i + 1) % poly.length];
  return s + p[0] * q[1] - q[0] * p[1];
}, 0);

// Le segment touche-t-il le polygone convexe ? (découpage de Cyrus-Beck)
function segmentCoupe(x0, y0, x1, y1, poly) {
  const sens = aire(poly) > 0 ? 1 : -1;
  let t0 = 0, t1 = 1;
  const dx = x1 - x0, dy = y1 - y0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const nx = -(b[1] - a[1]) * sens, ny = (b[0] - a[0]) * sens; // normale intérieure
    const num = nx * (x0 - a[0]) + ny * (y0 - a[1]);
    const den = nx * dx + ny * dy;
    if (den === 0) {
      if (num < 0) return false;
    } else {
      const t = -num / den;
      if (den > 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
      if (t0 > t1) return false;
    }
  }
  return true;
}

export const pointDans = (p, poly) => segmentCoupe(p[0], p[1], p[0], p[1], poly);

// Une trace (morceaux de [lng, lat]) touche-t-elle la vue ?
export function traverse(morceaux, vue) {
  for (const points of morceaux) {
    if (points.length === 1 && pointDans(points[0], vue.quad)) return true;
    for (let i = 1; i < points.length; i++) {
      if (segmentCoupe(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1], vue.quad)) return true;
    }
  }
  return false;
}

export const contient = (vue, e) => [[e[0], e[1]], [e[2], e[1]], [e[2], e[3]], [e[0], e[3]]]
  .every((p) => pointDans(p, vue.quad));

// Distance approchée entre deux points [lat, lng] proches, en mètres.
export function distanceM(a, b) {
  const k = Math.cos(((a[0] + b[0]) / 2) * Math.PI / 180);
  const dx = (b[1] - a[1]) * k, dy = b[0] - a[0];
  return Math.hypot(dx, dy) * 111195;
}

// Premier et dernier des `indices` (croissants) dont le point est visible, selon le prédicat `visible(i)` ; null si aucun.
// Sert à la vue 3D, où déprojeter les coins de l'écran ne vaut plus (carte inclinée : le haut peut montrer le ciel) et où chaque
// projection coûte (MapLibre y cherche l'altitude du relief) : au plus `maximum` points essayés, puis chaque borne affinée point par
// point entre l'échantillon retenu et le précédent. Un passage visible plus court que l'écart entre deux échantillons peut échapper.
export function portionEchantillonnee(indices, visible, maximum = 250) {
  if (!indices.length) return null;
  const pas = Math.max(1, Math.ceil(indices.length / maximum));
  const echantillons = [];
  for (let k = 0; k < indices.length; k += pas) echantillons.push(k);
  if (echantillons.at(-1) !== indices.length - 1) echantillons.push(indices.length - 1);
  const vus = echantillons.filter((k) => visible(indices[k]));
  if (!vus.length) return null;
  let debut = vus[0], fin = vus.at(-1);
  for (let k = Math.max(0, debut - pas + 1); k < debut; k++) if (visible(indices[k])) { debut = k; break; }
  for (let k = Math.min(indices.length - 1, fin + pas - 1); k > fin; k--) if (visible(indices[k])) { fin = k; break; }
  return [indices[debut], indices[fin]];
}

// Polyligne encodée (format Google, 1e-5 degré) → morceaux de coordonnées [longitude, latitude].
// Les morceaux sont séparés par une espace (coupure de la trace au-delà de 500 m, côté serveur).

// Niveaux de détail des traces (serveur : tolérances 100 m, 12 m, 3 m, puis tous les points), choisis selon le zoom de la carte :
// zooms de passage aux niveaux 1, 2 et 3. Communs à Traces et à la heatmap.
const SEUILS_NIVEAUX = [9, 12, 14];
export const niveauPourZoom = (zoom) => SEUILS_NIVEAUX.filter((seuil) => zoom >= seuil).length;

// Parcourt les points d'un morceau sans rien allouer : auPoint(longitude, latitude) pour chacun ; s'arrête s'il renvoie false.
export function parcourirMorceau(texte, auPoint) {
  let index = 0, lat = 0, lng = 0;
  while (index < texte.length) {
    for (let axe = 0; axe < 2; axe++) {
      let decalage = 0, resultat = 0, octet;
      do {
        octet = texte.charCodeAt(index++) - 63;
        resultat |= (octet & 0x1f) << decalage;
        decalage += 5;
      } while (octet >= 0x20);
      const ecart = resultat & 1 ? ~(resultat >> 1) : resultat >> 1;
      if (axe === 0) lat += ecart; else lng += ecart;
    }
    if (auPoint(lng / 1e5, lat / 1e5) === false) return;
  }
}

// Nombre de points d'une polyligne (morceaux compris), sans la décoder : chaque valeur finit par un caractère < 0x20 + 63.
export function compterPoints(texte) {
  let fins = 0;
  for (let i = 0; i < texte.length; i++) if (texte.charCodeAt(i) - 63 < 0x20 && texte.charCodeAt(i) !== 32) fins++;
  return fins / 2;
}

function decoderMorceau(texte) {
  const points = [];
  parcourirMorceau(texte, (lng, lat) => points.push([lng, lat]));
  return points;
}

export const decoder = (texte) => texte.split(' ').map(decoderMorceau);

// Points [longitude, latitude] → polyligne encodée (traces de synthèse : mode d'essai de la heatmap, tests).
export function encoder(points) {
  let texte = '', precedentLat = 0, precedentLng = 0;
  for (const [lng, lat] of points) {
    const ilat = Math.round(lat * 1e5), ilng = Math.round(lng * 1e5);
    for (const ecart of [ilat - precedentLat, ilng - precedentLng]) {
      let valeur = ecart < 0 ? ~(ecart << 1) : ecart << 1;
      while (valeur >= 0x20) {
        texte += String.fromCharCode((0x20 | (valeur & 0x1f)) + 63);
        valeur >>= 5;
      }
      texte += String.fromCharCode(valeur + 63);
    }
    precedentLat = ilat;
    precedentLng = ilng;
  }
  return texte;
}

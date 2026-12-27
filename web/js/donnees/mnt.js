// Modèle numérique de terrain (MNT) en tuiles « terrarium » : position → tuile, codage, relief d'essai. Module pur, testé par Deno.
// Repris de Cockpit (web/js/donnees/mnt.js), sans l'échantillonnage sous la trace : ici, la trace est plaquée sur le relief.

// Terrarium : altitude (m) = R × 256 + G + B / 256 − 32 768.
export const decoderTerrarium = (r, g, b) => r * 256 + g + b / 256 - 32768;

export function encoderTerrarium(altitude) {
  const v = Math.max(0, Math.min(65535.996, altitude + 32768));
  const r = Math.floor(v / 256), g = Math.floor(v) % 256, b = Math.floor((v - Math.floor(v)) * 256);
  return [r, g, b];
}

// Position (degrés) → tuile Web Mercator au zoom z : numéro entier (x, y) et position fractionnaire dans la tuile (u, v dans [0, 1[).
export function positionTuile(lng, lat, z) {
  const n = 2 ** z;
  const fx = ((lng + 180) / 360) * n;
  const phi = (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180;
  const fy = ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * n;
  const x = Math.min(n - 1, Math.max(0, Math.floor(fx))), y = Math.min(n - 1, Math.max(0, Math.floor(fy)));
  return { z, x, y, u: fx - x, v: fy - y };
}

// Coin nord-ouest d'une tuile, [lng, lat] en degrés (positions fractionnaires admises : centre d'un pixel).
export function coinTuile(z, x, y) {
  const n = 2 ** z;
  return [(x / n) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI];
}

// Relief d'essai (tests sans Internet, `?mnt=essai`) : collines de 0 à ≈ 800 m partout.
export const reliefEssai = (lng, lat) => Math.max(0, 300 + 250 * (Math.sin(lng * 60) + Math.cos(lat * 60)));

// Tuile terrarium du relief d'essai { largeur, hauteur, donnees (RGBA) } : chaque pixel prend l'altitude de son centre.
export function tuileEssai(z, x, y, taille = 256) {
  const donnees = new Uint8ClampedArray(taille * taille * 4);
  for (let py = 0; py < taille; py++) {
    for (let px = 0; px < taille; px++) {
      const [lng, lat] = coinTuile(z, x + (px + 0.5) / taille, y + (py + 0.5) / taille);
      donnees.set([...encoderTerrarium(reliefEssai(lng, lat)), 255], (py * taille + px) * 4);
    }
  }
  return { largeur: taille, hauteur: taille, donnees };
}

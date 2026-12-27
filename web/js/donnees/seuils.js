// Seuils saisis dans un champ (« 0, 2.5, 5 ») : coloration de la trace par paliers (pages/activite/coloration.js) et seuils des
// fonds Relief et Pente (rendu/panneau-relief.js). Module pur, testé par Deno.

// Texte → liste de nombres croissants. Virgules, points-virgules ou espaces entre les seuils, point pour les décimales. Bornes
// facultatives (exclues si `exclus`) ; erreur, avec le message à afficher, si la saisie ne convient pas.
export function lireSeuils(texte, { nombreMin = 1, nombreMax = 12, min = -Infinity, max = Infinity, exclus = false } = {}) {
  const nombres = texte.split(/[,;\s]+/).filter(Boolean).map(Number);
  const dedans = (v) => (exclus ? v > min && v < max : v >= min && v <= max);
  if (nombres.length < nombreMin || nombres.length > nombreMax || nombres.some((v) => !Number.isFinite(v) || !dedans(v))
      || nombres.some((v, k) => k && v <= nombres[k - 1])) {
    const bornes = Number.isFinite(min) ? `, ${exclus ? 'strictement ' : ''}entre ${min} et ${max}` : '';
    throw new Error(`Seuils : de ${nombreMin} à ${nombreMax} nombres croissants${bornes}, séparés par des virgules (décimales avec un point)`);
  }
  return nombres;
}

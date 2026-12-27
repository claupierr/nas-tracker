// Index des familles (« Catégories ») : famille de chaque type, « Autres » pour un type non classé.
export function indexerFamilles({ familles, types }) {
  const autres = familles.find((f) => f.autres);
  const parId = new Map(familles.map((f) => [f.id, f]));
  const typeFamille = new Map(types.map((t) => [t.type, t.famille]));
  const familleDe = (type) => typeFamille.get(type) ?? autres.id;
  return { autres, parId, familleDe, couleurDe: (type) => parId.get(familleDe(type)).couleur };
}

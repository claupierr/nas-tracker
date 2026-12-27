// Familles d'activités : picto coloré de chaque famille ; filtre par familles (Traces), une case par famille,
// dépliable vers ses types.
import { el } from '../noyau/dom.js';
import { animerRepli } from '../gestes/repli.js';
import { libelleType, nombre } from '../noyau/format.js';
import { picto } from '../noyau/pictos.js';

// Picto d'une famille, d'après son nom (familles de départ et noms voisins) ; « Autres » : points de
// suspension ; famille créée sous un autre nom : cercle.
const PICTOS_FAMILLES = [[/v[eé]lo|cycl|vtt|bike/, 'velo'], [/natation|nage|swim|piscine/, 'nage'], [/ski|snow|glisse/, 'ski'],
  [/marche|rando|hik|trek|raquette|course|trail|run/, 'marche']];
export function pictoFamille(famille) {
  const nom = famille.nom.toLocaleLowerCase('fr');
  const nomPicto = famille.autres ? 'autres' : PICTOS_FAMILLES.find(([motif]) => motif.test(nom))?.[1] ?? 'famille';
  const svg = picto(nomPicto);
  svg.classList.add('picto-famille');
  return svg;
}

// Cases des types d'une famille (types ayant des activités).
export function casesTypes(liste, typesMasques, desactive, basculer) {
  return el('div', { class: 'types' }, liste.map((t) => el('label', { class: 'type' },
    el('input', { type: 'checkbox', checked: !typesMasques.has(t.type), disabled: desactive,
      onchange: (e) => basculer('types_masques', t.type, e.target.checked) }),
    el('span', {}, `${libelleType(t.type)} `, el('small', {}, nombre(t.nombre))))));
}

// Bascule d'un élément dans une liste de masquage (familles_masquees ou types_masques).
export function basculeur(masques, auChangement) {
  return (cle, valeur, coche) => {
    const ensemble = new Set(masques[cle]);
    if (coche) ensemble.delete(valeur); else ensemble.add(valeur);
    auChangement({ [cle]: [...ensemble] });
  };
}

// masques : { familles_masquees, types_masques } ;
// auChangement reçoit la nouvelle valeur de l'une des deux listes ; deplies : familles dépliées (Set).
export function listeFamilles({ familles, types }, masques, auChangement, deplies, rafraichir) {
  const masquees = new Set(masques.familles_masquees);
  const typesMasques = new Set(masques.types_masques);
  const basculer = basculeur(masques, auChangement);
  return el('ul', { class: 'familles-filtre' }, familles.map((famille) => {
    const liste = types.filter((t) => t.famille === famille.id && t.nombre > 0);
    if (!liste.length) return null;
    const visible = !masquees.has(famille.id);
    const deplie = deplies.has(famille.id);
    return el('li', { style: { '--couleur': famille.couleur } },
      el('div', { class: 'famille' },
        el('label', {},
          el('input', { type: 'checkbox', checked: visible, onchange: (e) => basculer('familles_masquees', famille.id, e.target.checked) }),
          pictoFamille(famille),
          el('span', { class: 'nom' }, famille.nom)),
        el('button', { type: 'button', class: 'deplier', 'aria-expanded': String(deplie),
          'aria-label': `Types de ${famille.nom}`, onclick: (e) => {
            // liste des types : repli animé du bloc qui la contient (repli.js)
            animerRepli(e.currentTarget.closest('.bloc-filtres'), deplie, {
              appliquer: (replie) => { if (replie) deplies.delete(famille.id); else deplies.add(famille.id); rafraichir(); },
            });
          } }, nombre(liste.reduce((s, t) => s + t.nombre, 0)))),
      deplie ? casesTypes(liste, typesMasques, !visible, basculer) : null);
  }));
}

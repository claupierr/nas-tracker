// Roue crantée des fonds Relief et Pente (fond-relief.js) : curseur de l'opacité de l'ombrage, légende (un appui sur une pastille
// propose les teintes), seuils saisis comme ceux des indicateurs, retour aux couleurs d'origine.
import { TEINTES_RELIEF } from '../config/relief.js';
import { lireSeuils } from '../donnees/seuils.js';
import { ajusterCouleurs, couleursReparties } from '../donnees/style-relief.js';
import { el } from '../noyau/dom.js';
import { signaler } from '../noyau/message.js';
import { legendePaliers } from './paliers.js';

const pourcent = (v) => `${Math.round(v * 100)} %`;

// fond : { definition (config/relief.js), libelles(seuils), nombreCouleurs(seuils) }. Le panneau reçoit le réglage du fond et
// { regler(changement, { rendre }), rendre() } (rendu/blocs.js).
export function panneauRelief({ definition, libelles, nombreCouleurs }) {
  const { defauts, unite, bornes } = definition;
  let ouverte = null;      // classe dont la palette est montrée
  return (reglage, { regler, rendre }) => {
    const { seuils, ombrage } = reglage;
    const couleurs = ajusterCouleurs(reglage.couleurs, defauts.couleurs, nombreCouleurs(seuils));
    const sortie = el('output', {}, pourcent(ombrage));
    const appliquer = (e) => {
      e.preventDefault();
      const texte = e.target.elements.seuils.value.trim();
      let nouveaux;
      try {
        nouveaux = texte ? lireSeuils(texte, bornes) : defauts.seuils;
      } catch (erreur) {
        signaler(erreur.message, true);
        return;
      }
      // même nombre de classes : couleurs gardées ; sinon celles d'origine, réparties sur le nouveau nombre
      const n = nombreCouleurs(nouveaux);
      ouverte = null;
      regler({ seuils: nouveaux, couleurs: n === couleurs.length ? couleurs : couleursReparties(defauts.couleurs, n) });
    };
    return [
      el('label', { class: 'curseur' }, el('span', {}, 'Ombrage'),
        el('input', { type: 'range', min: 0, max: 1, step: 0.05, value: ombrage, 'aria-label': 'Opacité de l’ombrage',
          oninput: (e) => {
            const valeur = Number(e.target.value);
            sortie.textContent = pourcent(valeur);
            regler({ ombrage: valeur }, { rendre: false });
          } }),
        sortie),
      legendePaliers({ couleurs, libelles: libelles(seuils), teintes: TEINTES_RELIEF, modifiable: true, ouverte,
        ouvrir: (k) => { ouverte = k; rendre(); },
        choisir: (k, teinte) => {
          const nouvelles = [...couleurs];
          nouvelles[k] = teinte;
          ouverte = null;
          regler({ couleurs: nouvelles });
        } }),
      el('form', { class: 'seuils', onsubmit: appliquer },
        el('label', {}, el('span', {}, `Seuils (${unite})`),
          el('input', { name: 'seuils', value: seuils.join(', '), placeholder: 'vide : par défaut', inputMode: 'text' })),
        el('button', { type: 'submit', class: 'bouton' }, 'Appliquer')),
      el('button', { type: 'button', class: 'bouton discret', onclick: () => {
        ouverte = null;
        regler({ seuils: defauts.seuils, couleurs: defauts.couleurs });
      } }, 'Couleurs d’origine'),
    ];
  };
}

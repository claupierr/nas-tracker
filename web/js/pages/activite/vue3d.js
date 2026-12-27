// Page d'une activité : vue 3D. Bouton 2D / 3D de la carte (sous « Rétablir »), relief et inclinaison, exagération (bouton « x3D »
// du bloc des fonds), portion visible en 3D. La trace reste celle de la 2D (couches `halo`, `trait`, `curseur`) : MapLibre la plaque
// sur le relief, donc elle ne le traverse jamais, quelle que soit l'exagération. La page s'ouvre dans la dernière vue choisie (2D ou
// 3D, réglage `activite.en3d`) ; l'exagération est aussi un réglage du serveur (`activite.exageration`).
import { el } from '../../noyau/dom.js';
import { signaler } from '../../noyau/message.js';
import { picto } from '../../noyau/pictos.js';
import { portionEchantillonnee } from '../../donnees/geo.js';
import { activerRelief, reglerRelief, retirerRelief, sourceMnt } from '../../rendu/relief.js';
import { modifierPage, page, reglagesPage } from './etat.js';

export const EXAGERATION = { min: 1, max: 5, pas: 0.5 };     // mêmes bornes que le serveur (stockage/reglages.py)
const INCLINAISON = 45;                // degrés, au passage en 3D
const INCLINAISON_MAX = 80;
const DUREE_MS = 800;

// État de la vue 3D, exposé à la console et aux tests (pageActivite.vue3d).
// montrer : met le bouton 2D / 3D à jour (posé par ControleVue3D).
const v = page.vue3d = { source: null, preparation: null, panneau: false, numero: 0, indices: null, montrer: () => {} };

const exageration = () => reglagesPage().exageration;

// Une fois par page, au premier passage en 3D : source du relief (Mapterhorn, ou AWS s'il ne répond pas ; choisie une fois par page).
async function preparer() {
  const [o, s, e, n] = page.activite.emprise;
  v.source = await sourceMnt([(o + e) / 2, (s + n) / 2]);                // la même que les fonds Relief et Pente
  v.indices = page.positions.flatMap((p, i) => (p ? [i] : []));     // points qui ont une position (portion visible)
}

// Inclinaison animée, attendue jusqu'à sa fin (ou son interruption par l'utilisateur) ; rien à attendre si la carte y est déjà.
// L'écouteur est posé AVANT le mouvement : sans animation (système qui le demande), il finit tout de suite. Le mouvement ne change
// pas la portion du profil (cadrage programmé).
function incliner(carte, inclinaison) {
  if (Math.abs(carte.getPitch() - inclinaison) < 0.01) return Promise.resolve();
  return new Promise((fin) => {
    carte.once('moveend', fin);
    page.cadrageProgramme = true;
    carte.easeTo({ pitch: inclinaison, duration: DUREE_MS });
  });
}

// Bascule : true si elle a eu lieu (le bouton change alors d'état, et la vue est retenue pour la prochaine visite).
async function basculer3D(actif) {
  const faite = await basculer(actif);
  if (faite && reglagesPage().en3d !== actif) modifierPage({ en3d: actif });
  return faite;
}

async function basculer(actif) {
  const carte = page.carte, numero = ++v.numero;
  if (actif) {
    try {
      v.preparation ??= preparer();
      await v.preparation;
    } catch (erreur) {
      v.preparation = null;
      signaler(`Vue 3D indisponible : ${erreur.message}`, true);
      return false;
    }
    if (numero !== v.numero) return false;          // revenu en 2D pendant la préparation
    page.en3d = true;
    activerRelief(carte, v.source, exageration());
    carte.setMaxPitch(INCLINAISON_MAX);
    page.blocFonds.rendre();
    // Relief chargé AVANT d'incliner : MapLibre ignore les tuiles de relief arrivées pendant une animation, et le survol visait
    // alors jusqu'à 2 km à côté de la trace dessinée (sonde du 01/12/2026, Mapterhorn, AWS et relief d'essai).
    await carte.once('idle');
    if (numero !== v.numero) return false;          // revenu en 2D pendant le chargement
    await incliner(carte, INCLINAISON);
    return true;
  }
  page.en3d = false;
  v.panneau = false;
  page.blocFonds.rendre();
  await incliner(carte, 0);
  if (numero !== v.numero) return true;              // repassé en 3D pendant l'animation
  retirerRelief(carte);
  carte.setMaxPitch(0);
  return true;
}

// Bouton 2D / 3D, sous « Rétablir » : il montre la vue courante (plan en 2D, globe en 3D).
export class ControleVue3D {
  onAdd() {
    const bouton = el('button', { type: 'button' });
    const montrer = () => {
      const titre = page.en3d ? 'Vue 3D (relief) : revenir à la vue 2D' : 'Vue 2D : passer en 3D (relief, inclinaison)';
      bouton.title = titre;
      bouton.setAttribute('aria-label', titre);
      bouton.setAttribute('aria-pressed', String(Boolean(page.en3d)));
      bouton.replaceChildren(picto(page.en3d ? 'planete' : 'carte'));
    };
    bouton.addEventListener('click', async () => {
      await basculer3D(!page.en3d);
      montrer();
    });
    v.montrer = montrer;
    montrer();
    this.conteneur = el('div', { class: 'maplibregl-ctrl maplibregl-ctrl-group cadrage vue-3d' }, bouton);
    return this.conteneur;
  }

  onRemove() {
    this.conteneur.remove();
  }
}

// À l'ouverture de la page (carte chargée, trace posée) : passage en 3D si c'était la dernière vue. En cas d'échec (relief injoignable),
// la carte reste en 2D avec le message habituel, et le réglage n'est pas modifié.
export async function arriverEnVue() {
  if (!reglagesPage().en3d) return;
  if (await basculer(true)) v.montrer();
}

// Premier et dernier point de la trace à l'écran, en 3D (zoom synchronisé carte → profil). Chaque projection coûte environ 1 ms en
// 3D (altitude du relief) : points échantillonnés (donnees/geo.js).
export function portionVisible3D() {
  const carte = page.carte, toile = carte.getCanvas(), l = toile.clientWidth, h = toile.clientHeight;
  return portionEchantillonnee(v.indices, (i) => {
    const { x, y } = carte.project([page.positions[i][1], page.positions[i][0]]);
    return x >= 0 && x <= l && y >= 0 && y <= h;
  });
}

// Supplément du bloc des fonds (rendu/blocs.js) : bouton « x3D » et son curseur, en 3D seulement.
const virgule = (k) => `×${String(k).replace('.', ',')}`;

export const supplementRelief = {
  bouton: (rendre) => (page.en3d ? el('button', { type: 'button', class: 'x3d', title: 'Exagération du relief', 'aria-label': 'Exagération du relief',
    'aria-expanded': String(v.panneau), onclick: () => { v.panneau = !v.panneau; rendre(); } }, 'x3D') : null),
  panneau: () => {
    if (!page.en3d || !v.panneau) return null;
    const sortie = el('output', {}, virgule(exageration()));
    const champ = el('input', { type: 'range', min: EXAGERATION.min, max: EXAGERATION.max, step: EXAGERATION.pas, value: exageration(),
      'aria-label': 'Exagération du relief', oninput: (e) => {
        const k = Number(e.target.value);
        sortie.textContent = virgule(k);
        modifierPage({ exageration: k });
        reglerRelief(page.carte, k);
      } });
    return el('div', { class: 'reglages-fond reglages-relief' },
      el('p', {}, 'Exagération du relief', el('small', {}, 'La trace suit le relief')),
      el('label', { class: 'curseur' }, el('span', {}, 'Facteur'), champ, sortie));
  },
};

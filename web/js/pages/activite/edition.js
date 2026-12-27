// Page d'une activité : zone du crayon (reclassement du type, rognage début / fin).
import { envoyer } from '../../noyau/api.js';
import { cadrerSur } from './carte.js';
import { $, el } from '../../noyau/dom.js';
import { page, reglagesPage } from './etat.js';
import { distance, libelleType } from '../../noyau/format.js';
import { afficherKpi } from './indicateurs.js';
import { signaler } from '../../noyau/message.js';
import { picto } from '../../noyau/pictos.js';

const POINTS_ROGNAGE_MIN = 10;   // comme le serveur (rognage.py)

// --- Reclassement : étiquette interne à tracker, jamais écrasée par un import ------------------------
export function afficherReclassement(familles, types) {
  const a = page.activite;
  const changer = async (type) => {
    try {
      await envoyer('PUT', `/api/activites/${a.id}/type`, { type });
      location.reload();
    } catch (erreur) {
      signaler(erreur.message, true);
    }
  };
  $('a-reclasser').replaceChildren(...[
    el('label', {}, el('span', { class: 'invisible' }, 'Type de l’activité'),
      el('select', { onchange: (e) => changer(e.target.value) }, familles.map((f) => el('optgroup', { label: f.nom },
        types.filter((t) => t.famille === f.id).map((t) => el('option', { value: t.type, selected: t.type === a.type }, libelleType(t.type))))))),
    a.type !== a.type_origine ? el('button', { type: 'button', class: 'bouton discret', onclick: () => changer(null) },
      `Revenir au type d’origine (${libelleType(a.type_origine)})`) : null,
    a.series.temps ? formulaireRognage() : null,
  ].filter(Boolean));
}

// --- Rognage : ne garder que l'intervalle [début, fin] en temps écoulé depuis le départ, irréversible -------
const hms = (secondes) => {
  const t = Math.round(secondes);
  return `${Math.floor(t / 3600)}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

// « h:mm:ss », « m:ss » ou « s » → secondes ; null si le texte n'a pas ce format.
function lireDuree(texte) {
  const t = texte.trim();
  return /^\d+(:[0-5]?\d){0,2}$/.test(t) ? t.split(':').reduce((total, partie) => total * 60 + Number(partie), 0) : null;
}

// Points gardés pour un début et une fin saisis : { i, j } (indices inclus) ou { erreur }.
function bornesRognage(debut, fin) {
  const temps = page.activite.series.temps, n = temps.length;
  if (debut === null || fin === null) return { erreur: 'Format attendu : h:mm:ss (par exemple 0:15:00)' };
  if (fin > temps[n - 1]) return { erreur: `La fin dépasse la durée de l’activité (${hms(temps[n - 1])})` };
  if (debut >= fin) return { erreur: 'Le début doit précéder la fin' };
  const i = temps.findIndex((t) => t >= debut), j = temps.findLastIndex((t) => t <= fin);
  if (j - i + 1 < POINTS_ROGNAGE_MIN) return { erreur: `Il faut garder au moins ${POINTS_ROGNAGE_MIN} points` };
  if (i === 0 && j === n - 1) return { erreur: 'Rien à retirer : ajuster le début ou la fin' };
  return { i, j };
}

async function rogner(debut, fin) {
  try {
    await envoyer('PUT', `/api/activites/${page.activite.id}/rogner`, { debut, fin });
    location.reload();
  } catch (erreur) {
    signaler(erreur.message, true);
  }
}

function formulaireRognage() {
  const temps = page.activite.series.temps, n = temps.length;
  const champ = (libelle, valeur) => el('input', { type: 'text', value: valeur, size: 8, autocomplete: 'off', spellcheck: false,
    'aria-label': `${libelle} à garder (temps écoulé depuis le départ, h:mm:ss)`, oninput: verifier });
  const debut = champ('Début', hms(0)), fin = champ('Fin', hms(temps[n - 1]));
  const info = el('p', { class: 'rognage-info' }, 'Temps écoulé depuis le départ, au format h:mm:ss.');
  const demander = el('button', { type: 'button', class: 'bouton discret', disabled: true, onclick: () => basculer(true) },
    picto('ciseaux'), 'Rogner');
  const saisie = el('div', { class: 'rognage-saisie' },
    el('label', {}, 'Début', debut), el('label', {}, 'Fin', fin), demander);
  const confirmation = el('div', { class: 'rognage-confirmation', hidden: true });
  let choix = null;
  const resume = ({ i, j }) => {
    const km = page.abscisses.distance;
    return [`Garder de ${hms(temps[i])} à ${hms(temps[j])}`,
      [km ? `${distance(km[j] - km[i])} sur ${distance(km[n - 1])}` : null, `${hms(temps[j] - temps[i])} sur ${hms(temps[n - 1])}`]
        .filter(Boolean).join(', ')].join(' : ');
  };
  function verifier() {
    choix = bornesRognage(lireDuree(debut.value), lireDuree(fin.value));
    demander.disabled = Boolean(choix.erreur);
    info.classList.toggle('erreur', Boolean(choix.erreur));
    info.textContent = choix.erreur ?? resume(choix);
    if (choix.erreur) return;
    page.portion = [choix.i, choix.j];   // aperçu : le profil et la carte montrent l'intervalle saisi
    page.profil?.montrerIndices(choix.i, choix.j);
    if (page.carte && reglagesPage().synchro) cadrerSur(choix.i, choix.j);
    afficherKpi();
  }
  function basculer(confirmer) {
    saisie.hidden = confirmer;
    info.hidden = confirmer;
    confirmation.hidden = !confirmer;
    if (!confirmer) return;
    confirmation.replaceChildren(
      el('p', {}, `${resume(choix)} ? Le reste est retiré définitivement, sans retour possible.`),
      el('button', { type: 'button', class: 'bouton', onclick: () => rogner(temps[choix.i], temps[choix.j]) }, 'Confirmer'),
      el('button', { type: 'button', class: 'bouton discret', onclick: () => basculer(false) }, 'Annuler'));
  }
  return el('div', { id: 'a-rognage', class: 'rognage' }, saisie, info, confirmation);
}

// Onglet Application de Paramètres : réglages de fonctionnement du serveur (jadis dans le fichier `.env`), enregistrés dès qu'ils changent.
// Un refus est expliqué, et le champ reprend la valeur en service.
import { envoyer } from '../../noyau/api.js';
import { el } from '../../noyau/dom.js';
import { reglages } from '../../noyau/reglages.js';

const IMPORT_INITIAL = { min: 1, max: 5000 };  // mêmes bornes que serveur/stockage/reglages.py (égalité testée)

export function rendreApplication(panneau, { signaler }) {
  const { import_initial: nombre, fuseau } = reglages.application;
  const appliquer = async (changement) => {
    try {
      Object.assign(reglages, { application: (await envoyer('PATCH', '/api/reglages', { application: { ...reglages.application, ...changement } })).application });
      signaler('Réglage enregistré.');
    } catch (erreur) {
      signaler(`Réglage non enregistré : ${erreur.message}`, true);
    }
    rendreApplication(panneau, { signaler });
  };
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const fuseaux = [...new Set([...Intl.supportedValuesOf('timeZone'), fuseau])].sort();

  panneau.replaceChildren(
    el('p', { class: 'aide' }, 'Chaque changement est enregistré et appliqué aussitôt, sans redémarrage.'),
    el('div', { class: 'formulaire' },
      el('label', {}, el('span', {}, 'Activités lues au tout premier import Garmin'),
        el('input', { id: 'reglage-import-initial', type: 'number', value: nombre, step: 1, required: true, ...IMPORT_INITIAL, onchange: (e) => {
          if (e.target.checkValidity()) appliquer({ import_initial: e.target.valueAsNumber });
          else {
            signaler(`Nombre entier entre ${IMPORT_INITIAL.min} et ${IMPORT_INITIAL.max} attendu`, true);
            e.target.value = reglages.application.import_initial;
          }
        } })),
      el('p', { class: 'note' }, 'Les plus récentes d’abord ; comptez environ une seconde par activité. À régler avant le premier import : '
        + 'les suivants prennent toutes les nouvelles activités, quel que soit ce nombre.'),
      el('label', {}, el('span', {}, 'Fuseau horaire des fichiers GPX'),
        el('select', { id: 'reglage-fuseau', onchange: (e) => appliquer({ fuseau: e.target.value }) },
          fuseaux.map((f) => el('option', { value: f, selected: f === fuseau }, f.replaceAll('_', ' '))))),
      el('p', { class: 'note' }, 'Un GPX est daté en temps universel : ce fuseau donne l’heure locale affichée. Il vaut pour les prochains fichiers importés.'),
      local && local !== fuseau ? el('button', { type: 'button', class: 'bouton', onclick: () => appliquer({ fuseau: local }) },
        `Prendre celui de cet appareil (${local.replaceAll('_', ' ')})`) : null));
}

// Paramètres (page dédiée) : trois onglets, « Données » (modules Garmin, Import GPX, Statistiques), « Catégories »
// (anciennes familles : couleurs, rangement des types, types personnalisés) et « Application » (application.js).
import { envoyer, lire } from '../../noyau/api.js';
import { picto } from '../../noyau/pictos.js';
import { el } from '../../noyau/dom.js';
import { dateCourte, distance, enregistrerLibelles, heure, libelleType, moment, nombre } from '../../noyau/format.js';
import { reglages } from '../../noyau/reglages.js';
import { rendreApplication } from './application.js';

const STATUTS = { ok: 'terminé', quota: 'arrêté par Garmin (trop de requêtes)', erreur: 'en erreur' };
const COULEURS_PROPOSEES = ['#c2255c', '#0b7285', '#e67700', '#5c940d', '#1864ab', '#862e9c'];
const GPX_PAR_ENVOI = 10;

// etat : { familles, import } tenu à jour ici ; lancerImport : démarre l'import Garmin (suivi par l'appelant).
export function preparerParametres(racine, { etat, signaler, lancerImport }) {
  const onglets = [...racine.querySelectorAll('[role="tab"]')];
  const panneaux = Object.fromEntries([...racine.querySelectorAll('[role="tabpanel"]')].map((p) => [p.id, p]));
  let ongletActif = 'p-donnees';
  let messageGarmin = null;

  // Onglet Données : trois modules empilés, chacun avec son titre et son corps (rendus séparément).
  const modules = Object.fromEntries([['garmin', 'Garmin'], ['gpx', 'Import GPX'], ['stats', 'Statistiques']].map(([id, titre]) => {
    const corps = el('div', { class: 'corps-module' });
    return [id, { section: el('section', { class: 'module', 'aria-labelledby': `titre-m-${id}` },
      el('h3', { id: `titre-m-${id}`, class: 'titre-module' }, titre), corps), corps }];
  }));
  panneaux['p-donnees'].replaceChildren(...Object.values(modules).map((m) => m.section));

  function activer(id) {
    ongletActif = id;
    for (const onglet of onglets) {
      const actif = onglet.getAttribute('aria-controls') === id;
      onglet.setAttribute('aria-selected', String(actif));
      onglet.tabIndex = actif ? 0 : -1;
      panneaux[onglet.getAttribute('aria-controls')].hidden = !actif;
    }
    rendre();
  }
  onglets.forEach((onglet, i) => {
    onglet.addEventListener('click', () => activer(onglet.getAttribute('aria-controls')));
    onglet.addEventListener('keydown', (e) => {
      const pas = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!pas) return;
      const suivant = onglets[(i + pas + onglets.length) % onglets.length];
      suivant.focus();
      activer(suivant.getAttribute('aria-controls'));
    });
  });

  async function action(promesse) {
    try {
      const familles = await promesse;
      enregistrerLibelles(familles.types);
      etat.familles = familles;
      rendreCategories();
    } catch (erreur) {
      signaler(erreur.message, true);
      rendreCategories();
    }
  }

  // --- Catégories (familles d'activités) -------------------------------------------------------
  let menu = null;
  function fermerMenu() {
    menu?.remove();
    menu = null;
  }
  document.addEventListener('pointerdown', (e) => { if (menu && !menu.contains(e.target)) fermerMenu(); });
  racine.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu) { e.preventDefault(); fermerMenu(); } });

  function ouvrirMenu(puce, type) {
    fermerMenu();
    menu = el('div', { class: 'menu', role: 'menu' },
      el('p', {}, `Ranger « ${libelleType(type.type)} » dans :`),
      etat.familles.familles.filter((f) => f.id !== type.famille).map((f) => el('button', {
        type: 'button', role: 'menuitem', style: { '--couleur': f.couleur },
        onclick: () => { fermerMenu(); action(envoyer('PUT', `/api/types/${encodeURIComponent(type.type)}`, { famille: f.id })); },
      }, f.nom)),
      type.libelle ? el('button', { type: 'button', role: 'menuitem', class: 'supprimer', onclick: () => {
        fermerMenu();
        action(envoyer('DELETE', `/api/types/${encodeURIComponent(type.type)}`));
      } }, 'Supprimer ce type personnalisé') : null);
    racine.append(menu);
    const r = puce.getBoundingClientRect(), d = racine.getBoundingClientRect();
    menu.style.left = `${Math.min(r.left - d.left, d.width - menu.offsetWidth - 8)}px`;
    menu.style.top = `${r.bottom - d.top + 4}px`;
    menu.querySelector('button')?.focus();
  }

  // Glisser-déposer au pointeur (souris et doigt) ; un simple clic ouvre le menu de rangement.
  function rendreDeplacable(puce, type) {
    puce.addEventListener('click', (e) => { if (e.detail === 0) ouvrirMenu(puce, type); }); // clavier
    puce.addEventListener('pointerdown', (depart) => {
      if (depart.button !== 0) return;
      depart.preventDefault();
      puce.setPointerCapture(depart.pointerId);
      let fantome = null, cible = null;
      const bouger = (e) => {
        if (!fantome) {
          if (Math.hypot(e.clientX - depart.clientX, e.clientY - depart.clientY) < 6) return;
          fantome = puce.cloneNode(true);
          fantome.classList.add('fantome');
          racine.append(fantome);
          puce.classList.add('deplacee');
        }
        fantome.style.translate = `${e.clientX + 8}px ${e.clientY + 8}px`;
        const nouvelle = document.elementFromPoint(e.clientX, e.clientY)?.closest('.carte-famille') ?? null;
        if (nouvelle !== cible) {
          cible?.classList.remove('cible');
          cible = nouvelle;
          cible?.classList.add('cible');
        }
      };
      const finir = (e) => {
        puce.removeEventListener('pointermove', bouger);
        puce.removeEventListener('pointerup', finir);
        puce.removeEventListener('pointercancel', finir);
        puce.classList.remove('deplacee');
        cible?.classList.remove('cible');
        if (!fantome) {
          if (e.type === 'pointerup') ouvrirMenu(puce, type);
          return;
        }
        fantome.remove();
        const famille = Number(cible?.dataset.id);
        if (e.type === 'pointerup' && famille && famille !== type.famille) {
          action(envoyer('PUT', `/api/types/${encodeURIComponent(type.type)}`, { famille }));
        }
      };
      puce.addEventListener('pointermove', bouger);
      puce.addEventListener('pointerup', finir);
      puce.addEventListener('pointercancel', finir);
    });
  }

  function rendreCategories() {
    const { familles, types } = etat.familles;
    const nouvelle = { nom: '', couleur: COULEURS_PROPOSEES[familles.length % COULEURS_PROPOSEES.length] };
    panneaux['p-categories'].replaceChildren(
      el('p', { class: 'aide' }, 'Glisser un type d’une catégorie à l’autre, ou cliquer dessus pour choisir sa catégorie. '
        + 'Un type encore jamais vu rejoint la catégorie qui reçoit les types non classés.'),
      el('div', { class: 'grille-familles' }, familles.map((famille) => {
        const enregistrer = (changement) => action(envoyer('PUT', `/api/familles/${famille.id}`, { ...famille, ...changement }));
        return el('section', { class: 'carte-famille', 'data-id': famille.id, style: { '--couleur': famille.couleur } },
          el('header', {},
            el('input', { type: 'color', value: famille.couleur, 'aria-label': `Couleur de ${famille.nom}`,
              onchange: (e) => enregistrer({ couleur: e.target.value }) }),
            el('input', { type: 'text', value: famille.nom, maxLength: 40, 'aria-label': 'Nom de la catégorie',
              onchange: (e) => enregistrer({ nom: e.target.value }),
              onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); } }),
            famille.autres ? null : el('button', { type: 'button', class: 'icone', 'aria-label': `Supprimer ${famille.nom}`,
              title: 'Supprimer la catégorie', onclick: () => {
                if (confirm(`Supprimer la catégorie « ${famille.nom} » ? Ses types iront dans « ${familles.find((f) => f.autres).nom} ».`)) {
                  action(envoyer('DELETE', `/api/familles/${famille.id}`));
                }
              } }, picto('poubelle'))),
          el('label', { class: 'epaisseur' }, el('span', {}, 'Épaisseur'),
            el('input', { type: 'range', min: 0.5, max: 8, step: 0.5, value: famille.epaisseur,
              'aria-label': `Épaisseur des traces de ${famille.nom}`,
              oninput: (e) => { e.target.nextElementSibling.textContent = String(e.target.value).replace('.', ','); },
              onchange: (e) => enregistrer({ epaisseur: Number(e.target.value) }) }),
            el('output', {}, String(famille.epaisseur).replace('.', ','))),
          famille.autres ? el('p', { class: 'note' }, 'Reçoit les types non classés') : null,
          el('div', { class: 'puces' }, types.filter((t) => t.famille === famille.id).map((type) => {
            const puce = el('button', { type: 'button', class: 'puce', title: type.type },
              libelleType(type.type), el('small', {}, nombre(type.nombre)));
            rendreDeplacable(puce, type);
            return puce;
          })));
      })),
      el('form', { class: 'ajout', onsubmit: (e) => {
        e.preventDefault();
        action(envoyer('POST', '/api/familles', { nom: e.target.elements.nom.value, couleur: e.target.elements.couleur.value }));
      } },
      el('input', { type: 'color', name: 'couleur', value: nouvelle.couleur, 'aria-label': 'Couleur de la nouvelle catégorie' }),
      el('input', { type: 'text', name: 'nom', placeholder: 'Nouvelle catégorie', maxLength: 40, required: true, 'aria-label': 'Nom de la nouvelle catégorie' }),
      el('button', { type: 'submit', class: 'bouton' }, 'Ajouter la catégorie')),
      el('form', { class: 'ajout', onsubmit: (e) => {
        e.preventDefault();
        action(envoyer('POST', '/api/types', { libelle: e.target.elements.libelle.value, famille: Number(e.target.elements.famille.value) }));
      } },
      el('input', { type: 'text', name: 'libelle', placeholder: 'Nouveau type (avion, hélicoptère…)', maxLength: 40, required: true,
        'aria-label': 'Nom du type personnalisé' }),
      el('select', { name: 'famille', 'aria-label': 'Catégorie du type' }, familles.map((f) => el('option', { value: f.id }, f.nom))),
      el('button', { type: 'submit', class: 'bouton' }, 'Ajouter le type')));
  }

  // --- Garmin ----------------------------------------------------------------------------------
  async function rendreGarmin() {
    const panneau = modules.garmin.corps;
    let garmin;
    try {
      garmin = await lire('/api/garmin');
    } catch (erreur) {
      panneau.replaceChildren(el('p', { class: 'alerte' }, erreur.message));
      return;
    }
    const formulaire = () => el('form', { class: 'formulaire', onsubmit: async (e) => {
      e.preventDefault();
      const bouton = e.target.querySelector('button');
      bouton.disabled = true;
      try {
        await envoyer('PUT', '/api/garmin/cle', { cle: e.target.elements.cle.value });
        messageGarmin = 'Clé acceptée par Garmin : l’import des activités est maintenant possible.';
        rendreGarmin();
      } catch (erreur) {
        signaler(erreur.message, true);
        bouton.disabled = false;
      }
    } },
    el('label', {}, el('span', {}, 'Clé API personnelle'),
      el('input', { name: 'cle', type: 'password', autocomplete: 'off', required: true })),
    el('button', { type: 'submit', class: 'bouton principal' }, 'Vérifier et enregistrer la clé'));

    panneau.replaceChildren(...[
      messageGarmin ? el('p', { class: 'annonce', role: 'status' }, messageGarmin) : null,
      el('section', { class: 'bloc', id: 'mise-a-jour' }, miseAJour()),
      garmin.cle ? el('section', { class: 'bloc' }, synchronisation()) : null,
      el('section', { class: 'bloc' }, el('h4', {}, 'Clé API personnelle Garmin Connect'),
        el('p', { class: 'aide' }, 'À créer sur ', el('a', { href: garmin.page_cle, target: '_blank', rel: 'noopener' },
          'la page Personal API Key de Garmin Connect'), ' (expiration conseillée : un an), puis à coller ici. '
          + 'Garmin prévient par courriel une semaine avant l’expiration ; il suffit alors d’en créer une nouvelle. '
          + 'La clé reste sur le serveur.'),
        garmin.cle ? el('p', { class: 'etat ok' }, `Clé enregistrée le ${moment(garmin.enregistree)}`)
          : el('p', { class: 'etat' }, 'Aucune clé enregistrée'),
        garmin.cle ? el('button', { type: 'button', class: 'bouton', onclick: (e) => e.target.replaceWith(formulaire()) },
          'Remplacer la clé') : formulaire()),
    ].filter(Boolean));
    messageGarmin = null;
  }

  function miseAJour() {
    const i = etat.import;
    let detail = i.derniere_reussite ? `Dernière mise à jour : ${moment(i.derniere_reussite.fin)}` : 'Jamais mise à jour';
    if (i.en_cours) {
      if (i.pause_jusqu_a) detail = `Import en pause jusqu’à ${heure(i.pause_jusqu_a)} (Garmin limite les requêtes)`;
      else if (i.etape === 'detail') detail = `Import en cours : détail ${nombre(i.faites)} sur ${nombre(i.total)}`;
      else detail = 'Import en cours : lecture de la liste';
    }
    return [el('h4', {}, 'Mise à jour'), el('p', { class: 'aide' }, detail),
      el('button', { type: 'button', class: 'bouton principal', disabled: i.en_cours, onclick: lancerImport },
        'Importer les nouvelles activités')];
  }

  // Synchronisation complète : repère les activités supprimées chez Garmin ; rien n'est retiré sans
  // validation, et les activités importées depuis des GPX ne sont jamais concernées.
  function synchronisation() {
    const zone = el('div', { class: 'synchronisation' });
    const comparer = async (bouton) => {
      bouton.disabled = true;
      zone.replaceChildren(el('p', { class: 'aide', role: 'status' }, 'Lecture de la liste complète chez Garmin…'));
      try {
        const r = await envoyer('POST', '/api/garmin/comparaison');
        if (!r.absentes.length) {
          zone.replaceChildren(el('p', { class: 'etat ok' },
            `Tout est à jour : les ${nombre(r.tracker)} activités venues de Garmin sont toutes présentes dans Garmin Connect.`));
          return;
        }
        const cases = r.absentes.map((a) => el('input', { type: 'checkbox', checked: true, value: a.id }));
        const formulaire = el('form', { class: 'formulaire', onsubmit: async (e) => {
          e.preventDefault();
          const ids = cases.filter((c) => c.checked).map((c) => Number(c.value));
          if (!ids.length || !confirm(`Retirer définitivement ${nombre(ids.length)} activité(s) de tracker ?`)) return;
          try {
            const { supprimees } = await envoyer('POST', '/api/garmin/suppression', { ids });
            zone.replaceChildren(el('p', { class: 'etat ok' }, `${nombre(supprimees)} activité(s) retirée(s).`));
          } catch (erreur) {
            signaler(erreur.message, true);
          }
        } },
        el('p', { class: 'aide' }, `${nombre(r.absentes.length)} activité(s) de tracker ne sont plus dans Garmin Connect `
          + `(${nombre(r.garmin)} activités chez Garmin, ${nombre(r.tracker)} venues de Garmin dans tracker). `
          + 'Décocher celles à garder :'),
        el('ul', { class: 'liste-absentes' }, r.absentes.map((a, k) => el('li', {}, el('label', {}, cases[k],
          el('span', {}, `${dateCourte(a.debut)} · ${a.nom || 'Sans titre'}`),
          el('small', {}, `${libelleType(a.type)}, ${distance(a.distance)}`))))),
        el('button', { type: 'submit', class: 'bouton principal' }, 'Retirer les activités cochées'));
        zone.replaceChildren(formulaire);
      } catch (erreur) {
        zone.replaceChildren(el('p', { class: 'alerte' }, erreur.message));
      } finally {
        bouton.disabled = false;
      }
    };
    return [el('h4', {}, 'Synchronisation complète'),
      el('p', { class: 'aide' }, 'Compare toutes les activités venues de Garmin à celles de Garmin Connect et repère celles '
        + 'supprimées chez Garmin. La liste s’affiche d’abord : rien n’est retiré sans validation. Les activités importées '
        + 'depuis des fichiers GPX ne sont jamais concernées.'),
      el('button', { type: 'button', class: 'bouton', disabled: etat.import.en_cours, onclick: (e) => comparer(e.currentTarget) },
        'Comparer avec Garmin Connect'),
      zone];
  }

  // --- Import de fichiers GPX ------------------------------------------------------------------
  function rendreGpx() {
    const { familles, types } = etat.familles;
    const suivi = el('p', { class: 'aide', role: 'status' });
    const formulaire = el('form', { class: 'formulaire', onsubmit: async (e) => {
      e.preventDefault();
      const fichiers = [...e.target.elements.fichiers.files];
      const type = e.target.elements.type.value;
      const bouton = e.target.querySelector('button');
      bouton.disabled = true;
      const bilan = { importees: 0, doublons: 0, erreurs: [] };
      try {
        for (let i = 0; i < fichiers.length; i += GPX_PAR_ENVOI) {
          suivi.textContent = `Envoi ${Math.min(i + GPX_PAR_ENVOI, fichiers.length)} sur ${fichiers.length}…`;
          const corps = new FormData();
          corps.append('type', type);
          for (const f of fichiers.slice(i, i + GPX_PAR_ENVOI)) corps.append('fichiers', f);
          const reponse = await fetch('/api/gpx', { method: 'POST', body: corps });
          const resultat = await reponse.json();
          if (!reponse.ok) throw new Error(resultat.detail ?? `Erreur ${reponse.status}`);
          bilan.importees += resultat.importees;
          bilan.doublons += resultat.doublons;
          bilan.erreurs.push(...resultat.erreurs);
        }
      } catch (erreur) {
        signaler(`Import GPX interrompu : ${erreur.message}`, true);
      }
      suivi.replaceChildren(`${nombre(bilan.importees)} importée(s), ${nombre(bilan.doublons)} doublon(s) écarté(s), `
        + `${nombre(bilan.erreurs.length)} fichier(s) illisible(s).`,
      ...bilan.erreurs.slice(0, 20).map((x) => el('small', { class: 'erreur-fichier' }, `${x.fichier} : ${x.message}`)));
      bouton.disabled = false;
    } },
    el('label', {}, el('span', {}, 'Fichiers GPX (sélection multiple)'),
      el('input', { type: 'file', name: 'fichiers', accept: '.gpx,application/gpx+xml', multiple: true, required: true })),
    el('label', {}, el('span', {}, 'Type de toutes les activités du lot'),
      el('select', { name: 'type', required: true }, familles.map((f) => el('optgroup', { label: f.nom },
        types.filter((t) => t.famille === f.id).map((t) => el('option', { value: t.type }, libelleType(t.type))))))),
    el('button', { type: 'submit', class: 'bouton principal' }, 'Importer'));
    modules.gpx.corps.replaceChildren(
      el('p', { class: 'aide' }, 'Pour les activités absentes de Garmin Connect (anciens exports Strava…). Un fichier dont le '
        + 'départ est à moins de 2 minutes d’une activité existante est écarté comme doublon. Le type se corrige ensuite '
        + `activité par activité, sur sa page. Heure locale : fuseau ${reglages.application.fuseau.replaceAll('_', ' ')} (onglet Application).`),
      formulaire, suivi);
  }

  // --- Statistiques ----------------------------------------------------------------------------
  function rendreImports() {
    const i = etat.import;
    if (!i) return;
    const ligne = (terme, ...definition) => [el('dt', {}, terme), el('dd', {}, ...definition)];
    const dernier = i.dernier;
    modules.stats.corps.replaceChildren(el('dl', { class: 'faits' },
      ligne('Activités', nombre(i.activites)),
      ligne('Dernier import', dernier ? `${moment(dernier.fin)}, ${STATUTS[dernier.statut]}` : 'aucun'),
      dernier ? ligne('Résultat', `${nombre(dernier.nouvelles)} nouvelles, ${nombre(dernier.detaillees)} détaillées`) : [],
      i.en_attente ? ligne('En attente de détail', `${nombre(i.en_attente)} activités : la prochaine mise à jour les complétera`) : [],
      i.en_cours ? ligne('En cours', i.pause_jusqu_a ? `pause jusqu’à ${heure(i.pause_jusqu_a)} (Garmin limite les requêtes)`
        : i.etape === 'detail' ? `détail ${nombre(i.faites)} sur ${nombre(i.total)}` : 'lecture de la liste') : [],
      ligne('Dernière erreur', i.derniere_erreur ? `${moment(i.derniere_erreur.fin)} : ${i.derniere_erreur.message}` : 'aucune')));
  }

  function rendre() {
    if (ongletActif === 'p-categories') rendreCategories();
    else if (ongletActif === 'p-application') rendreApplication(panneaux['p-application'], { signaler });
    else {
      rendreGarmin();
      rendreGpx();
      rendreImports();
    }
  }

  activer(ongletActif);

  return {
    majImports() {
      if (ongletActif !== 'p-donnees') return;
      rendreImports();
      document.getElementById('mise-a-jour')?.replaceChildren(...miseAJour());
    },
  };
}


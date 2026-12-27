// Page d'une activité : coloration de la trace par indicateur (dégradé ou paliers) et sa légende.
import { $, el } from '../../noyau/dom.js';
import { modifierPage, page, reglagesPage } from './etat.js';
import { signaler } from '../../noyau/message.js';
import { coloration, TEINTES_PALIERS } from '../../donnees/mesures.js';
import { picto } from '../../noyau/pictos.js';
import { lireSeuils } from '../../donnees/seuils.js';
import { legendePaliers } from '../../rendu/paliers.js';

// Indicateur qui colore la carte : celui des réglages s'il existe pour cette activité ; sinon la vitesse (ou
// le premier disponible) ; « aucune » : couleur unie de la famille.
function indicateurCarte() {
  const demande = reglagesPage().couleur;
  if (demande === 'aucune' || page.valeurs[demande]) return demande;
  return page.valeurs.vitesse ? 'vitesse' : Object.keys(page.valeurs)[0] ?? 'aucune';
}

export function colorer() {
  const r = reglagesPage();
  const cle = indicateurCarte();
  const valeurs = page.traces[cle];
  const def = page.defs[cle];
  const clePaliers = def ? def.palier ?? cle : null;
  const colo = valeurs ? coloration(cle, valeurs, def, r.mode, r.paliers[clePaliers], page.activite.zones_fc,
    r.couleurs_paliers[clePaliers]) : null;
  for (const segment of page.segments) {
    const v = valeurs?.[segment.properties.i];
    segment.properties.c = !colo ? page.couleurFamille : v !== null && v !== undefined ? colo.couleur(v) : '#868e96';
  }
  page.carte.getSource('trace')?.setData({ type: 'FeatureCollection', features: page.segments });
  afficherColoration(cle, def, colo, clePaliers);
}

// Coloration de la carte : deux blocs séparés. Le sélecteur (un picto par indicateur, molette) reste toujours
// visible ; la légende, plus étroite et haute, se masque d'un clic (animation) et revient par un clic sur
// l'icône de l'indicateur actif, ou sur une autre icône (autre symbologie, avec sa légende). Réglages avancés
// (molette) sous la légende, ou sous le sélecteur quand elle est masquée.
function afficherColoration(cle, def, colo, clePaliers) {
  const r = reglagesPage();
  const masquee = r.legende_masquee;
  const choisirIndicateur = (k) => {
    page.paletteOuverte = null;
    if (k === cle) { if (colo) modifierPage({ legende_masquee: !masquee }); }   // indicateur actif : bascule de la légende
    else modifierPage({ couleur: k, legende_masquee: false });
    colorer();
  };
  const indicateurs = el('div', { class: 'bloc-coloration selecteur-coloration' },
    el('div', { class: 'pictos-indicateurs', role: 'group', 'aria-label': 'Colorer la trace selon' },
      ['aucune', ...Object.keys(page.valeurs)].map((k) => {
        const libelle = k === 'aucune' ? 'Couleur unie de la famille' : page.defs[k].libelle;
        const actif = k === cle;
        const action = actif && colo ? (masquee ? ' : afficher la légende' : ' : masquer la légende') : '';
        return el('button', { type: 'button', class: 'picto-indicateur', 'aria-pressed': String(actif), title: libelle + action,
          'aria-label': libelle + action, style: k === 'aucune' ? {} : { '--couleur': page.defs[k].couleur }, onclick: () => choisirIndicateur(k) },
        picto(k));
      }),
      colo ? el('button', { type: 'button', class: 'icone petite molette', 'aria-expanded': String(page.avancee),
        title: 'Réglages avancés : dégradé ou paliers, seuils, couleurs', 'aria-label': 'Réglages avancés de la coloration',
        onclick: () => { page.avancee = !page.avancee; page.paletteOuverte = null; colorer(); } }, picto('roue')) : null));
  let legende = null;
  if (colo?.mode === 'continu') {
    // barre verticale : borne haute en haut, borne basse en bas (couleurs inversées pour une allure)
    legende = el('div', { class: 'degrade' },
      el('span', { class: 'barre-degrade', style: { '--sens': def.inverse ? 'to bottom' : 'to top' } }),
      el('span', { class: 'bornes' }, el('span', {}, def.echelle(colo.haut)), el('span', {}, def.echelle(colo.bas))));
  } else if (colo) {
    // un appui sur la pastille d'un palier propose les huit teintes
    const choisir = (k, teinte) => {
      const couleurs = [...colo.couleurs];
      couleurs[k] = teinte;
      page.paletteOuverte = null;
      modifierPage({ couleurs_paliers: { ...r.couleurs_paliers, [clePaliers]: couleurs } });
      colorer();
    };
    // seuil bas de chaque palier ; le premier part de 0 (ou du minimum de l'activité s'il est négatif)
    legende = legendePaliers({ couleurs: colo.couleurs, teintes: TEINTES_PALIERS, modifiable: page.avancee, ouverte: page.paletteOuverte,
      libelles: colo.couleurs.map((_, k) => def.echelle(k === 0 ? Math.min(0, colo.bas) : colo.seuils[k - 1])),
      ouvrir: (k) => { page.paletteOuverte = k; colorer(); }, choisir });
  }
  const seuils = colo?.seuils ? colo.seuils.join(', ') : '';
  const avances = page.avancee && colo ? [
    el('div', { class: 'segments petits' }, [['continu', 'Dégradé'], ['paliers', 'Paliers']].map(([valeur, libelle]) =>
      el('label', {}, el('input', { type: 'radio', name: 'mode-couleur', checked: r.mode === valeur,
        onchange: () => { modifierPage({ mode: valeur }); colorer(); } }), el('span', {}, libelle)))),
    colo.mode === 'paliers' ? el('form', { class: 'seuils', onsubmit: (e) => {
      e.preventDefault();
      const texte = e.target.elements.seuils.value.trim();
      const paliers = { ...r.paliers };
      const couleurs = { ...r.couleurs_paliers };
      if (!texte) delete paliers[clePaliers];
      else {
        try {
          paliers[clePaliers] = lireSeuils(texte);      // virgules entre les seuils, point pour les décimales : « 0, 2.5, 5 »
        } catch (erreur) {
          signaler(erreur.message, true);
          return;
        }
      }
      // les couleurs choisies ne valent que pour le même nombre de paliers
      if ((paliers[clePaliers] ?? []).length !== (colo.seuils ?? []).length) delete couleurs[clePaliers];
      page.paletteOuverte = null;
      modifierPage({ paliers, couleurs_paliers: couleurs });
      colorer();
    } },
    el('label', {}, el('span', {}, `Seuils (${def.unite}${def.absolu ? ', valeurs absolues' : ''})`),
      el('input', { name: 'seuils', value: seuils, placeholder: 'ex. 0, 5, 10 ; vide : par défaut', inputMode: 'text' })),
    el('button', { type: 'submit', class: 'bouton' }, 'Appliquer')) : null,
    colo.mode === 'paliers' ? el('p', { class: 'note' }, 'Un appui sur une pastille change la couleur du palier.') : null,
  ] : [];
  // légende : bloc à part, masqué d'un clic (hors boutons et champs), animé à l'apparition comme à la disparition
  let blocLegende = null;
  if (legende && !masquee) {
    blocLegende = el('div', { class: `bloc-coloration bloc-legende${page.legendeVue ? '' : ' entree'}`, title: 'Cliquer pour masquer la légende',
      onclick: (e) => {
        if (e.target.closest('button, label, input, a, form, .note, .palette-palier')) return;
        e.currentTarget.classList.add('sort');
        setTimeout(() => { modifierPage({ legende_masquee: true }); colorer(); }, 160);
      } }, legende);
  }
  page.legendeVue = Boolean(blocLegende);
  const blocReglages = avances.length ? el('div', { class: 'bloc-coloration reglages-coloration' }, ...avances) : null;
  $('a-coloration').replaceChildren(...[indicateurs, blocLegende, blocReglages].filter(Boolean));
}

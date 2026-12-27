// Table des activités sélectionnées : tri par colonne, lignes ajoutées au fil du défilement.
import { dateCourte, distance, duree, libelleType, metres } from '../noyau/format.js';

const PAR_TRANCHE = 200;
const COLONNES = [
  { cle: 'debut', titre: 'Date', valeur: (a) => a.debut, sens: -1 },
  { cle: 'nom', titre: 'Nom', valeur: (a) => a.nom.toLocaleLowerCase('fr'), sens: 1 },
  { cle: 'type', titre: 'Type', valeur: (a) => libelleType(a.type), sens: 1 },
  { cle: 'distance', titre: 'Distance', valeur: (a) => a.distance, sens: -1, nombre: true },
  { cle: 'duree', titre: 'Durée', valeur: (a) => a.duree, sens: -1, nombre: true },
  { cle: 'denivele', titre: 'D+', valeur: (a) => a.denivele, sens: -1, nombre: true },
];

export const lienActivite = (id) => `activite.html?id=${id}`;

// Ligne compacte de /api/activites → activité.
export const lireLigne = ([id, nom, type, debut, distance, duree, denivele, emprise, dureeTotale]) =>
  ({ id, nom, type, debut, distance, duree, denivele, emprise, dureeTotale });

export class TableActivites {
  constructor(table, defilement, { auSurvol }) {
    this.corps = table.tBodies[0];
    this.defilement = defilement;
    this.tri = { cle: 'debut', sens: -1 };
    this.lignes = [];
    this.affichees = 0;
    this.couleurDe = () => '';
    this.vide = '';

    const entete = table.tHead.rows[0];
    for (const colonne of COLONNES) {
      const cellule = document.createElement('th');
      cellule.scope = 'col';
      if (colonne.nombre) cellule.className = 'nombre';
      const bouton = document.createElement('button');
      bouton.type = 'button';
      bouton.textContent = colonne.titre;
      bouton.addEventListener('click', () => {
        this.tri = { cle: colonne.cle, sens: this.tri.cle === colonne.cle ? -this.tri.sens : colonne.sens };
        this.rendre();
      });
      cellule.append(bouton);
      entete.append(cellule);
    }
    this.entetes = [...entete.cells];

    this.sentinelle = document.createElement('tr');
    this.sentinelle.className = 'sentinelle';
    new IntersectionObserver((entrees) => {
      if (entrees.some((e) => e.isIntersecting)) this.ajouterTranche();
    }, { root: defilement, rootMargin: '400px' }).observe(this.sentinelle);

    this.corps.addEventListener('click', (e) => {
      const ligne = e.target.closest('tr[data-id]');
      if (ligne && !e.target.closest('a') && !getSelection().toString()) location.href = lienActivite(ligne.dataset.id);
    });
    this.corps.addEventListener('mouseover', (e) => {
      const ligne = e.target.closest('tr[data-id]');
      if (ligne) auSurvol(Number(ligne.dataset.id));
    });
    this.corps.addEventListener('mouseleave', () => auSurvol(null));
  }

  afficher(activites, couleurDe, vide) {
    this.lignes = activites;
    this.couleurDe = couleurDe;
    this.vide = vide;
    this.rendre();
  }

  rendre() {
    const colonne = COLONNES.find((c) => c.cle === this.tri.cle);
    const sens = this.tri.sens;
    this.lignes.sort((a, b) => {
      const x = colonne.valeur(a), y = colonne.valeur(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sens || (a.debut < b.debut ? 1 : -1);
    });
    COLONNES.forEach((c, i) => {
      this.entetes[i].setAttribute('aria-sort', c.cle === this.tri.cle ? (sens > 0 ? 'ascending' : 'descending') : 'none');
    });
    this.corps.replaceChildren();
    this.affichees = 0;
    if (!this.lignes.length) {
      const ligne = this.corps.insertRow();
      const cellule = ligne.insertCell();
      cellule.colSpan = COLONNES.length;
      cellule.className = 'vide';
      cellule.textContent = this.vide;
      return;
    }
    this.ajouterTranche();
    this.defilement.scrollTop = 0;
  }

  ajouterTranche() {
    if (this.affichees >= this.lignes.length) return;
    const fragment = document.createDocumentFragment();
    for (const a of this.lignes.slice(this.affichees, this.affichees + PAR_TRANCHE)) {
      const ligne = document.createElement('tr');
      ligne.dataset.id = a.id;
      const lien = document.createElement('a');
      lien.href = lienActivite(a.id);
      lien.textContent = a.nom || 'Sans titre';
      const type = document.createElement('span');
      type.className = 'pastille';
      type.style.setProperty('--couleur', this.couleurDe(a.type));
      type.textContent = libelleType(a.type);
      const cellules = [dateCourte(a.debut), lien, type, distance(a.distance), duree(a.duree), metres(a.denivele)];
      cellules.forEach((contenu, i) => {
        const cellule = document.createElement('td');
        if (COLONNES[i].nombre) cellule.className = 'nombre';
        cellule.append(contenu);
        ligne.append(cellule);
      });
      fragment.append(ligne);
    }
    this.affichees = Math.min(this.affichees + PAR_TRANCHE, this.lignes.length);
    this.sentinelle.remove();
    this.corps.append(fragment);
    if (this.affichees < this.lignes.length) this.corps.append(this.sentinelle);
  }

  surligner(id) {
    for (const ligne of this.corps.querySelectorAll('tr.survol')) ligne.classList.remove('survol');
    if (id !== null) this.corps.querySelector(`tr[data-id="${id}"]`)?.classList.add('survol');
  }
}

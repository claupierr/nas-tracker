// Profil d'une activité : une courbe par variable, altitude en aplat gris. Échelle verticale propre à chaque
// variable, de son minimum à son maximum sur l'activité entière : fixe pendant zooms et déplacements.
// Courbes lissées au dessin seulement (les valeurs ne changent pas) : en vue dézoomée, moyenne des points de
// chaque colonne de pixels, puis moyenne glissante sur quelques pixels ; en vue rapprochée, moyenne glissante
// légère des points voisins. Traits épais, jonctions arrondies.
// Molette ou pincement : zoom ; glisser : déplacement ; survol : curseur ; clic ou appui : valeurs du point.
const MARGES = { haut: 10, droite: 10, bas: 24, gauche: 10 };
const ETENDUE_MIN = 8;       // points visibles au plus fort zoom
const TOLERANCE_CLIC = 5;    // déplacement (px) en deçà duquel un appui est un clic

function rechercher(x, valeur) { // premier indice dont l'abscisse est >= valeur
  let bas = 0, haut = x.length - 1;
  while (bas < haut) {
    const milieu = (bas + haut) >> 1;
    if (x[milieu] < valeur) bas = milieu + 1; else haut = milieu;
  }
  return bas;
}

export class Profil {
  constructor(toile, { auCurseur, auDomaine, auClic }) {
    this.toile = toile;
    this.contexte = toile.getContext('2d');
    this.auCurseur = auCurseur;
    this.auDomaine = auDomaine;
    this.auClic = auClic;
    this.x = [];
    this.courbes = [];
    this.domaine = [0, 1];
    this.indice = null;
    this.formatX = String;
    new ResizeObserver(() => this.dessiner()).observe(toile);
    this.ecouter();
  }

  // x : abscisses croissantes ; courbes : [{ valeurs, couleur, aplat, inverse }].
  definir(x, courbes, formatX) {
    const domaineRelatif = this.x.length ? this.indices() : null;
    this.x = x;
    this.courbes = courbes.map((courbe) => {
      let mini = Infinity, maxi = -Infinity;
      for (const v of courbe.valeurs) if (v !== null) { mini = Math.min(mini, v); maxi = Math.max(maxi, v); }
      if (mini === maxi) { mini -= 1; maxi += 1; }
      return { ...courbe, mini, maxi };
    });
    this.formatX = formatX;
    if (domaineRelatif) this.domaine = [x[domaineRelatif[0]], x[domaineRelatif[1]]];
    else this.domaine = [x[0], x[x.length - 1]];
    this.dessiner();
  }

  complet() {
    this.domaine = [this.x[0], this.x[this.x.length - 1]];
    this.dessiner();
  }

  // Indices extrêmes de la portion affichée.
  indices() {
    const a = rechercher(this.x, this.domaine[0]);
    let b = rechercher(this.x, this.domaine[1]);
    if (this.x[b] > this.domaine[1] && b > a) b--;
    return [a, b];
  }

  // Domaine imposé de l'extérieur (carte) : pas de rappel vers l'extérieur.
  montrerIndices(a, b) {
    this.domaine = [this.x[a], this.x[Math.max(b, Math.min(a + ETENDUE_MIN, this.x.length - 1))]];
    this.dessiner();
  }

  montrerCurseur(indice) {
    this.indice = indice;
    this.dessiner();
  }

  zone() {
    const l = this.toile.clientWidth, h = this.toile.clientHeight;
    return { l, h, x0: MARGES.gauche, x1: l - MARGES.droite, y0: MARGES.haut, y1: h - MARGES.bas };
  }

  versPixel(valeur) {
    const { x0, x1 } = this.zone();
    return x0 + ((valeur - this.domaine[0]) / (this.domaine[1] - this.domaine[0] || 1)) * (x1 - x0);
  }

  versAbscisse(pixel) {
    const { x0, x1 } = this.zone();
    return this.domaine[0] + ((pixel - x0) / (x1 - x0)) * (this.domaine[1] - this.domaine[0]);
  }

  indiceProche(pixel) {
    const valeur = this.versAbscisse(pixel);
    const i = rechercher(this.x, valeur);
    if (i > 0 && Math.abs(this.x[i - 1] - valeur) < Math.abs(this.x[i] - valeur)) return i - 1;
    return i;
  }

  // Nouveau domaine borné à l'activité, d'une étendue minimale de quelques points.
  regler(debut, fin) {
    const premier = this.x[0], dernier = this.x[this.x.length - 1];
    const minimum = Math.min(dernier - premier, (dernier - premier) * ETENDUE_MIN / this.x.length);
    const etendue = Math.min(Math.max(fin - debut, minimum), dernier - premier);
    debut = Math.min(Math.max(debut, premier), dernier - etendue);
    this.domaine = [debut, debut + etendue];
    this.dessiner();
    this.auDomaine(this.indices());
  }

  zoomer(facteur, pixel) {
    const centre = this.versAbscisse(pixel);
    this.regler(centre - (centre - this.domaine[0]) * facteur, centre + (this.domaine[1] - centre) * facteur);
  }

  ecouter() {
    const toile = this.toile;
    const pointeurs = new Map();
    let depart = null;   // { x, domaine, mouvement }
    let pincement = null; // { ecart, domaine, centre }
    const local = (e) => e.clientX - toile.getBoundingClientRect().left;

    toile.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomer(1.0015 ** e.deltaY, local(e));
    }, { passive: false });

    toile.addEventListener('pointerdown', (e) => {
      toile.setPointerCapture(e.pointerId);
      pointeurs.set(e.pointerId, local(e));
      if (pointeurs.size === 1) depart = { x: local(e), y: e.clientY, domaine: [...this.domaine], mouvement: 0 };
      if (pointeurs.size === 2) {
        const [p, q] = [...pointeurs.values()];
        pincement = { ecart: Math.abs(p - q) || 1, domaine: [...this.domaine], centre: this.versAbscisse((p + q) / 2) };
        depart = null;
      }
    });

    toile.addEventListener('pointermove', (e) => {
      if (!pointeurs.has(e.pointerId)) {
        if (e.pointerType === 'mouse') this.auCurseur(this.indiceProche(local(e)), e.clientX);
        return;
      }
      pointeurs.set(e.pointerId, local(e));
      if (pincement && pointeurs.size === 2) {
        const [p, q] = [...pointeurs.values()];
        const facteur = pincement.ecart / (Math.abs(p - q) || 1);
        const [d0, d1] = pincement.domaine;
        this.regler(pincement.centre - (pincement.centre - d0) * facteur, pincement.centre + (d1 - pincement.centre) * facteur);
      } else if (depart) {
        const dx = local(e) - depart.x;
        depart.mouvement = Math.max(depart.mouvement, Math.abs(dx), Math.abs(e.clientY - depart.y));
        if (depart.mouvement > TOLERANCE_CLIC) {
          const { x0, x1 } = this.zone();
          const decalage = (dx / (x1 - x0)) * (depart.domaine[1] - depart.domaine[0]);
          this.regler(depart.domaine[0] - decalage, depart.domaine[1] - decalage);
        }
      }
    });

    const finir = (e) => {
      if (depart && depart.mouvement <= TOLERANCE_CLIC && e.type === 'pointerup') {
        const indice = this.indiceProche(local(e));
        this.auCurseur(indice);
        this.auClic(indice, e.clientX, e.pointerType);
      }
      pointeurs.delete(e.pointerId);
      if (pointeurs.size < 2) pincement = null;
      if (!pointeurs.size) depart = null;
    };
    toile.addEventListener('pointerup', finir);
    toile.addEventListener('pointercancel', finir);
    toile.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !pointeurs.size) this.auCurseur(null); });
  }

  // Points [x en pixels, valeur lissée ou null] d'une courbe entre les indices debut et fin.
  points(valeurs, debut, fin, x0, x1) {
    let bruts;
    let noyau;
    if (fin - debut + 1 > x1 - x0) {  // plusieurs points par pixel : moyenne par colonne
      // colonne sans aucun point (points irrégulièrement espacés) : omise, la courbe continue ; colonne dont
      // tous les points sont vides : coupure de la courbe
      const colonnes = Math.max(1, Math.ceil(x1 - x0));
      const sommes = new Float64Array(colonnes), valides = new Uint32Array(colonnes), presents = new Uint32Array(colonnes);
      for (let i = debut; i <= fin; i++) {
        const k = Math.min(colonnes - 1, Math.max(0, Math.floor(this.versPixel(this.x[i]) - x0)));
        presents[k]++;
        if (valeurs[i] !== null) { sommes[k] += valeurs[i]; valides[k]++; }
      }
      bruts = [];
      for (let k = 0; k < colonnes; k++) {
        if (presents[k]) bruts.push([x0 + k + 0.5, valides[k] ? sommes[k] / valides[k] : null]);
      }
      noyau = [1, 2, 3, 2, 1];
    } else {
      bruts = [];
      for (let i = debut; i <= fin; i++) bruts.push([this.versPixel(this.x[i]), valeurs[i]]);
      noyau = [1, 2, 1];
    }
    const demi = (noyau.length - 1) / 2;
    return bruts.map(([px, v], k) => {
      if (v === null) return [px, null];
      let somme = 0, poids = 0;
      for (let j = -demi; j <= demi; j++) {
        const voisin = bruts[k + j]?.[1];
        if (voisin !== null && voisin !== undefined) { somme += voisin * noyau[j + demi]; poids += noyau[j + demi]; }
      }
      return [px, somme / poids];
    });
  }

  dessiner() {
    const { l, h, x0, x1, y0, y1 } = this.zone();
    const rapport = devicePixelRatio || 1;
    if (this.toile.width !== Math.round(l * rapport) || this.toile.height !== Math.round(h * rapport)) {
      this.toile.width = Math.round(l * rapport);
      this.toile.height = Math.round(h * rapport);
    }
    const g = this.contexte;
    g.setTransform(rapport, 0, 0, rapport, 0, 0);
    g.clearRect(0, 0, l, h);
    if (!this.x.length || x1 <= x0) return;
    const style = getComputedStyle(this.toile);
    const [a, b] = this.indices();
    const debut = Math.max(0, a - 1), fin = Math.min(this.x.length - 1, b + 1);

    for (const courbe of this.courbes) {
      const { mini, maxi } = courbe;
      if (mini > maxi) continue;
      const marge = courbe.aplat ? 0 : (maxi - mini) * 0.05;
      const versY = (v) => {
        const t = (v - (mini - marge)) / (maxi - mini + 2 * marge);
        return courbe.inverse ? y0 + t * (y1 - y0) : y1 - t * (y1 - y0);
      };
      // un tracé par morceau sans valeur vide ; aplat : chaque morceau fermé sur l'axe du bas
      g.beginPath();
      let debutMorceau = null, dernierX = null;
      const fermer = () => {
        if (debutMorceau === null) return;
        if (courbe.aplat) { g.lineTo(dernierX, y1); g.lineTo(debutMorceau, y1); g.closePath(); }
        debutMorceau = null;
      };
      for (const [px, v] of this.points(courbe.valeurs, debut, fin, x0, x1)) {
        if (v === null) { fermer(); continue; }
        const py = versY(v);
        if (debutMorceau === null) { g.moveTo(px, py); debutMorceau = px; } else g.lineTo(px, py);
        dernierX = px;
      }
      fermer();
      if (courbe.aplat) {
        g.fillStyle = style.getPropertyValue('--aplat') || 'rgba(134, 142, 150, 0.35)';
        g.fill();
      } else {
        g.strokeStyle = courbe.couleur;
        g.lineWidth = 2.25;
        g.lineJoin = 'round';
        g.lineCap = 'round';
        g.stroke();
      }
    }

    // Axe des abscisses : 5 repères environ
    g.fillStyle = style.getPropertyValue('--sourdine') || '#666';
    g.font = `11px ${style.getPropertyValue('--police').trim() || 'system-ui, sans-serif'}`;
    g.textAlign = 'center';
    for (let k = 0; k <= 4; k++) {
      const px = x0 + (k / 4) * (x1 - x0);
      g.fillText(this.formatX(this.versAbscisse(px)), Math.min(Math.max(px, x0 + 20), x1 - 20), h - 7);
    }

    if (this.indice !== null && this.indice >= a && this.indice <= b) {
      const px = this.versPixel(this.x[this.indice]);
      g.strokeStyle = style.getPropertyValue('--encre') || '#000';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(px, y0);
      g.lineTo(px, y1);
      g.stroke();
    }
  }
}

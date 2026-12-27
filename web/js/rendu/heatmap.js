// Carte de la heatmap : nombre de passages par pixel, compté par la carte graphique à chaque image (couche WebGL2 de MapLibre),
// donc refait à chaque zoom et exactement calé sur le fond pendant les gestes.
//
// Règle de comptage : chaque passage est un trait d'épaisseur donnée (selon le zoom, comme les traces de l'accueil). Un segment
// ajoute 1 aux pixels dont le centre est à moins d'une demi-épaisseur de lui, sauf à ceux déjà couverts par l'un des deux segments
// précédents du même morceau : un pixel compte une fois par passage. Une droite parcourue une fois vaut 1 partout, sommets compris ;
// un aller-retour vaut 2 (1 autour du demi-tour) ; deux sorties décalées de moins d'une épaisseur se superposent et s'additionnent.
// Les traces viennent du niveau de détail adapté au zoom (donnees/polyline.js), le plus fin déjà chargé en attendant.
//
// Deux passes : (1) avant le rendu de la carte, compte additif (mélange ONE, ONE) dans une texture de 8 bits à la résolution CSS
// (un pixel de compte par pixel CSS, quelle que soit la densité de l'écran) ; (2) dans la carte, couleur de chaque pixel lue dans
// une table de 256 teintes (donnees/passages.js) ; compte 0 : transparent. Filtres : table des activités visibles, par rang.
// Bords fondus : au bord d'un tronçon fréquenté, seule une partie des passages (décalés par le GPS) atteint chaque pixel, et ce
// dégradé tassé sur un ou deux pixels sortait en confettis de toutes les teintes. Chaque pixel compté prend donc la teinte du plus
// grand compte M de son voisinage 3 × 3, avec une opacité min(n, nmax) / min(M, nmax) : le bord d'une route rouge est un rouge
// qui s'estompe, comme un trait antialiasé. Un pixel au maximum local garde sa couleur exacte (droite : 1, aller-retour : 2) ;
// rien ne s'élargit (compte 0 : transparent).
// Rouge de la palette : 98e centile des pixels comptés (10 au moins), relu de la texture de compte à l'arrêt de chaque geste et après chaque
// changement de données (lecture synchrone : jamais pendant un geste) ; la palette suit dans la même image. Cette lecture sert
// aussi les info-bulles (passages autour du pointeur ou du doigt, sans rien relire).
// Course : traces parties ensemble d'un point (paquet prioritaire sur les niveaux), chaque point portant son temps de course ;
// à l'instant `definirInstant(t)`, les segments finis sont comptés et celui en cours s'arrête à la tête (la traînée la touche).
// Rouge mesuré sur l'état final de la course (couleurs stables de bout en bout). Têtes : points lumineux à halo, dessinés
// par-dessus la couleur, une par trace (positions calculées par la page à chaque image).
import { RAYON_CLIC } from './carte.js';
import { appliquerFond, reglageFond } from './fonds.js';
import { epaisseurPourZoom, LARGEUR_VISIBLES, nmaxCentile, NMAX, POINT, tablePalette, tetesProches } from '../donnees/passages.js';
import { niveauPourZoom } from '../donnees/polyline.js';

const ID = 'heatmap';
const TOUJOURS = 1e30;  // instant par défaut : tout est parcouru
const RAYON_SURVOL = 3;  // pixels autour du pointeur : passages du plus fréquenté (pas besoin de viser un trait de 2 px)
const REPOS = 250;     // ms d'arrêt avant de recalculer le rouge (crans de molette successifs : une seule relecture)

const SOMMETS_COMPTE = `#version 300 es
in vec4 a_p0;   // quatre points consécutifs : x, y (Mercator relatif à l'origine), temps, 2 × rang + début de morceau
in vec4 a_p1;   // segment dessiné : p2 → p3 ; ses deux précédents : p1 → p2 et p0 → p1
in vec4 a_p2;
in vec4 a_p3;
uniform mat4 u_matrice;
uniform vec2 u_taille;
uniform float u_rayon;
uniform float u_instant;
uniform highp sampler2D u_visibles;
flat out vec4 v_p01;
flat out vec4 v_p23;
flat out vec2 v_precedents;  // segments p0 → p1 et p1 → p2 dans le même morceau (1) ou non (0)

vec2 pixel(vec2 p) {
  vec4 c = u_matrice * vec4(p, 0.0, 1.0);
  return (c.xy / c.w * 0.5 + 0.5) * u_taille;
}
bool debut(vec4 p) { return (int(p.w) & 1) == 1; }

void main() {
  int rang = int(a_p3.w) >> 1;
  bool visible = texelFetch(u_visibles, ivec2(rang % ${LARGEUR_VISIBLES}, rang / ${LARGEUR_VISIBLES}), 0).r > 0.5;
  // p3 commence un autre morceau, activité filtrée ou segment pas encore commencé : rien à dessiner
  if (debut(a_p3) || !visible || a_p2.z > u_instant) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // segment en cours (course) : jusqu'à la tête, en proportion du temps
  vec2 p3 = a_p3.z > u_instant ? mix(a_p2.xy, a_p3.xy, (u_instant - a_p2.z) / (a_p3.z - a_p2.z)) : a_p3.xy;
  bool precedent = !debut(a_p2);
  v_precedents = vec2(precedent && !debut(a_p1), precedent);
  v_p01 = vec4(pixel(a_p0.xy), pixel(a_p1.xy));
  v_p23 = vec4(pixel(a_p2.xy), pixel(p3));
  vec2 d = v_p23.zw - v_p23.xy;
  float l = length(d);
  vec2 u = l > 1e-6 ? d / l : vec2(1.0, 0.0);
  // rectangle autour du segment, élargi d'un rayon plus un pixel : couvre le centre de tout pixel qu'il peut compter
  float marge = u_rayon + 1.0;
  vec2 bout = (gl_VertexID >> 1) == 0 ? v_p23.xy - u * marge : v_p23.zw + u * marge;
  vec2 p = bout + vec2(-u.y, u.x) * marge * (float(gl_VertexID & 1) * 2.0 - 1.0);
  gl_Position = vec4(p / u_taille * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENTS_COMPTE = `#version 300 es
precision highp float;
uniform float u_rayon;
flat in vec4 v_p01;
flat in vec4 v_p23;
flat in vec2 v_precedents;
out vec4 sortie;

float ecart(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a;
  float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-12), 0.0, 1.0);
  return length(p - a - ab * t);
}

void main() {
  vec2 p = gl_FragCoord.xy;  // centre du pixel
  if (ecart(p, v_p23.xy, v_p23.zw) > u_rayon) discard;                              // hors du trait
  if (v_precedents.y > 0.5 && ecart(p, v_p01.zw, v_p23.xy) <= u_rayon) discard;    // déjà compté par p1 → p2
  if (v_precedents.x > 0.5 && ecart(p, v_p01.xy, v_p01.zw) <= u_rayon) discard;    // ou par p0 → p1
  sortie = vec4(1.0 / 255.0);
}`;

const SOMMETS_COULEUR = `#version 300 es
void main() {  // un triangle qui couvre l'écran
  gl_Position = vec4(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0, 0.0, 1.0);
}`;

const FRAGMENTS_COULEUR = `#version 300 es
precision highp float;
uniform highp sampler2D u_compte;
uniform highp sampler2D u_palette;
uniform vec2 u_rapport;  // pixels de l'écran par pixel de compte
uniform int u_nmax;      // passages au rouge
out vec4 sortie;

int compte(ivec2 c) { return int(texelFetch(u_compte, c, 0).r * 255.0 + 0.5); }

void main() {
  ivec2 c = ivec2(gl_FragCoord.xy / u_rapport);
  int n = compte(c);
  if (n == 0) discard;
  ivec2 bord = textureSize(u_compte, 0) - 1;
  int m = n;
  for (int dy = -1; dy <= 1; dy++)
    for (int dx = -1; dx <= 1; dx++) m = max(m, compte(clamp(c + ivec2(dx, dy), ivec2(0), bord)));
  // couleurs prémultipliées (mélange ONE, ONE_MINUS_SRC_ALPHA)
  sortie = texelFetch(u_palette, ivec2(m, 0), 0) * (float(min(n, u_nmax)) / float(min(m, u_nmax)));
}`;

// Têtes de la course : un carré par trace autour de sa position, cœur blanc et halo doré qui s'estompe ; plus discrètes à
// l'arrivée.
const SOMMETS_TETES = `#version 300 es
in vec3 a_tete;          // x, y (Mercator relatif à l'origine), 1 si arrivée
uniform mat4 u_matrice;
uniform vec2 u_taille;   // pixels de l'écran
uniform float u_rayon;   // rayon du halo en pixels de l'écran
out vec2 v_local;
out float v_arrivee;
void main() {
  v_local = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  v_arrivee = a_tete.z;
  vec4 c = u_matrice * vec4(a_tete.xy, 0.0, 1.0);
  gl_Position = vec4(c.xy / c.w + v_local * u_rayon * 2.0 / u_taille, 0.0, 1.0);
}`;

const FRAGMENTS_TETES = `#version 300 es
precision highp float;
in vec2 v_local;
in float v_arrivee;
out vec4 sortie;
void main() {
  float r = length(v_local);
  if (r > 1.0) discard;
  float coeur = 1.0 - smoothstep(0.17, 0.25, r);
  float halo = exp(-r * r * 5.0) * (1.0 - r);
  float a = max(coeur, 0.8 * halo) * (v_arrivee > 0.5 ? 0.5 : 1.0);
  sortie = vec4(mix(vec3(1.0, 0.8, 0.35), vec3(1.0), coeur) * a, a);  // prémultipliée
}`;
const RAYON_TETE = 14;  // pixels CSS

function programme(gl, sommets, fragments) {
  const prog = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, sommets], [gl.FRAGMENT_SHADER, fragments]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`heatmap : ${gl.getShaderInfoLog(shader)}`);
    gl.attachShader(prog, shader);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`heatmap : ${gl.getProgramInfoLog(prog)}`);
  const uniformes = {};
  for (let i = 0; i < gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS); i++) {
    const { name } = gl.getActiveUniform(prog, i);
    uniformes[name] = gl.getUniformLocation(prog, name);
  }
  return { prog, uniformes };
}

function texture(gl) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
  for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
  return t;
}

// Matrice de MapLibre (pixels du monde → écran, float64) × échelle du monde × translation vers l'origine des points, composée en
// float64 avant le passage en float32 : les points, relatifs à l'origine, gardent leur précision à fort zoom.
function matricePoints(vueProjection, monde, [ox, oy]) {
  const m = Array.from(vueProjection);
  const resultat = new Float32Array(16);
  for (let r = 0; r < 4; r++) {
    resultat[r] = m[r] * monde;
    resultat[4 + r] = m[4 + r] * monde;
    resultat[8 + r] = m[8 + r];
    resultat[12 + r] = m[r] * monde * ox + m[4 + r] * monde * oy + m[12 + r];
  }
  return resultat;
}

// Couche personnalisée de MapLibre. MapLibre garde en cache l'état WebGL (tampon, VAO, texture liés) et ne le relit qu'après ses
// passes (`prerender`, `render`) : tout ce qui crée ou lie un objet (préparation, envoi des points, de la palette, des activités
// visibles) se fait donc dans `prerender`, jamais dans `onAdd` ni à l'appel des méthodes publiques, qui ne font que marquer ce qui
// est à envoyer. Après une perte du contexte WebGL (carte graphique réinitialisée), tout est recréé et renvoyé.
class CoucheHeatmap {
  // surNmax(n) : appelée quand le rouge de la palette change (légende).
  constructor(surNmax) {
    this.id = ID;
    this.type = 'custom';
    this.niveaux = [];       // niveau de détail → { paquet, tampon, vao, aEnvoyer }
    this.surNmax = surNmax;
    this.nmax = NMAX.defaut; // jusqu'à la première mesure
    this.palette = tablePalette(this.nmax);
    this.visibles = null;    // { donnees, largeur, hauteur }
    this.aEnvoyer = { palette: true, visibles: false };
    this.aMesurer = true;    // rouge de la palette à recalculer
    this.lecture = null;     // texture de compte relue (réutilisée)
    this.lue = null;         // { pas, ligne } de la lecture si elle vaut pour la vue affichée (à l'arrêt), sinon null
    this.instant = TOUJOURS;
    this.course = null;      // { paquet ou null, tampon, vao, aEnvoyer } : comme un niveau, réutilisé d'une course à l'autre
    this.tetes = null;       // Float32Array, 3 nombres par trace en course (positionsA) ; null : aucune
    this.tetesAEnvoyer = false;
    this.facteur = 1;        // épaisseur réglée
    this.taille = [0, 0];
    this.pret = false;
    this.dessine = false;
  }

  onAdd(carte) {
    this.carte = carte;
    carte.on('webglcontextrestored', () => this.reinitialiser());
    carte.on('movestart', () => {
      clearTimeout(this.minuterie);
      this.lue = null;
    });
    carte.on('moveend', () => {
      clearTimeout(this.minuterie);
      this.minuterie = setTimeout(() => this.remesurer(), REPOS);
    });
  }

  onRemove(_carte, gl) {
    clearTimeout(this.minuterie);
    if (!this.pret) return;
    for (const t of [this.textureCompte, this.texturePalette, this.textureVisibles]) gl.deleteTexture(t);
    gl.deleteFramebuffer(this.cadre);
    gl.deleteVertexArray(this.vaoVide);
    for (const niveau of [...this.niveaux, this.course, this.tetesGl].filter((n) => n?.vao)) {
      gl.deleteBuffer(niveau.tampon);
      gl.deleteVertexArray(niveau.vao);
    }
    for (const { prog } of [this.compte, this.couleur, this.programmeTetes]) gl.deleteProgram(prog);
  }

  reinitialiser() {
    this.pret = false;
    this.taille = [0, 0];
    for (const niveau of this.niveaux.filter(Boolean)) Object.assign(niveau, { vao: null, aEnvoyer: true });
    if (this.course) Object.assign(this.course, { vao: null, aEnvoyer: Boolean(this.course.paquet) });
    this.tetesGl = null;
    this.tetesAEnvoyer = Boolean(this.tetes);
    this.aEnvoyer = { palette: true, visibles: true };
    this.remesurer();
  }

  // Rouge de la palette à recalculer à la prochaine image (à l'arrêt, si un geste est en cours).
  remesurer() {
    this.aMesurer = true;
    this.lue = null;
    this.carte?.triggerRepaint();
  }

  definirNiveau(n, paquet) {
    this.niveaux[n] = { paquet, tampon: null, vao: null, aEnvoyer: true };
    this.remesurer();
  }

  // Activités visibles : à transmettre à la carte graphique à la prochaine image.
  definirVisibles(visibles) {
    this.visibles = visibles;
    this.aEnvoyer.visibles = true;
    this.remesurer();
  }

  // Épaisseur réglée ; inchangée (autre réglage de la heatmap modifié, vitesse de la course par exemple) : rien à recalculer.
  definirEpaisseur(facteur) {
    if (facteur === this.facteur) return;
    this.facteur = facteur;
    this.remesurer();
  }

  // Instant de la course : la lecture ne vaut plus (info-bulles), mais le rouge n'est pas recalculé (couleurs stables).
  definirInstant(t) {
    this.instant = t;
    this.lue = null;
    this.carte?.triggerRepaint();
  }

  // Paquet de la course (null : retour aux niveaux de détail), envoyé à la prochaine image ; rouge à mesurer.
  definirCourse(paquet) {
    this.course ??= { paquet: null, tampon: null, vao: null, aEnvoyer: false };
    Object.assign(this.course, { paquet, aEnvoyer: Boolean(paquet) });
    this.remesurer();
  }

  definirTetes(donnees) {
    this.tetes = donnees;
    this.tetesAEnvoyer = Boolean(donnees);
    this.carte?.triggerRepaint();
  }

  // Niveau affiché : la course s'il y en a une ; sinon celui du zoom s'il est chargé, sinon le plus fin des niveaux plus
  // grossiers (jamais un plus fin : trop de segments sur trop peu de pixels en vue large).
  niveauAffiche() {
    if (this.course?.paquet) return this.course;
    for (let n = niveauPourZoom(this.carte.getZoom()); n >= 0; n--) if (this.niveaux[n]) return this.niveaux[n];
    return null;
  }

  preparer(gl) {
    this.compte = programme(gl, SOMMETS_COMPTE, FRAGMENTS_COMPTE);
    this.couleur = programme(gl, SOMMETS_COULEUR, FRAGMENTS_COULEUR);
    this.programmeTetes = programme(gl, SOMMETS_TETES, FRAGMENTS_TETES);
    this.vaoVide = gl.createVertexArray();  // triangle de la passe de couleur : sommets calculés dans le shader
    this.textureCompte = texture(gl);
    this.texturePalette = texture(gl);
    this.textureVisibles = texture(gl);
    this.cadre = gl.createFramebuffer();
    this.pret = true;
  }

  envoyerNiveau(gl, niveau) {
    if (!niveau.vao) {
      niveau.tampon = gl.createBuffer();
      niveau.vao = gl.createVertexArray();
      gl.bindVertexArray(niveau.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, niveau.tampon);
      const octets = POINT * 4;
      for (let k = 0; k < 4; k++) {  // instance n : points n à n + 3
        const attribut = gl.getAttribLocation(this.compte.prog, `a_p${k}`);
        gl.enableVertexAttribArray(attribut);
        gl.vertexAttribPointer(attribut, POINT, gl.FLOAT, false, octets, k * octets);
        gl.vertexAttribDivisor(attribut, 1);
      }
      gl.bindVertexArray(null);
    }
    const { points, nombre } = niveau.paquet;
    gl.bindBuffer(gl.ARRAY_BUFFER, niveau.tampon);
    gl.bufferData(gl.ARRAY_BUFFER, points.subarray(0, nombre * POINT), gl.STATIC_DRAW);
    niveau.aEnvoyer = false;
  }

  envoyerPalette(gl) {
    gl.bindTexture(gl.TEXTURE_2D, this.texturePalette);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.palette);
  }

  envoyer(gl, niveau) {
    if (this.aEnvoyer.palette) this.envoyerPalette(gl);
    if (this.aEnvoyer.visibles) {
      const { donnees, largeur, hauteur } = this.visibles;
      gl.bindTexture(gl.TEXTURE_2D, this.textureVisibles);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, largeur, hauteur, 0, gl.RED, gl.UNSIGNED_BYTE, donnees);
    }
    this.aEnvoyer = { palette: false, visibles: false };
    if (niveau.aEnvoyer) this.envoyerNiveau(gl, niveau);
  }

  // Texture de compte à la taille CSS de la carte (recréée si la carte change de taille).
  ajusterCompte(gl) {
    const ratio = this.carte.getPixelRatio();
    const taille = [Math.max(1, Math.round(gl.drawingBufferWidth / ratio)), Math.max(1, Math.round(gl.drawingBufferHeight / ratio))];
    if (taille[0] === this.taille[0] && taille[1] === this.taille[1]) return;
    this.taille = taille;
    this.aMesurer = true;
    this.lue = null;
    gl.bindTexture(gl.TEXTURE_2D, this.textureCompte);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, taille[0], taille[1], 0, gl.RED, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.cadre);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.textureCompte, 0);
  }

  prerender(gl, options) {
    const niveau = this.niveauAffiche();
    this.dessine = Boolean(niveau && niveau.paquet.nombre > 3 && this.visibles);
    if (!this.dessine) return;
    if (!this.pret) this.preparer(gl);
    this.envoyer(gl, niveau);
    this.ajusterCompte(gl);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.cadre);
    gl.viewport(0, 0, ...this.taille);
    gl.clearColor(0, 0, 0, 0);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(this.compte.prog);
    const { uniformes } = this.compte;
    gl.uniformMatrix4fv(uniformes.u_matrice, false,
      matricePoints(options.modelViewProjectionMatrix, this.carte.transform.worldSize, niveau.paquet.origine));
    gl.uniform2f(uniformes.u_taille, ...this.taille);
    gl.uniform1f(uniformes.u_rayon, epaisseurPourZoom(this.carte.getZoom(), this.facteur) / 2);
    gl.uniform1i(uniformes.u_visibles, 0);
    gl.bindVertexArray(niveau.vao);
    const mesure = this.aMesurer && !this.carte.isMoving();
    if (mesure && this.instant < TOUJOURS) {  // course : rouge de l'état final, puis compte à l'instant
      this.compter(gl, niveau, TOUJOURS);
      this.mesurer(gl);
      this.lue = null;
    }
    this.compter(gl, niveau, this.instant);
    if (mesure && this.instant >= TOUJOURS) this.mesurer(gl);
    gl.bindVertexArray(null);
  }

  // Passe de comptage à l'instant donné (programme, VAO et cadre de compte liés) ; activités visibles liées à chaque fois (la
  // mesure du rouge lie la palette).
  compter(gl, niveau, instant) {
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(this.compte.uniformes.u_instant, instant);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.textureVisibles);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, niveau.paquet.nombre - 3);
  }

  // Passages au pixel (x, y en pixels CSS depuis le coin haut gauche de la carte) d'après la dernière lecture ; null si elle ne
  // vaut plus (geste en cours, données changées : relue à l'arrêt) ou hors de la carte.
  compteEn(x, y) {
    const [largeur, hauteur] = this.taille;
    const colonne = Math.floor(x), rang = hauteur - 1 - Math.floor(y);  // lecture de bas en haut
    if (!this.lue || colonne < 0 || colonne >= largeur || rang < 0 || rang >= hauteur) return null;
    return this.lecture[rang * this.lue.ligne + colonne * this.lue.pas];
  }

  // Plus grand nombre de passages à `rayon` pixels au plus du point (disque) ; 0 si aucun, null si la lecture ne vaut plus.
  compteAutour(x, y, rayon) {
    if (!this.lue) return null;
    let passages = 0;
    for (let dy = -rayon; dy <= rayon; dy++) {
      for (let dx = -rayon; dx <= rayon; dx++) {
        if (dx * dx + dy * dy <= rayon * rayon) passages = Math.max(passages, this.compteEn(x + dx, y + dy) ?? 0);
      }
    }
    return passages;
  }

  // Rouge de la palette au centile des pixels comptés : texture de compte relue (cadre de compte encore lié), en octets RED si
  // le pilote les lit, sinon en RGBA (le compte dans R). Lignes alignées sur 4 octets (PACK_ALIGNMENT par défaut) : le remplissage
  // reste à 0, ignoré comme les pixels sans passage. Nouvelle palette envoyée avant la passe de couleur de la même image.
  mesurer(gl) {
    const debut = performance.now();
    this.aMesurer = false;
    const [largeur, hauteur] = this.taille;
    const rouge = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_FORMAT) === gl.RED
      && gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE) === gl.UNSIGNED_BYTE;
    const pas = rouge ? 1 : 4;
    const ligne = Math.ceil((largeur * pas) / 4) * 4;
    if (this.lecture?.length !== ligne * hauteur) this.lecture = new Uint8Array(ligne * hauteur);
    gl.readPixels(0, 0, largeur, hauteur, rouge ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, this.lecture);
    this.lue = { pas, ligne };
    const nmax = nmaxCentile(this.lecture, pas);
    performance.measure('heatmap : centile', { start: debut, end: performance.now() });  // relevé par le banc
    if (nmax === null || nmax === this.nmax) return;
    this.nmax = nmax;
    this.palette = tablePalette(nmax);
    this.envoyerPalette(gl);
    this.surNmax?.(nmax);
  }

  render(gl, options) {
    if (!this.dessine) return;
    gl.useProgram(this.couleur.prog);
    const { uniformes } = this.couleur;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.textureCompte);
    gl.uniform1i(uniformes.u_compte, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.texturePalette);
    gl.uniform1i(uniformes.u_palette, 1);
    gl.uniform2f(uniformes.u_rapport, gl.drawingBufferWidth / this.taille[0], gl.drawingBufferHeight / this.taille[1]);
    gl.uniform1i(uniformes.u_nmax, this.nmax);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.vaoVide);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
    if (this.tetes && this.course?.paquet) this.dessinerTetes(gl, options);
  }

  // Têtes de la course par-dessus la couleur (mélange prémultiplié, comme elle).
  dessinerTetes(gl, options) {
    if (!this.tetesGl) {
      this.tetesGl = { tampon: gl.createBuffer(), vao: gl.createVertexArray() };
      gl.bindVertexArray(this.tetesGl.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.tetesGl.tampon);
      const attribut = gl.getAttribLocation(this.programmeTetes.prog, 'a_tete');
      gl.enableVertexAttribArray(attribut);
      gl.vertexAttribPointer(attribut, 3, gl.FLOAT, false, 12, 0);
      gl.vertexAttribDivisor(attribut, 1);
      this.tetesAEnvoyer = true;
    }
    gl.bindVertexArray(this.tetesGl.vao);
    if (this.tetesAEnvoyer) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.tetesGl.tampon);
      gl.bufferData(gl.ARRAY_BUFFER, this.tetes, gl.DYNAMIC_DRAW);
      this.tetesAEnvoyer = false;
    }
    gl.useProgram(this.programmeTetes.prog);
    const { uniformes } = this.programmeTetes;
    gl.uniformMatrix4fv(uniformes.u_matrice, false,
      matricePoints(options.modelViewProjectionMatrix, this.carte.transform.worldSize, this.course.paquet.origine));
    gl.uniform2f(uniformes.u_taille, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform1f(uniformes.u_rayon, RAYON_TETE * this.carte.getPixelRatio());
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.tetes.length / 3);
    gl.bindVertexArray(null);
  }
}

export class CarteHeatmap {
  // vueInitiale : { center, zoom, bearing } ou { bounds } ; la carte naît directement sur la bonne vue.
  // auSurvol(passages ou null, LngLat) : pointeur au-dessus de la carte (ordinateur) ; sans argument : pointeur sorti ou geste
  // commencé ; auClic(passages, LngLat) : clic ou appui sur un trait.
  constructor(conteneur, { vueInitiale, auSurvol, auClic }) {
    this.carte = new maplibregl.Map({
      container: conteneur, style: { version: 8, sources: {}, layers: [] }, ...vueInitiale,
      maxZoom: 18, maxPitch: 0, renderWorldCopies: false, attributionControl: { compact: true },
    });
    this.carte.addControl(new maplibregl.NavigationControl({ showCompass: true, visualizePitch: false }), 'top-right');
    this.carte.addControl(new maplibregl.FullscreenControl(), 'top-right');
    this.carte.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
    this.couche = new CoucheHeatmap((n) => this.surNmax?.(n));
    this.chargee = new Promise((resolve) => this.carte.once('load', resolve));
    this.suivrePointeur(auSurvol, auClic);
    new ResizeObserver(() => this.carte.resize()).observe(conteneur);
  }

  // Passages autour du pointeur (RAYON_SURVOL), au survol comme au clic ; appui au doigt à côté : jusqu'à la tolérance du clic de
  // Traces. Survol : une lecture par image au plus (comme Traces) ; rien pendant un geste. Retenus pour les têtes de la course :
  // pointeur (dernier point de l'écran sous le pointeur, null hors de la carte ; suivi sur l'événement DOM, car MapLibre ne relaie
  // pas `mousemove` pendant un glisser) et geste (carte en mouvement, de movestart à moveend ; un geste n'oublie pas le pointeur).
  suivrePointeur(auSurvol, auClic) {
    let attente = null, dernier = null;
    this.pointeur = null;
    this.geste = false;
    const zone = this.carte.getCanvasContainer();
    zone.addEventListener('mousemove', (e) => {
      const cadre = zone.getBoundingClientRect();
      this.pointeur = { x: e.clientX - cadre.left, y: e.clientY - cadre.top };
    });
    this.carte.on('mousemove', (e) => {
      dernier = e;
      attente ??= requestAnimationFrame(() => {
        attente = null;
        const passages = this.couche.compteAutour(dernier.point.x, dernier.point.y, RAYON_SURVOL) || null;
        this.carte.getCanvas().style.cursor = passages ? 'pointer' : '';
        auSurvol(passages, dernier.lngLat);
      });
    });
    this.carte.on('movestart', () => {
      this.geste = true;
      auSurvol(null);
    });
    this.carte.on('moveend', () => {
      this.geste = false;
    });
    this.carte.getCanvas().addEventListener('mouseleave', () => {
      this.pointeur = null;
      auSurvol(null);
    });
    this.carte.on('click', (e) => {
      const { x, y } = e.point;
      const passages = this.couche.compteAutour(x, y, RAYON_SURVOL) || this.couche.compteAutour(x, y, RAYON_CLIC);
      if (passages) auClic(passages, e.lngLat);
    });
  }

  // fond : fond personnalisé de fonds.js (FOND_SOMBRE), ou null (indisponible, ou mode d'essai sans Internet).
  async initialiser(fond, reglages) {
    await this.chargee;
    this.carte.addLayer(this.couche);
    this.fond = fond;
    if (fond) this.appliquerFond(reglages);
  }

  // Un seul fond sur cette page : pas de réglage du fond choisi (`fond_heatmap` n'existe pas, reglageFond prend le premier).
  appliquerFond(reglages) {
    if (this.fond) appliquerFond(this.carte, reglageFond(reglages, 'fond_heatmap', [this.fond]), ID, [this.fond]);
  }

  // Niveau de détail voulu pour le zoom actuel (à charger s'il ne l'est pas).
  niveauVoulu() {
    return niveauPourZoom(this.carte.getZoom());
  }

  // paquet : points empaquetés d'un niveau de détail (donnees/passages.js).
  definirNiveau(n, paquet) {
    this.couche.definirNiveau(n, paquet);
  }

  // visibles : table des activités visibles (donnees/passages.js).
  definirVisibles(visibles) {
    this.couche.definirVisibles(visibles);
  }

  definirEpaisseur(facteur) {
    this.couche.definirEpaisseur(facteur);
  }

  // Rouge de la palette (passages : 98e centile des pixels comptés, 10 au moins) : fonction appelée à chaque changement.
  suivreNmax(fonction) {
    this.surNmax = fonction;
    fonction(this.couche.nmax);
  }

  // Instant de la course (secondes depuis le départ) ; null : tout.
  definirInstant(t) {
    this.couche.definirInstant(t ?? TOUJOURS);
  }

  // Course : paquet des traces en course, affiché à la place des niveaux de détail (donnees/passages.js) ; null : heatmap.
  definirCourse(paquet) {
    this.couche.definirCourse(paquet);
  }

  // Têtes de la course : 3 nombres par trace (positionsA de donnees/passages.js) ; null : aucune.
  definirTetes(donnees) {
    this.couche.definirTetes(donnees);
  }

  // Têtes de la course à RAYON_CLIC pixels au plus du pointeur : { indices (rangs dans les activités du paquet, de la plus proche
  // à la plus lointaine), position (LngLat de la plus proche) } ; null si aucune, pointeur hors de la carte ou geste en cours.
  tetesSousPointeur() {
    const { tetes, course } = this.couche;
    if (!tetes || !course?.paquet || !this.pointeur || this.geste) return null;
    const [ox, oy] = course.paquet.origine;
    const m = maplibregl.MercatorCoordinate.fromLngLat(this.carte.unproject(this.pointeur));
    const indices = tetesProches(tetes, m.x - ox, m.y - oy, RAYON_CLIC, this.carte.transform.worldSize);
    if (!indices.length) return null;
    const a = indices[0];
    return { indices, position: new maplibregl.MercatorCoordinate(tetes[a * 3] + ox, tetes[a * 3 + 1] + oy).toLngLat() };
  }

  // Tolérance du clic en mètres à cette latitude et au zoom actuel (RAYON_CLIC pixels) : calage du point de départ de la course.
  toleranceClic(lat) {
    return (RAYON_CLIC * 40_075_016.7 * Math.cos((lat * Math.PI) / 180)) / this.carte.transform.worldSize;
  }

  vue() {
    return { centre: this.carte.getCenter().toArray(), zoom: this.carte.getZoom(), cap: this.carte.getBearing() };
  }
}

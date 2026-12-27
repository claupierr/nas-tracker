// Mesures d'une activité : unités adaptées au sport, valeurs affichées, indicateurs d'une portion, palette JET.
import { distance as formatDistance, duree as formatDuree, nombre } from '../noyau/format.js';

const ALLURE_KM = new Set(['running', 'trail_running', 'treadmill_running', 'track_running', 'indoor_running',
  'walking', 'casual_walking', 'speed_walking', 'hiking', 'snow_shoe_ws', 'mountaineering']);
const PAUSE_MAX_S = 30;  // au-delà, l'intervalle entre deux points n'est pas compté comme du mouvement

// Unité de vitesse : km/h (vélo, ski…), allure en min/km (course, marche), en min/100 m (nage).
export function modeVitesse(type) {
  if (/swim|snorkel/.test(type)) return 'allure_100m';
  return ALLURE_KM.has(type) ? 'allure_km' : 'vitesse';
}

const minutes = (m) => {
  const s = Math.round(m * 60);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const decimal = (v, n = 1) => v.toFixed(n).replace('.', ',');
const signe = (v) => (v > 0 ? '+' : v < 0 ? '−' : '');

// Définition des variables affichables, dans l'ordre des pictos : `vers` convertit la série brute en valeurs
// affichées ; `nombre` les écrit sans unité ; `absolu` : carte et profil en valeur absolue (pente), les
// info-bulles gardant le signe ; `echelle` : écriture des seuils et des bornes de la légende.
export function definitions(mode) {
  const vitesse = {
    vitesse: { libelle: 'Vitesse', unite: 'km/h', vers: (v) => v * 3.6, nombre: (v) => decimal(v) },
    allure_km: { libelle: 'Allure', unite: '/km', inverse: true, maximum: 30,
      vers: (v) => (v > 0.3 ? 1000 / v / 60 : null), nombre: minutes },
    allure_100m: { libelle: 'Allure', unite: '/100 m', inverse: true, maximum: 10,
      vers: (v) => (v > 0.1 ? 100 / v / 60 : null), nombre: minutes },
  }[mode];
  const defs = {
    vitesse: { ...vitesse, couleur: '#1971c2', palier: mode },
    pente: { libelle: 'Pente', unite: '%', couleur: '#b08900', absolu: true, palier: 'pente_abs', paliersDefaut: [2, 6, 8, 10],
      nombre: (v) => `${signe(v)}${decimal(Math.abs(v))}`, echelle: (v) => `${decimal(v)} %` },
    frequence_cardiaque: { libelle: 'Fréquence cardiaque', unite: 'bpm', couleur: '#e03131', nombre },
    cadence: { libelle: 'Cadence', unite: '/min', couleur: '#2f9e44', nombre },
    altitude: { libelle: 'Altitude', unite: 'm', couleur: '#868e96', aplat: true, nombre },
    puissance: { libelle: 'Puissance', unite: 'W', couleur: '#f08c00', nombre },
    temperature: { libelle: 'Température', unite: '°C', couleur: '#9c36b5', nombre: (v) => decimal(v) },
  };
  for (const def of Object.values(defs)) {
    def.format = (v) => `${def.nombre(v)} ${def.unite}`;
    def.echelle ??= def.format;
  }
  return defs;
}

const PENTE_DEMI_FENETRE_M = 25;  // pente mesurée sur environ 50 m d'altitude lissée
const PENTE_MAX = 40;
const PENTE_ECART_MIN_M = 10;  // en deçà (arrêt), pas de pente

// Pente (%) de chaque point : dénivelé de l'altitude lissée entre le dernier point situé au moins 25 m avant
// et le premier situé au moins 25 m après (fenêtre d'au moins 50 m, élargie jusqu'aux voisins quand
// l'enregistrement « intelligent » de Garmin espace les points) ; valeurs extrêmes écartées.
function pentes(series) {
  const { altitude, distance } = series;
  if (!altitude || !distance) return null;
  const alt = lisser(altitude);
  const resultat = new Array(distance.length).fill(null);
  const valides = [];  // points ayant distance et altitude
  for (let i = 0; i < distance.length; i++) if (distance[i] !== null && alt[i] !== null) valides.push(i);
  let a = 0, b = 0;
  for (let k = 0; k < valides.length; k++) {
    const d = distance[valides[k]];
    while (a + 1 <= k && distance[valides[a + 1]] <= d - PENTE_DEMI_FENETRE_M) a++;
    if (b < k) b = k;
    while (b < valides.length - 1 && distance[valides[b]] < d + PENTE_DEMI_FENETRE_M) b++;
    const debut = valides[a], fin = valides[b];
    const ecart = distance[fin] - distance[debut];
    if (ecart < PENTE_ECART_MIN_M) continue;
    const pente = ((alt[fin] - alt[debut]) / ecart) * 100;
    if (Math.abs(pente) <= PENTE_MAX) resultat[valides[k]] = Math.round(pente * 10) / 10;
  }
  return resultat;
}

// Séries affichées : valeurs converties, aberrations d'allure écartées, pente calculée.
export function valeursAffichees(series, defs) {
  const resultat = {};
  for (const [cle, def] of Object.entries(defs)) {
    const brutes = cle === 'pente' ? pentes(series) : series[cle];
    if (!brutes || !brutes.some((v) => v !== null)) continue;
    resultat[cle] = brutes.map((v) => {
      if (v === null) return null;
      const converti = def.vers ? def.vers(v) : v;
      return converti === null || (def.maximum && converti > def.maximum) ? null : converti;
    });
  }
  return resultat;
}

function lisser(valeurs, demi = 2) {
  return valeurs.map((_, i) => {
    let somme = 0, n = 0;
    for (let j = Math.max(0, i - demi); j <= Math.min(valeurs.length - 1, i + demi); j++) {
      if (valeurs[j] !== null) { somme += valeurs[j]; n++; }
    }
    return n ? somme / n : null;
  });
}

function quantile(valeurs, q) {
  const tries = valeurs.filter((v) => v !== null).sort((a, b) => a - b);
  return tries.length ? tries[Math.min(tries.length - 1, Math.floor(q * tries.length))] : null;
}

// Dénivelés positif et négatif sur l'altitude lissée, avec un seuil de 3 m contre le bruit du capteur.
function denivele(altitudes, a, b) {
  let reference = null, plus = 0, moins = 0;
  for (let i = a; i <= b; i++) {
    const v = altitudes[i];
    if (v === null) continue;
    if (reference === null) reference = v;
    else if (v - reference >= 3) { plus += v - reference; reference = v; }
    else if (reference - v >= 3) { moins += reference - v; reference = v; }
  }
  return [plus, moins];
}

const moyenne = (valeurs, a, b, filtre = () => true) => {
  let somme = 0, n = 0;
  for (let i = a; i <= b; i++) if (valeurs[i] !== null && filtre(valeurs[i])) { somme += valeurs[i]; n++; }
  return n ? somme / n : null;
};

// Prépare ce qui ne dépend pas de la portion (lissages), puis calcule les indicateurs d'une portion [a, b] :
// { lignes: [[valeurs, libellé]] par paires « moyenne / maximum », complement: cadence, puissance, calories }.
export function preparerKpi(activite, defs, valeurs) {
  const s = activite.series;
  const mode = modeVitesse(activite.type);
  const vitesses = s.vitesse ? lisser(s.vitesse) : null;
  const altitudes = s.altitude ? lisser(s.altitude) : null;
  const pentesAbsolues = valeurs.pente?.map((v) => (v === null ? null : Math.abs(v)));
  const seuilMouvement = mode === 'allure_100m' ? 0.15 : 0.5;
  const defVitesse = defs.vitesse;
  const vitesseLue = (metresParSeconde) => {
    const v = defVitesse.vers(metresParSeconde);
    return v === null ? null : defVitesse.nombre(v);
  };
  const extremes = (serie, a, b) => {
    let mini = Infinity, maxi = -Infinity;
    for (let i = a; i <= b; i++) if (serie[i] !== null) { mini = Math.min(mini, serie[i]); maxi = Math.max(maxi, serie[i]); }
    return mini <= maxi ? [mini, maxi] : [null, null];
  };
  // « 12 / 34 unité » ; une valeur manquante s'écrit « – » ; rien si les deux manquent
  const paire = (premiere, seconde, unite) => (premiere === null && seconde === null ? null
    : `${premiere ?? '–'} / ${seconde ?? '–'}${unite ? ` ${unite}` : ''}`);

  return (a, b, entiere) => {
    const m = activite.mesures;
    const lignes = [];
    const ajouter = (valeur, libelle) => { if (valeur) lignes.push([valeur, libelle]); };
    let dist, mouvement, totale;
    if (entiere || !s.temps) {
      dist = activite.distance; mouvement = activite.duree; totale = activite.duree_totale;
    } else {
      dist = s.distance ? (s.distance[b] ?? 0) - (s.distance[a] ?? 0) : null;
      totale = s.temps[b] - s.temps[a];
      mouvement = 0;
      for (let i = a + 1; i <= b; i++) {
        const dt = s.temps[i] - s.temps[i - 1];
        if (dt <= PAUSE_MAX_S && (!vitesses || (vitesses[i] ?? 0) > seuilMouvement)) mouvement += dt;
      }
    }
    if (!entiere && !s.distance) return { lignes: [['pas de distance enregistrée', 'Portion']], complement: '' };
    ajouter([dist ? formatDistance(dist) : '–', mouvement ? formatDuree(mouvement) : '–', totale ? formatDuree(totale) : '–'].join(' / '),
      'Distance / durée mvt / totale');
    const vitesseMax = vitesses ? extremes(vitesses, a, b)[1] : null;
    ajouter(paire(dist && mouvement ? vitesseLue(dist / mouvement) : null, vitesseMax ? vitesseLue(vitesseMax) : null, defVitesse.unite),
      `${defVitesse.libelle} moy / max`);
    const fc = s.frequence_cardiaque;
    const fcMoyenne = entiere && m.fc_moyenne ? m.fc_moyenne : fc && moyenne(fc, a, b);
    const fcMax = entiere && m.fc_max ? m.fc_max : fc && extremes(fc, a, b)[1];
    ajouter(paire(fcMoyenne ? nombre(fcMoyenne) : null, fcMax ? nombre(fcMax) : null, 'bpm'), 'Fréq. card. moy / max');
    if (s.altitude) {
      const [mini, maxi] = extremes(s.altitude, a, b);
      ajouter(paire(mini === null ? null : nombre(mini), maxi === null ? null : nombre(maxi), 'm'), 'Altitude min / max');
    }
    if (altitudes) {
      const [plus, moins] = denivele(altitudes, a, b);
      ajouter(paire(`+${nombre(entiere && activite.denivele ? activite.denivele : plus)}`, `−${nombre(moins)}`, 'm'), 'D+ / D−');
    } else if (entiere && activite.denivele) {
      ajouter(`+${nombre(activite.denivele)} m`, 'D+');
    }
    if (pentesAbsolues) {
      const pente = moyenne(pentesAbsolues, a, b);
      const penteMax = extremes(pentesAbsolues, a, b)[1];
      ajouter(paire(pente === null ? null : nombre(pente), penteMax === null ? null : nombre(penteMax), '%'), 'Pente abs. moy / max');
    }
    const cadence = entiere && m.cadence_moyenne ? m.cadence_moyenne : s.cadence && moyenne(s.cadence, a, b, (v) => v > 0);
    const puissance = entiere && m.puissance_moyenne ? m.puissance_moyenne : s.puissance && moyenne(s.puissance, a, b, (v) => v > 0);
    const complement = [
      cadence ? `Cadence ${nombre(cadence)} /min` : null,
      puissance ? `Puissance ${nombre(puissance)} W` : null,
      entiere && m.calories ? `${nombre(m.calories)} kcal` : null,
    ].filter(Boolean).join(' · ');
    return { lignes, complement };
  };
}

// Palette JET : t de 0 (bleu) à 1 (rouge) → [r, g, b] de 0 à 255 (heatmap) ou couleur CSS.
export function jetRgb(t) {
  const c = (x) => Math.round(255 * Math.min(1, Math.max(0, x)));
  return [c(1.5 - Math.abs(4 * t - 3)), c(1.5 - Math.abs(4 * t - 2)), c(1.5 - Math.abs(4 * t - 1))];
}

export const jet = (t) => `rgb(${jetRgb(t).join(', ')})`;

const arrondi = (v, pas) => Math.round(v / pas) * pas;
function pasLisible(etendue) {
  const brut = etendue / 5;
  const puissance = 10 ** Math.floor(Math.log10(brut || 1));
  return [1, 2, 2.5, 5, 10].map((k) => k * puissance).find((p) => p >= brut) ?? puissance * 10;
}

// Teintes proposées pour les paliers, du plus bas au plus haut par défaut (le dégradé continu reste en JET).
export const TEINTES_PALIERS = [
  ['#0070C0', 'bleu'], ['#00B0F0', 'bleu clair'], ['#00B050', 'vert'], ['#92D050', 'vert clair'],
  ['#FFFF00', 'jaune'], ['#FFC000', 'orange'], ['#FF0000', 'rouge'], ['#C00000', 'rouge foncé'],
];

// Couleurs par défaut de `nombre` paliers : teintes réparties du bleu au rouge (sens inversé pour une allure).
function couleursParDefaut(nombre, inverse) {
  const derniere = TEINTES_PALIERS.length - 1;
  const couleurs = Array.from({ length: nombre }, (_, k) =>
    TEINTES_PALIERS[nombre === 1 ? 0 : Math.round((k * derniere) / (nombre - 1))][0]);
  return inverse ? couleurs.reverse() : couleurs;
}

// Coloration d'une variable (valeurs absolues pour la pente) : { bas, haut (continu) ou bas, seuils (paliers),
// couleur(v), couleurs des paliers pour la légende }.
// couleursEnregistrees : couleurs choisies pour ces paliers, retenues si leur nombre correspond.
export function coloration(cle, valeurs, def, mode, paliersEnregistres, zonesFc, couleursEnregistrees) {
  const bas = quantile(valeurs, 0.02), haut = quantile(valeurs, 0.98);
  const sens = (t) => (def.inverse ? 1 - t : t);
  if (mode === 'continu') {
    const etendue = haut - bas || 1;
    return { mode, bas, haut, couleur: (v) => jet(sens((v - bas) / etendue)) };
  }
  let seuils = paliersEnregistres ?? def.paliersDefaut;
  if (!seuils) {
    if (cle === 'frequence_cardiaque' && zonesFc) seuils = zonesFc;
    else {
      const pas = pasLisible(haut - bas);
      seuils = [];
      for (let v = arrondi(bas, pas) + pas; v < haut; v += pas) seuils.push(Math.round(v * 100) / 100);
      if (!seuils.length) seuils = [arrondi((bas + haut) / 2, pas)];
    }
  }
  const n = seuils.length;
  const couleurs = couleursEnregistrees?.length === n + 1 ? couleursEnregistrees : couleursParDefaut(n + 1, def.inverse);
  const classe = (v) => { let k = 0; while (k < n && v >= seuils[k]) k++; return k; };
  return { mode, bas, seuils, couleurs, couleur: (v) => couleurs[classe(v)] };
}

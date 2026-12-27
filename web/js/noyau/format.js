// Mise en forme : nombres, durées, dates et noms des types d'activité en français.
// Types Garmin Connect (activityType.typeKey) ; un type absent garde son nom, rendu lisible.
const TYPES = {
  cycling: 'Vélo', road_biking: 'Vélo de route', mountain_biking: 'VTT', gravel_cycling: 'Gravel',
  indoor_cycling: 'Vélo d’intérieur', virtual_ride: 'Vélo virtuel', e_bike_fitness: 'Vélo électrique',
  e_bike_mountain: 'VTT électrique', cyclocross: 'Cyclo-cross', bmx: 'BMX',
  lap_swimming: 'Natation en piscine', open_water_swimming: 'Natation en eau libre', swimming: 'Natation',
  resort_skiing: 'Ski alpin', resort_skiing_snowboarding: 'Ski alpin, snowboard', resort_snowboarding: 'Snowboard',
  backcountry_skiing: 'Ski de randonnée', backcountry_snowboarding: 'Splitboard', cross_country_skiing_ws: 'Ski de fond',
  skate_skiing_ws: 'Ski de fond skating', snow_shoe_ws: 'Raquettes',
  walking: 'Marche', casual_walking: 'Promenade', speed_walking: 'Marche rapide', hiking: 'Randonnée',
  mountaineering: 'Alpinisme', running: 'Course à pied', trail_running: 'Trail', treadmill_running: 'Course sur tapis',
  track_running: 'Course sur piste', indoor_running: 'Course en salle', horseback_riding: 'Équitation',
  breathwork: 'Respiration', strength_training: 'Renforcement musculaire', cardio_training: 'Cardio', yoga: 'Yoga',
  pilates: 'Pilates', hiit: 'Fractionné', indoor_rowing: 'Rameur', rowing: 'Aviron', kayaking: 'Kayak',
  stand_up_paddleboarding: 'Paddle', surfing: 'Surf', kiteboarding: 'Kitesurf', windsurfing: 'Planche à voile',
  sailing: 'Voile', rock_climbing: 'Escalade', bouldering: 'Bloc', indoor_climbing: 'Escalade en salle',
  multi_sport: 'Multisport', golf: 'Golf', tennis: 'Tennis', padel: 'Padel', other: 'Autre', uncategorized: 'Sans catégorie',
};

const personnalises = new Map();  // types personnalisés : libellés saisis par l'utilisateur

// À appeler avec la liste des types de /api/familles (leurs libellés personnalisés).
export function enregistrerLibelles(types) {
  personnalises.clear();
  for (const t of types) if (t.libelle) personnalises.set(t.type, t.libelle);
}

export const libelleType = (type) => personnalises.get(type) ?? TYPES[type]
  ?? type.replace(/_ws$/, '').replace(/_v2$/, '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

const entier = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function distance(metres) {
  const km = metres / 1000;
  return `${km < 100 ? decimal.format(km) : entier.format(km)} km`;
}

export function duree(secondes) {
  const minutes = Math.round(secondes / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${entier.format(Math.floor(minutes / 60))} h ${String(minutes % 60).padStart(2, '0')}`;
}

export const metres = (valeur) => `${entier.format(valeur)} m`;
export const nombre = (valeur) => entier.format(valeur);

// « AAAA-MM-JJTHH:MM:SS » (heure du lieu de l'activité) → affichage, sans conversion de fuseau.
const enDate = (debut) => new Date(`${debut.slice(0, 19)}Z`);
const formatCourt = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
const formatLong = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC',
});
const formatAbrege = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', year: '2-digit', timeZone: 'UTC' });
export const dateCourte = (debut) => formatCourt.format(enDate(debut));
export const dateAbregee = (debut) => formatAbrege.format(enDate(debut));  // « 07 déc. 26 »
export const dateLongue = (debut) => formatLong.format(enDate(debut));

// Date locale du navigateur → « AAAA-MM-JJ ».
export const jour = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Horodatage du serveur (secondes UTC) → heure locale du navigateur.
const formatMoment = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const moment = (secondes) => formatMoment.format(new Date(secondes * 1000));
export const heure = (secondes) => new Date(secondes * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

// Info-bulle de survol des cartes (Heatmap, page d'une activité) : sans bouton, pas fermée au clic, à 12 px du point, transparente
// au pointeur (style `.survol` d'app.css). classe : classe CSS en plus, pour la distinguer.
export const bulleSurvol = (classe = '') => new maplibregl.Popup({
  closeButton: false, closeOnClick: false, className: `survol ${classe}`.trim(), offset: 12,
});

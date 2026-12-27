// Balayage tactile entre les onglets (Traces, Heatmap, Stats, Entretien), sur le modèle de celsius : au doigt
// seulement, le contenu suit le doigt, puis passe à la page voisine au-delà d'un seuil de distance ou de
// vitesse ; aux extrémités il résiste et revient avec un léger rebond. Pas de balayage depuis une carte, un
// graphique, une fenêtre, un champ de saisie ou une poignée : glisser et pincer y gardent leur rôle.
import { mouvementReduit } from '../noyau/dom.js';

const CLE = 'tracker-balayage';                         // sens du dernier balayage, pour l'entrée de la page suivante
const SEUIL_DISTANCE = 0.25, SEUIL_VITESSE = 0.45;      // part de la largeur ; px/ms
const LENTEUR = 6;                                      // px de mouvement avant de décider du sens du geste
const EXCLUS = '.maplibregl-map, .carte, .carte-zones, canvas, .zone-graphique, dialog, input, select, textarea, '
  + '.poignee, .poignee-tri, .puce, .contenu-deroulant, [data-sans-balayage]';

// Résistance aux extrémités : le contenu avance de moins en moins (au plus un tiers de la largeur environ).
const elastique = (d, L) => (1 - 1 / (d * 0.55 / L + 1)) * L;

// Un parent qui défile horizontalement garde le geste (table large, liste).
function defileEnHorizontal(element) {
  for (let e = element; e && e !== document.body; e = e.parentElement) {
    const { overflowX } = getComputedStyle(e);
    if ((overflowX === 'auto' || overflowX === 'scroll') && e.scrollWidth > e.clientWidth + 1) return true;
  }
  return false;
}

export function activerBalayage() {
  const onglets = [...document.querySelectorAll('.onglets-page a')];
  const courant = onglets.findIndex((a) => a.getAttribute('aria-current') === 'page');
  const miseEnPage = document.querySelector('.mise-en-page');
  if (courant < 0 || !miseEnPage) return;
  const contenu = () => [...miseEnPage.children].filter((e) => !e.matches('.barre'));
  const animer = (images, options) => contenu().map((e) => e.animate(images, options));
  let balayage = null, enCours = false, clicBloqueJusqua = 0;

  // Entrée de la page : elle arrive du côté opposé au geste.
  let sens = 0;
  try {
    sens = Number(sessionStorage.getItem(CLE)) || 0;
    sessionStorage.removeItem(CLE);
  } catch { /* stockage de session indisponible : pas d'animation d'entrée */ }
  if (sens && !mouvementReduit.matches) {
    animer([{ transform: `translateX(${sens * 32}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
      { duration: 250, easing: 'cubic-bezier(.05, .7, .1, 1)' });
  }
  // Retour par l'historique (page restaurée en l'état) : tout remettre en place.
  addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    for (const element of contenu()) {
      element.getAnimations().forEach((a) => a.cancel());
      element.style.transform = element.style.opacity = '';
    }
    enCours = false;
  });

  const placer = (dx) => {
    const L = miseEnPage.clientWidth || 1;
    const voisin = onglets[courant + (dx < 0 ? 1 : -1)];
    const bord = dx === 0 || !voisin;
    const t = bord ? Math.sign(dx) * elastique(Math.abs(dx), L) : dx;
    for (const e of contenu()) {
      e.style.transform = t ? `translateX(${t}px)` : '';
      e.style.opacity = bord ? '' : String(1 - 0.35 * Math.min(1, Math.abs(t) / L));
    }
    return { t, bord, voisin };
  };

  const revenir = (depart, bord) => {
    const opacite = contenu()[0]?.style.opacity || 1;
    if (!mouvementReduit.matches && depart) {
      animer([{ transform: `translateX(${depart}px)`, opacity: opacite }, { transform: 'none', opacity: 1 }],
        { duration: bord ? 420 : 250, easing: bord ? 'cubic-bezier(.34, 1.45, .64, 1)' : 'cubic-bezier(.2, 0, 0, 1)' });
    }
    for (const e of contenu()) e.style.transform = e.style.opacity = '';
  };

  const partir = (voisin, direction, depart) => {
    const L = miseEnPage.clientWidth || 1;
    enCours = true;
    try { sessionStorage.setItem(CLE, String(direction)); } catch { /* sans effet : page suivante sans animation d'entrée */ }
    if (mouvementReduit.matches) { location.assign(voisin.href); return; }
    const sortie = animer([{ transform: `translateX(${depart}px)`, opacity: contenu()[0]?.style.opacity || 1 },
      { transform: `translateX(${-direction * L}px)`, opacity: 0 }],
    { duration: Math.max(90, Math.min(200, Math.abs(-direction * L - depart) / L * 260)), easing: 'cubic-bezier(.3, 0, .8, .15)', fill: 'forwards' });
    Promise.all(sortie.map((a) => a.finished.catch(() => {}))).then(() => location.assign(voisin.href));
  };

  document.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType === 'mouse' || !ev.isPrimary || enCours || onglets.length < 2) return;
    if (ev.target.closest(EXCLUS) || defileEnHorizontal(ev.target)) return;
    balayage = { id: ev.pointerId, x0: ev.clientX, y0: ev.clientY, dx: 0, parti: false, traces: [[ev.timeStamp, ev.clientX]] };
  });
  document.addEventListener('pointermove', (ev) => {
    const b = balayage;
    if (!b || ev.pointerId !== b.id) return;
    const dx = ev.clientX - b.x0, dy = ev.clientY - b.y0;
    if (!b.parti) {
      if (Math.abs(dx) < LENTEUR && Math.abs(dy) < LENTEUR) return;
      if (Math.abs(dy) >= Math.abs(dx)) { balayage = null; return; }   // défilement vertical : pas de balayage
      b.parti = true;
      b.x0 += Math.sign(dx) * LENTEUR;                                  // pas de saut au démarrage
      try { document.body.setPointerCapture(ev.pointerId); } catch { /* pointeur déjà relâché */ }
    }
    b.dx = ev.clientX - b.x0;
    b.traces.push([ev.timeStamp, ev.clientX]);
    while (b.traces.length > 2 && ev.timeStamp - b.traces[0][0] > 100) b.traces.shift();
    placer(b.dx);
  });
  const fin = (ev) => {
    const b = balayage;
    if (!b || ev.pointerId !== b.id) return;
    balayage = null;
    if (!b.parti) return;
    clicBloqueJusqua = performance.now() + 400;                         // pas de clic là où le doigt s'est posé
    const [t0, x0] = b.traces[0], [t1, x1] = b.traces[b.traces.length - 1];
    const vitesse = t1 > t0 ? (x1 - x0) / (t1 - t0) : 0;
    const { t, bord, voisin } = placer(b.dx);
    const L = miseEnPage.clientWidth || 1;
    const franchi = Math.abs(b.dx) > L * SEUIL_DISTANCE || (Math.abs(vitesse) > SEUIL_VITESSE && Math.sign(vitesse) === Math.sign(b.dx));
    if (ev.type === 'pointerup' && !bord && franchi) partir(voisin, b.dx < 0 ? 1 : -1, t);
    else revenir(t, bord);
  };
  document.addEventListener('pointerup', fin);
  document.addEventListener('pointercancel', fin);
  document.addEventListener('click', (ev) => {
    if (performance.now() < clicBloqueJusqua) { ev.stopPropagation(); ev.preventDefault(); }
  }, true);
}

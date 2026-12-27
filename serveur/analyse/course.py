"""Course de la heatmap : portion d'une trace à partir de son premier passage près d'un point, avec ses temps.

Le point cliqué (à quelques pixels près : des dizaines de mètres en vue large) est d'abord calé sur la trace la plus proche
(`caler`, géométries à 3 m près), dans la tolérance du clic.

Le départ est sur le premier passage (le plus tôt) à `rayon_m` au plus du point, en son point le plus proche du point, au pied de la
perpendiculaire (temps interpolé) : les traces partent du même endroit, même échantillonnées tous les 50 m. Ce passage finit à la
sortie du rayon, ou dès que la trace s'est éloignée de plus de RECUL_MAX_M de son point le plus proche : un passage suivant (boucle,
tour de piste, longueur de bassin, demi-tour) ne compte pas, même plus près du point et sans être sorti du rayon. Les points suivants sont ceux des géométries
(`geometrie.morceaux` : invalides et doublons consécutifs retirés, coupure au-delà de ECART_MAX_M), chacun avec son temps depuis le
départ (`temps`) et son temps en mouvement depuis le départ (`mouvement`, analyse/mouvement.py), en secondes entières.
"""

import itertools
import math

from analyse import geometrie
from analyse.mouvement import cumul_mouvement

NIVEAU_CALAGE = 2              # géométries simplifiées à 3 m (geometrie.TOLERANCES_M)
TOLERANCE_MAX_M = 2000.0       # tolérance de calage acceptée (clic de 7 px en vue large)
RECUL_MAX_M = 5.0              # éloignement qui finit un passage ; en dessous, tremblement du GPS pendant l'approche
_METRES_PAR_DEGRE = 6_371_000.0 * math.pi / 180


def _metres_par_degre_lng(centre: tuple[float, float]) -> float:
    return _METRES_PAR_DEGRE * math.cos(math.radians(centre[0]))


def _pied(ax: float, ay: float, bx: float, by: float, rayon_m: float) -> tuple[float, float, float, float] | None:
    """Pied de la perpendiculaire du centre (origine, en mètres) au segment a → b : (fraction, écart, x, y) ; None si le segment
    est d'emblée hors du carré de côté 2 × rayon_m autour du centre, ou s'il dépasse ECART_MAX_M (saut : perte de signal)."""
    if (ax > rayon_m and bx > rayon_m) or (ax < -rayon_m and bx < -rayon_m) \
            or (ay > rayon_m and by > rayon_m) or (ay < -rayon_m and by < -rayon_m):
        return None
    dx, dy = bx - ax, by - ay
    longueur2 = dx * dx + dy * dy
    if longueur2 > geometrie.ECART_MAX_M ** 2:
        return None
    f = 0.0 if not longueur2 else min(1.0, max(0.0, -(ax * dx + ay * dy) / longueur2))
    x, y = ax + f * dx, ay + f * dy
    return f, math.hypot(x, y), x, y


def caler(polylignes, centre: tuple[float, float], tolerance_m: float) -> tuple[float, float] | None:
    """Point des traces (polylignes encodées, morceaux séparés par SEPARATEUR) le plus proche du centre (lat, lng), à
    tolerance_m au plus : (lat, lng), ou None."""
    kx = _metres_par_degre_lng(centre)
    meilleur = None  # (écart, x, y)
    for polyligne in polylignes:
        for morceau in polyligne.split(geometrie.SEPARATEUR):
            precedent = None
            for lat, lng in geometrie.decoder(morceau):
                point = ((lng - centre[1]) * kx, (lat - centre[0]) * _METRES_PAR_DEGRE)
                pied = precedent and _pied(*precedent, *point, tolerance_m)
                if pied and pied[1] <= tolerance_m and (meilleur is None or pied[1] < meilleur[0]):
                    meilleur = pied[1:]
                precedent = point
    return None if meilleur is None else (centre[0] + meilleur[2] / _METRES_PAR_DEGRE, centre[1] + meilleur[1] / kx)


def _premier_passage(positions: list, temps: list, centre: tuple[float, float], rayon_m: float) -> tuple[int, int, float] | None:
    """(i, j, f) : point du premier passage à rayon_m au plus du centre le plus proche de lui, sur le segment positions[i] →
    positions[j] (points consécutifs avec position et temps) à la fraction f ; None sans passage. Le passage suit les segments
    tant qu'ils restent à rayon_m sans s'éloigner de plus de RECUL_MAX_M de leur point le plus proche. Coordonnées
    brutes, segments loin du centre écartés d'emblée (la plupart des candidates ne passent pas au point)."""
    kx = _metres_par_degre_lng(centre)
    precedent, meilleur = None, None  # (indice, x, y) ; (écart, i, j, f)
    for j, p in enumerate(positions):
        if not p or p[0] is None or p[1] is None or temps[j] is None:
            continue
        bx, by = (p[1] - centre[1]) * kx, (p[0] - centre[0]) * _METRES_PAR_DEGRE
        pied = precedent and _pied(*precedent[1:], bx, by, rayon_m)
        if pied and pied[1] <= rayon_m:
            if meilleur is None or pied[1] < meilleur[0]:
                meilleur = (pied[1], precedent[0], j, pied[0])
            if math.hypot(bx, by) > meilleur[0] + RECUL_MAX_M:  # la trace s'éloigne : un retour serait un autre passage
                break
        elif meilleur is not None:  # sortie du disque : fin du premier passage
            break
        precedent = (j, bx, by)
    return None if meilleur is None else meilleur[1:]


def portion_depuis(series: dict, centre: tuple[float, float], rayon_m: float) -> dict | None:
    """Séries décodées → {polyligne, temps, mouvement} de la portion qui suit le premier passage près du centre (lat, lng), ou
    None (pas de positions, de temps, ou de passage)."""
    positions, temps = series.get("latlng") or [], series.get("temps") or []
    if not positions or len(temps) != len(positions):
        return None
    passage = _premier_passage(positions, temps, centre, rayon_m)
    if passage is None:
        return None
    i, j, f = passage
    mouvement = cumul_mouvement(temps, series.get("distance"), series.get("vitesse"))

    def interpole(a, b):
        return a + f * (b - a)

    t0, m0 = interpole(temps[i], temps[j]), interpole(mouvement[i], mouvement[j])
    depart = (interpole(positions[i][0], positions[j][0]), interpole(positions[i][1], positions[j][1]))
    # morceaux continus comme geometrie.morceaux (doublons consécutifs retirés, coupure au-delà de ECART_MAX_M), en 1e-5 degré
    # entiers, chaque point avec ses temps depuis le départ
    ky = _METRES_PAR_DEGRE * 1e-5
    kx = ky * math.cos(math.radians(centre[0]))
    saut2 = geometrie.ECART_MAX_M ** 2
    parties, courant, dernier = [], [], None
    suite = zip(positions[j:], temps[j:], mouvement[j:])
    for p, t, m in itertools.chain([(depart, t0, m0)], suite):
        if not p or p[0] is None or p[1] is None or t is None:
            continue
        q = (round(p[0] * 1e5), round(p[1] * 1e5))
        if q == dernier or q == (0, 0):
            continue
        if dernier and ((q[0] - dernier[0]) * ky) ** 2 + ((q[1] - dernier[1]) * kx) ** 2 > saut2:
            parties.append(courant)
            courant = []
        courant.append((q, round(t - t0), round(m - m0)))
        dernier = q
    parties = [partie for partie in parties + [courant] if len(partie) >= 2]
    if not parties:
        return None
    return {"polyligne": geometrie.SEPARATEUR.join(geometrie.encoder_entiers([p for p, _, _ in partie]) for partie in parties),
            "temps": [t for partie in parties for _, t, _ in partie],
            "mouvement": [m for partie in parties for _, _, m in partie]}

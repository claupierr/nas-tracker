"""Découpage d'une activité : ne garder qu'une portion continue de la trace (début et fin retirés).

Fonctions pures : elles reçoivent les séries et rendent les séries découpées avec les champs de l'activité à
recalculer. La base n'est touchée que par `stockage.rogner`.
"""

import bisect
from datetime import datetime, timedelta

from analyse import geometrie
from analyse.mouvement import cumul_mouvement
from sources.lecture_gpx import denivele_positif

POINTS_MIN = 10   # en dessous, la trace n'aurait plus de sens


def _distance_positions(positions: list) -> float:
    """Longueur de la trace d'après les seules positions (séries sans distance cumulée)."""
    total, avant = 0.0, None
    for point in positions:
        if not point or point[0] is None or point[1] is None:
            continue
        if avant is not None:
            pas = geometrie.distance_m(avant, point)
            if pas <= geometrie.ECART_MAX_M:   # saut (perte de signal) : ni distance ni vitesse
                total += pas
        avant = point
    return total


def _duree_mouvement(temps: list, distance: list | None, vitesse: list | None) -> int:
    """Secondes en mouvement (règle commune : analyse/mouvement.py)."""
    return int(cumul_mouvement(temps, distance, vitesse)[-1])


def rogner(series: dict, debut_s: float, fin_s: float, debut_utc: int, debut_local: str) -> tuple[dict, dict]:
    """Garde les points dont le temps (secondes depuis le départ) est dans [debut_s, fin_s].

    → (séries découpées, remises à zéro à la nouvelle origine ; champs recalculés : debut_utc, debut_local,
    distance, duree, duree_totale, denivele). ValueError si la portion est invalide ou ne retire rien.
    """
    temps = series.get("temps")
    if not temps:
        raise ValueError("Cette activité n'a pas de séries : rien à rogner")
    n = len(temps)
    i, j = bisect.bisect_left(temps, debut_s), bisect.bisect_right(temps, fin_s) - 1
    if j - i + 1 < POINTS_MIN:
        raise ValueError(f"La portion gardée doit compter au moins {POINTS_MIN} points")
    if i == 0 and j == n - 1:
        raise ValueError("Rien à retirer : la portion est la trace entière")
    coupees = {}
    for cle, valeurs in series.items():
        if not isinstance(valeurs, list):
            coupees[cle] = valeurs
        elif len(valeurs) != n:
            raise ValueError(f"Série « {cle} » incohérente avec le temps")
        else:
            coupees[cle] = valeurs[i:j + 1]
    positions = coupees.get("latlng")
    if positions and geometrie.construire(positions) is None:
        raise ValueError("Aucune position utilisable dans cette portion")

    decalage = temps[i]
    coupees["temps"] = [t - decalage for t in coupees["temps"]]
    cumul = coupees.get("distance")
    if cumul:
        origine = next((d for d in cumul if d is not None), 0.0)
        cumul = coupees["distance"] = [None if d is None else round(d - origine, 1) for d in cumul]
        distance = next((d for d in reversed(cumul) if d is not None), 0.0)
    else:
        distance = _distance_positions(positions or [])
    debut = datetime.fromisoformat(debut_local) + timedelta(seconds=decalage)
    return coupees, {
        "debut_utc": debut_utc + int(decalage), "debut_local": debut.strftime("%Y-%m-%dT%H:%M:%S"),
        "distance": round(distance, 1), "duree": _duree_mouvement(coupees["temps"], cumul, coupees.get("vitesse")),
        "duree_totale": int(coupees["temps"][-1]), "denivele": round(denivele_positif(coupees.get("altitude") or [])),
    }

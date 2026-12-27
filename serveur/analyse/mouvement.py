"""Temps en mouvement, règle commune au rognage (durée d'une activité) et à la course de la heatmap.

Un intervalle entre deux points compte s'il dure plus de 0 et au plus PAUSE_MAX_S, et si la vitesse y dépasse VITESSE_MOUVEMENT
(série de vitesse, sinon distance cumulée) : règle de la lecture des GPX. Sans vitesse ni distance, tout compte (temps écoulé).
"""

from sources.lecture_gpx import PAUSE_MAX_S, VITESSE_MOUVEMENT


def cumul_mouvement(temps: list, distance: list | None, vitesse: list | None) -> list:
    """Temps en mouvement cumulé à chaque point (secondes, 0 au premier point)."""
    if not distance and not vitesse:
        return [t - temps[0] for t in temps]
    cumul, duree = [0], 0
    for k in range(1, len(temps)):
        dt = temps[k] - temps[k - 1]
        if 0 < dt <= PAUSE_MAX_S:
            v = vitesse[k] if vitesse else None
            if v is None and distance and distance[k] is not None and distance[k - 1] is not None:
                v = (distance[k] - distance[k - 1]) / dt
            if v is not None and v > VITESSE_MOUVEMENT:
                duree += dt
        cumul.append(duree)
    return cumul

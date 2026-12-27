"""Lecture d'un fichier GPX (export Strava ou autre) → activité au format commun et séries de mesures.

Positions, altitude et heure de chaque point ; fréquence cardiaque et cadence si le fichier les porte
(extension Garmin TrackPointExtension). Distance, vitesse, durées et dénivelé sont calculés.
"""

import hashlib
import xml.etree.ElementTree as ET
from datetime import datetime
from zoneinfo import ZoneInfo

from analyse import geometrie

PAUSE_MAX_S = 30        # au-delà, l'intervalle n'est pas compté comme du mouvement
VITESSE_MOUVEMENT = 0.5  # m/s
SEUIL_DENIVELE_M = 3.0


def _local(balise: str) -> str:
    return balise.rsplit("}", 1)[-1]


def _horodatage(texte: str) -> float:
    return datetime.fromisoformat(texte.strip().replace("Z", "+00:00")).timestamp()


def denivele_positif(altitudes: list) -> float:
    """Dénivelé positif : altitude lissée sur 5 points, puis seuil de SEUIL_DENIVELE_M contre le bruit du capteur."""
    connues = [a for a in altitudes if a is not None]
    lissees = [sum(connues[max(0, i - 2):i + 3]) / len(connues[max(0, i - 2):i + 3]) for i in range(len(connues))]
    plus, reference = 0.0, None
    for valeur in lissees:
        if reference is None:
            reference = valeur
        elif valeur - reference >= SEUIL_DENIVELE_M:
            plus, reference = plus + valeur - reference, valeur
        elif reference - valeur >= SEUIL_DENIVELE_M:
            reference = valeur
    return plus


def lire(contenu: bytes, type_: str, fuseau: str) -> tuple[dict, dict]:
    """→ (activité au format commun, séries). ValueError si le fichier est illisible ou sans points datés."""
    try:
        racine = ET.fromstring(contenu)
    except ET.ParseError as erreur:
        raise ValueError(f"XML illisible ({erreur})") from None
    points, nom = [], None
    for element in racine.iter():
        balise = _local(element.tag)
        if balise == "name" and nom is None and element.text:
            nom = element.text.strip()
        if balise != "trkpt":
            continue
        point = {"lat": float(element.get("lat")), "lng": float(element.get("lon"))}
        for enfant in element.iter():
            local = _local(enfant.tag)
            if local == "ele" and enfant.text:
                point["alt"] = float(enfant.text)
            elif local == "time" and enfant.text:
                point["t"] = _horodatage(enfant.text)
            elif local == "hr" and enfant.text:
                point["fc"] = float(enfant.text)
            elif local == "cad" and enfant.text:
                point["cad"] = float(enfant.text)
        if "t" in point:
            points.append(point)
    if len(points) < 2:
        raise ValueError("moins de deux points datés")
    points.sort(key=lambda p: p["t"])
    debut = points[0]["t"]

    distances, vitesses, total = [0.0], [0.0], 0.0
    for avant, apres in zip(points, points[1:]):
        pas = geometrie.distance_m((avant["lat"], avant["lng"]), (apres["lat"], apres["lng"]))
        if pas > geometrie.ECART_MAX_M:
            pas = 0.0  # saut (perte de signal) : ni distance ni vitesse
        dt = apres["t"] - avant["t"]
        total += pas
        distances.append(round(total, 1))
        vitesses.append(round(pas / dt, 2) if dt > 0 else 0.0)

    mouvement = sum(apres["t"] - avant["t"] for avant, apres, v in zip(points, points[1:], vitesses[1:])
                    if apres["t"] - avant["t"] <= PAUSE_MAX_S and v > VITESSE_MOUVEMENT)
    series = {"temps": [round(p["t"] - debut) for p in points],
              "latlng": [[round(p["lat"], 6), round(p["lng"], 6)] for p in points],
              "distance": distances, "vitesse": vitesses}
    for cle, champ in (("altitude", "alt"), ("frequence_cardiaque", "fc"), ("cadence", "cad")):
        if any(champ in p for p in points):
            series[cle] = [p.get(champ) for p in points]
    local = datetime.fromtimestamp(debut, ZoneInfo(fuseau))
    activite = {
        "id_source": hashlib.sha1(contenu).hexdigest(), "nom": nom or f"Import GPX du {local:%d/%m/%Y}",
        "type": type_, "debut_utc": int(debut), "debut_local": local.strftime("%Y-%m-%dT%H:%M:%S"),
        "distance": round(total, 1), "duree": int(mouvement), "duree_totale": int(points[-1]["t"] - debut),
        "denivele": round(denivele_positif([p.get("alt") for p in points])), "series_possibles": True, "mesures": {}, "brut": {"fichier": "gpx"},
    }
    return activite, series

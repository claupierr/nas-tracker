"""Export d'une activité en GPX 1.1 (position, altitude, heure ; fréquence cardiaque et cadence en extension Garmin).

Un seul segment (`trkseg`) avec tous les points : la coupure au-delà de 500 m n'est qu'une règle d'affichage
de tracker, et beaucoup d'applications (Garmin Connect notamment) ne lisent que le premier segment d'une trace.
"""

from datetime import datetime, timezone
from xml.sax.saxutils import escape, quoteattr

ENTETE = ('<?xml version="1.0" encoding="UTF-8"?>\n'
          '<gpx version="1.1" creator="tracker" xmlns="http://www.topografix.com/GPX/1/1" '
          'xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">\n')


def _heure(secondes: float) -> str:
    return datetime.fromtimestamp(secondes, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def gpx(activite: dict) -> str:
    series = activite["series"]
    positions = series.get("latlng") or []
    temps = series.get("temps") or []
    altitudes = series.get("altitude") or []
    frequences = series.get("frequence_cardiaque") or []
    cadences = series.get("cadence") or []

    def valeur(liste: list, i: int):
        return liste[i] if i < len(liste) else None

    lignes = [ENTETE, f"<metadata><time>{_heure(activite['debut_utc'])}</time></metadata>\n",
              f"<trk><name>{escape(activite['nom'])}</name><type>{escape(activite['type'])}</type>\n<trkseg>\n"]
    for i, position in enumerate(positions):
        if not position:
            continue
        point = [f"<trkpt lat={quoteattr(str(position[0]))} lon={quoteattr(str(position[1]))}>"]
        if valeur(altitudes, i) is not None:
            point.append(f"<ele>{altitudes[i]}</ele>")
        if valeur(temps, i) is not None:
            point.append(f"<time>{_heure(activite['debut_utc'] + temps[i])}</time>")
        extensions = "".join(f"<gpxtpx:{balise}>{round(v)}</gpxtpx:{balise}>" for balise, v in
                             (("hr", valeur(frequences, i)), ("cad", valeur(cadences, i))) if v is not None)
        if extensions:
            point.append(f"<extensions><gpxtpx:TrackPointExtension>{extensions}</gpxtpx:TrackPointExtension></extensions>")
        lignes.append("".join(point) + "</trkpt>\n")
    lignes.append("</trkseg>\n</trk>\n</gpx>\n")
    return "".join(lignes)

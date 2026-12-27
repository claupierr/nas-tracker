"""Lecture des fichiers FIT avec le SDK officiel de Garmin (`garmin-fit-sdk`).

Une série par grandeur, alignées sur les enregistrements (`record`) : la même position dans chaque
liste correspond au même instant ; None quand l'appareil n'a rien mesuré à cet instant.
"""

import io
import zipfile

from garmin_fit_sdk import Decoder, Stream

DEGRES_PAR_SEMICERCLE = 180 / 2**31


def depuis_archive(contenu: bytes) -> dict | None:
    """Archive ZIP de Garmin Connect → séries du premier fichier FIT, None s'il n'y en a pas."""
    with zipfile.ZipFile(io.BytesIO(contenu)) as archive:
        noms = [n for n in archive.namelist() if n.lower().endswith(".fit")]
        return series(archive.read(noms[0])) if noms else None


def _colonne(enregistrements: list[dict], cles: tuple[str, ...], chiffres: int) -> list | None:
    valeurs = []
    for e in enregistrements:
        valeur = next((e[c] for c in cles if e.get(c) is not None), None)
        valeurs.append(None if valeur is None else round(float(valeur), chiffres))
    return valeurs if any(v is not None for v in valeurs) else None


def series(donnees: bytes) -> dict:
    """Fichier FIT → {grandeur: [valeurs]} ; vide si le fichier n'a aucun enregistrement daté."""
    decodeur = Decoder(Stream.from_byte_array(bytearray(donnees)))
    if not decodeur.is_fit():
        raise ValueError("ce n'est pas un fichier FIT")
    messages, _erreurs = decodeur.read(convert_datetimes_to_dates=False)  # fichier tronqué : ce qui a été lu
    enregistrements = [e for e in messages.get("record_mesgs", []) if e.get("timestamp") is not None]
    if not enregistrements:
        return {}
    debut = enregistrements[0]["timestamp"]
    positions = [[round(e["position_lat"] * DEGRES_PAR_SEMICERCLE, 6), round(e["position_long"] * DEGRES_PAR_SEMICERCLE, 6)]
                 if e.get("position_lat") is not None and e.get("position_long") is not None else None
                 for e in enregistrements]
    resultat = {
        "temps": [e["timestamp"] - debut for e in enregistrements],
        "latlng": positions if any(positions) else None,
        "altitude": _colonne(enregistrements, ("enhanced_altitude", "altitude"), 1),
        "distance": _colonne(enregistrements, ("distance",), 1),
        "vitesse": _colonne(enregistrements, ("enhanced_speed", "speed"), 2),
        "frequence_cardiaque": _colonne(enregistrements, ("heart_rate",), 0),
        "cadence": _colonne(enregistrements, ("cadence",), 0),
        "puissance": _colonne(enregistrements, ("power",), 0),
        "temperature": _colonne(enregistrements, ("temperature",), 0),
    }
    return {cle: valeurs for cle, valeurs in resultat.items() if valeurs is not None}

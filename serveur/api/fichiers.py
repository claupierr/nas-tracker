"""Route d'import de fichiers GPX."""

import sqlite3

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

import stockage
from sources import lecture_gpx

from .commun import U, base

routeur = APIRouter()


TAILLE_GPX_MAX = 30 * 1024 * 1024


@routeur.post("/api/gpx")
def importer_gpx(fichiers: list[UploadFile] = File(...), type_: str = Form(..., alias="type"),
                 connexion: sqlite3.Connection = Depends(base)):
    """Lot de fichiers GPX d'un même type ; doublons (même fichier, ou départ à 2 min près) écartés."""
    if type_ not in {t["type"] for t in stockage.familles(connexion, U)["types"]}:
        raise HTTPException(400, "Type inconnu")
    fuseau = stockage.lire_reglages(connexion, U)["application"]["fuseau"]
    bilan = {"importees": 0, "doublons": 0, "erreurs": []}
    for fichier in fichiers:
        try:
            contenu = fichier.file.read(TAILLE_GPX_MAX + 1)
            if len(contenu) > TAILLE_GPX_MAX:
                raise ValueError("fichier de plus de 30 Mo")
            activite, series = lecture_gpx.lire(contenu, type_, fuseau)
        except ValueError as erreur:
            bilan["erreurs"].append({"fichier": fichier.filename, "message": str(erreur)})
            continue
        bilan["importees" if stockage.importer_fichier(connexion, U, activite, series) else "doublons"] += 1
    return bilan

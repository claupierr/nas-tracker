"""Outils communs des routes : connexion à la base par requête, réponses versionnées (ETag), erreurs."""

from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse, Response

import configuration
import stockage
from coffre import Coffre


U = stockage.UTILISATEUR
coffre = Coffre(configuration.COFFRE)


def base():
    connexion = stockage.ouvrir(configuration.BASE)
    try:
        yield connexion
    finally:
        connexion.close()


def json_versionne(request: Request, etiquette: str, produire) -> Response:
    etiquette = f'"{etiquette}"'
    if request.headers.get("if-none-match") == etiquette:
        return Response(status_code=304, headers={"ETag": etiquette})
    return JSONResponse(produire(), headers={"ETag": etiquette, "Cache-Control": "no-cache"})


def erreur_requete(erreur: Exception) -> HTTPException:
    return HTTPException(404 if isinstance(erreur, LookupError) else 400, str(erreur))

"""Serveur web : pages, API JSON, clé Garmin et lancement des imports.

L'affichage ne lit que la base ; seul l'import (bouton) s'adresse à la source.
Sans mot de passe : réservé à un réseau privé (réseau local de confiance, VPN) ; les écritures venues d'un autre site sont refusées.
"""

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import PlainTextResponse
from fastapi.staticfiles import StaticFiles

import configuration
import stockage
from api import activites, carnet, familles, fichiers, garmin, reglages
from api.commun import coffre  # noqa: F401 (fichier des secrets, utilisé aussi par les tests)
from api.garmin import importateur  # noqa: F401 (import en arrière-plan, utilisé aussi par les tests)


@asynccontextmanager
async def cycle_de_vie(_app):
    stockage.initialiser(configuration.BASE)
    yield


# Défense en profondeur : scripts et styles du site seulement (MapLibre : fils en blob:), tuiles en https:,
# aucune inclusion de la page dans un cadre.
ENTETES_SECURITE = {
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                               "img-src 'self' data: blob: https:; connect-src 'self' https:; worker-src blob:; "
                               "child-src blob:; object-src 'none'; base-uri 'none'; form-action 'self'; "
                               "frame-ancestors 'none'",
    "X-Content-Type-Options": "nosniff",
}

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=cycle_de_vie)
# gzip niveau 1 (9 par défaut) : traces de la heatmap (6,2 Mo) compressées en 0,4 s au lieu de 1,8 s sur le Celeron, 3,3 Mo au lieu
# de 3,1 ; une fois par version des données (ETag : 304 ensuite)
app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=1)


@app.middleware("http")
async def garde(request: Request, appel):
    if request.method not in ("GET", "HEAD") and \
            request.headers.get("sec-fetch-site", "same-origin") not in ("same-origin", "none"):
        return PlainTextResponse("Requête venue d'un autre site : refusée", status_code=403)
    reponse = await appel(request)
    reponse.headers.update(ENTETES_SECURITE)
    if not request.url.path.startswith("/api/"):
        reponse.headers["Cache-Control"] = "no-cache"  # pages et scripts revalidés à chaque chargement
    return reponse


# Routes de l'API (paquet `api`, un module par domaine), puis les pages et scripts de `web/`.
for module in (activites, familles, carnet, fichiers, reglages, garmin):
    app.include_router(module.routeur)

app.mount("/", StaticFiles(directory=configuration.WEB, html=True), name="web")

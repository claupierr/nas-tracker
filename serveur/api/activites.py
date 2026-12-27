"""Routes des activités : santé, listes, traces, course de la heatmap, détail, export GPX, reclassement, rognage."""

import math
import sqlite3
import time

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from fastapi.responses import PlainTextResponse, Response

import stockage
from analyse import course, export_gpx
from analyse import geometrie
from sources import source_garmin

from .commun import U, base, erreur_requete, json_versionne

routeur = APIRouter()

RAYON_COURSE_DEFAUT_M = stockage.REGLAGES_DEFAUT["heatmap"]["course"]["rayon"]  # page ouverte avant la V3.9 : rayon non envoyé


# --- Santé et données -----------------------------------------------------------------------------

@routeur.get("/sante", response_class=PlainTextResponse)
def sante(connexion: sqlite3.Connection = Depends(base)):
    stockage.version(connexion)
    return "ok"


@routeur.get("/api/activites")
def lister_activites(request: Request, connexion: sqlite3.Connection = Depends(base)):
    version = stockage.version(connexion)
    return json_versionne(request, f"a{version}", lambda: {
        "version": version,
        "champs": ["id", "nom", "type", "debut", "distance", "duree", "denivele", "emprise", "duree_totale"],
        "lignes": stockage.activites(connexion, U)})


@routeur.get("/api/traces")
def lister_traces(request: Request, niveau: int = 0, ids: str = "", connexion: sqlite3.Connection = Depends(base)):
    if not 0 <= niveau < geometrie.NIVEAUX:
        raise HTTPException(400, "Niveau inconnu")
    if not ids:
        version = stockage.version(connexion)
        return json_versionne(request, f"t{version}-{niveau}", lambda: stockage.traces(connexion, U, niveau))
    try:
        liste = [int(i) for i in ids.split(",")]
    except ValueError:
        raise HTTPException(400, "Identifiants invalides") from None
    if len(liste) > 500:
        raise HTTPException(400, "500 activités au plus par requête")
    return stockage.traces(connexion, U, niveau, liste)


@routeur.get("/api/course")
def lire_course(lat: float, lng: float, tolerance: float = 0.0, rayon: float = RAYON_COURSE_DEFAUT_M,
                connexion: sqlite3.Connection = Depends(base)):
    """Traces qui passent à rayon mètres au plus du point, chacune à partir de son premier passage : {id: {polyligne, temps,
    mouvement}} (analyse/course.py). tolerance (m) : le point est d'abord calé sur la trace la plus proche à cette distance au
    plus (clic à quelques pixels près) ; aucune : {}."""
    if not (-90 <= lat <= 90 and -180 <= lng <= 180 and 0 <= tolerance <= course.TOLERANCE_MAX_M
            and stockage.RAYON_COURSE[0] <= rayon <= stockage.RAYON_COURSE[1]):
        raise HTTPException(400, "Point, tolérance ou rayon invalide")
    debut = time.perf_counter()

    def marges(metres: float) -> tuple[float, float]:  # en degrés de latitude et de longitude
        return metres / 111_320, metres / 111_320 / max(math.cos(math.radians(lat)), 0.01)
    centre = (lat, lng)
    if tolerance:
        centre = course.caler(stockage.traces_autour(connexion, U, course.NIVEAU_CALAGE, lat, lng, *marges(tolerance)),
                              centre, tolerance)
        if centre is None:
            return {}
    candidats, portions = 0, {}
    for identifiant, series in stockage.candidats_course(connexion, U, *centre, *marges(rayon)):
        candidats += 1
        portion = course.portion_depuis(series, centre, rayon)
        if portion:
            portions[identifiant] = portion
    print(f"course : {len(portions)} traces sur {candidats} candidates à {rayon:.0f} m, "
          f"calage {geometrie.distance_m((lat, lng), centre):.0f} m, {time.perf_counter() - debut:.2f} s", flush=True)
    return portions


@routeur.get("/api/activites/{identifiant}")
def lire_activite(identifiant: int, connexion: sqlite3.Connection = Depends(base)):
    activite = stockage.activite(connexion, U, identifiant)
    if activite is None:
        raise HTTPException(404, "Activité introuvable")
    activite["lien"] = source_garmin.lien(activite["id_source"]) if activite["source"] == "garmin" else None
    activite["zones_fc"] = stockage.zones_fc(connexion)
    return activite


@routeur.get("/api/activites/{identifiant}/gpx")
def exporter_gpx(identifiant: int, connexion: sqlite3.Connection = Depends(base)):
    activite = stockage.activite(connexion, U, identifiant)
    if activite is None or not activite["series"].get("latlng"):
        raise HTTPException(404, "Activité sans trace")
    nom = f"{activite['debut'][:10]}_{activite['type']}_{identifiant}.gpx"
    return Response(export_gpx.gpx(activite), media_type="application/gpx+xml",
                    headers={"Content-Disposition": f'attachment; filename="{nom}"'})


@routeur.put("/api/activites/{identifiant}/type")
def reclasser(identifiant: int, corps: dict = Body(...), connexion: sqlite3.Connection = Depends(base)):
    """Type choisi par l'utilisateur ; `null` : retour au type de la source."""
    try:
        stockage.reclasser(connexion, U, identifiant, corps.get("type"))
    except (ValueError, LookupError) as erreur:
        raise erreur_requete(erreur) from None
    return {"type": corps.get("type")}


@routeur.put("/api/activites/{identifiant}/rogner")
def rogner(identifiant: int, corps: dict = Body(...), connexion: sqlite3.Connection = Depends(base)):
    """Ne garde que la portion de la trace comprise entre `debut` et `fin` (secondes depuis le départ) ; irréversible."""
    debut, fin = corps.get("debut"), corps.get("fin")
    if not all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in (debut, fin)):
        raise HTTPException(400, "Début et fin attendus, en secondes")
    try:
        return stockage.rogner(connexion, U, identifiant, debut, fin)
    except (ValueError, LookupError) as erreur:
        raise erreur_requete(erreur) from None

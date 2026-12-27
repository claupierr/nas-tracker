"""Routes Garmin : clé API personnelle (jamais renvoyée au navigateur), synchronisation complète, imports."""

import sqlite3
import time

from fastapi import APIRouter, Body, Depends, HTTPException

import configuration
import stockage
from importation import Importateur
from sources import source_garmin
from sources.source import ErreurSource

from .commun import U, base, coffre

routeur = APIRouter()


# --- Clé API personnelle Garmin (jamais renvoyée au navigateur) -----------------------------------

def _cle_garmin() -> str | None:
    return coffre.lire().get("utilisateurs", {}).get(str(U), {}).get("cle")


def _fabrique_source(en_pause):
    cle = _cle_garmin()
    if not cle:
        raise ErreurSource("Aucune clé API Garmin : l'enregistrer dans Paramètres, onglet Données")
    return source_garmin.SourceGarmin(cle, en_pause)


importateur = Importateur(configuration.BASE, U, _fabrique_source)


@routeur.get("/api/garmin")
def etat_garmin():
    fiche = coffre.lire().get("utilisateurs", {}).get(str(U), {})
    return {"cle": bool(fiche.get("cle")), "enregistree": fiche.get("enregistree"), "page_cle": source_garmin.PAGE_CLE}


@routeur.put("/api/garmin/cle")
def enregistrer_cle(corps: dict = Body(...)):
    """La clé n'est gardée qu'une fois acceptée par Garmin (échange contre un jeton d'accès)."""
    cle = str(corps.get("cle") or "").strip()
    if not 16 <= len(cle) <= 2000 or not cle.isprintable() or " " in cle:
        raise HTTPException(400, "Clé invalide : la copier d'un seul tenant depuis Garmin Connect")
    try:
        source_garmin.obtenir_jeton(cle)
    except ErreurSource as erreur:
        raise HTTPException(400, str(erreur)) from None

    def ranger(contenu: dict) -> dict:
        contenu.setdefault("utilisateurs", {})[str(U)] = {"cle": cle, "enregistree": int(time.time())}
        return contenu

    coffre.modifier(ranger)
    return etat_garmin()


# --- Synchronisation complète avec Garmin : activités supprimées chez Garmin ------------------------

@routeur.post("/api/garmin/comparaison")
def comparer_garmin(connexion: sqlite3.Connection = Depends(base)):
    """Liste les activités venues de Garmin absentes aujourd'hui de Garmin Connect ; ne supprime rien.

    Les activités importées depuis des fichiers GPX ne sont jamais concernées."""
    if importateur.etat()["en_cours"]:
        raise HTTPException(409, "Un import est en cours : attendre sa fin")
    try:
        source = _fabrique_source(lambda reprise: None)
        chez_garmin = {a["id_source"] for a in source.activites(None, None)}
    except ErreurSource as erreur:
        raise HTTPException(502, str(erreur)) from None
    locales = stockage.activites_de_source(connexion, U, "garmin")
    if not chez_garmin and locales:
        raise HTTPException(502, "Garmin n'a renvoyé aucune activité : comparaison abandonnée par prudence")
    absentes = [a for a in locales if a["id_source"] not in chez_garmin]
    return {"garmin": len(chez_garmin), "tracker": len(locales), "absentes": absentes}


@routeur.post("/api/garmin/suppression")
def supprimer_absentes(corps: dict = Body(...), connexion: sqlite3.Connection = Depends(base)):
    """Retire les activités Garmin validées par l'utilisateur après comparaison (jamais un import GPX)."""
    ids = corps.get("ids")
    if not isinstance(ids, list) or not all(isinstance(i, int) and not isinstance(i, bool) for i in ids):
        raise HTTPException(400, "Liste d'identifiants attendue")
    if importateur.etat()["en_cours"]:
        raise HTTPException(409, "Un import est en cours : attendre sa fin")
    return {"supprimees": stockage.supprimer_activites(connexion, U, "garmin", ids)}


# --- Imports --------------------------------------------------------------------------------------

def _etat_import(connexion) -> dict:
    return {**importateur.etat(), **stockage.bilan_imports(connexion, U), "version": stockage.version(connexion)}


@routeur.get("/api/import")
def etat_import(connexion: sqlite3.Connection = Depends(base)):
    return _etat_import(connexion)


@routeur.post("/api/import")
def lancer_import(connexion: sqlite3.Connection = Depends(base)):
    if not _cle_garmin():
        raise HTTPException(409, "Aucune clé API Garmin : l'enregistrer dans Paramètres, onglet Données")
    if not importateur.lancer():
        raise HTTPException(409, "Un import est déjà en cours")
    return _etat_import(connexion)

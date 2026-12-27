"""Routes des familles et des types (rangement, types personnalisés)."""

import sqlite3

from fastapi import APIRouter, Body, Depends, HTTPException

import stockage

from .commun import U, base, erreur_requete

routeur = APIRouter()


# --- Familles et réglages -------------------------------------------------------------------------

@routeur.get("/api/familles")
def lire_familles(connexion: sqlite3.Connection = Depends(base)):
    return stockage.familles(connexion, U)


@routeur.post("/api/familles")
def creer_famille(corps: dict = Body(...), connexion: sqlite3.Connection = Depends(base)):
    try:
        stockage.creer_famille(connexion, U, corps.get("nom"), corps.get("couleur"))
    except ValueError as erreur:
        raise erreur_requete(erreur) from None
    return stockage.familles(connexion, U)


@routeur.put("/api/familles/{identifiant}")
def modifier_famille(identifiant: int, corps: dict = Body(...), connexion: sqlite3.Connection = Depends(base)):
    try:
        stockage.modifier_famille(connexion, U, identifiant, corps.get("nom"), corps.get("couleur"), corps.get("epaisseur"))
    except (ValueError, LookupError) as erreur:
        raise erreur_requete(erreur) from None
    return stockage.familles(connexion, U)


@routeur.delete("/api/familles/{identifiant}")
def supprimer_famille(identifiant: int, connexion: sqlite3.Connection = Depends(base)):
    try:
        stockage.supprimer_famille(connexion, U, identifiant)
    except (ValueError, LookupError) as erreur:
        raise erreur_requete(erreur) from None
    return stockage.familles(connexion, U)


@routeur.put("/api/types/{type_}")
def ranger_type(type_: str, corps: dict = Body(...), connexion: sqlite3.Connection = Depends(base)):
    famille = corps.get("famille")
    if not isinstance(famille, int):
        raise HTTPException(400, "Famille attendue")
    try:
        stockage.ranger_type(connexion, U, type_, famille)
    except (ValueError, LookupError) as erreur:
        raise erreur_requete(erreur) from None
    return stockage.familles(connexion, U)


@routeur.post("/api/types")
def creer_type(corps: dict = Body(...), connexion: sqlite3.Connection = Depends(base)):
    famille = corps.get("famille")
    if not isinstance(famille, int):
        raise HTTPException(400, "Famille attendue")
    try:
        stockage.creer_type_perso(connexion, U, corps.get("libelle"), famille)
    except (ValueError, LookupError) as erreur:
        raise erreur_requete(erreur) from None
    return stockage.familles(connexion, U)


@routeur.delete("/api/types/{type_}")
def supprimer_type(type_: str, connexion: sqlite3.Connection = Depends(base)):
    try:
        stockage.supprimer_type_perso(connexion, U, type_)
    except (ValueError, LookupError) as erreur:
        raise erreur_requete(erreur) from None
    return stockage.familles(connexion, U)

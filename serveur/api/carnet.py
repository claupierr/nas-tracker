"""Routes du carnet d'entretien : composants et groupes."""

import sqlite3

from fastapi import APIRouter, Body, Depends

import stockage

from .commun import U, base, erreur_requete

routeur = APIRouter()


@routeur.get("/api/composants")
def lister_composants(connexion: sqlite3.Connection = Depends(base)):
    return stockage.composants(connexion, U)


@routeur.post("/api/composants")
def creer_composant(corps: dict = Body(...), connexion: sqlite3.Connection = Depends(base)):
    try:
        stockage.enregistrer_composant(connexion, U, corps)
    except ValueError as erreur:
        raise erreur_requete(erreur) from None
    return stockage.composants(connexion, U)


@routeur.put("/api/composants/{identifiant}")
def modifier_composant(identifiant: int, corps: dict = Body(...), connexion: sqlite3.Connection = Depends(base)):
    try:
        stockage.enregistrer_composant(connexion, U, corps, identifiant)
    except (ValueError, LookupError) as erreur:
        raise erreur_requete(erreur) from None
    return stockage.composants(connexion, U)


@routeur.delete("/api/composants/{identifiant}")
def supprimer_composant(identifiant: int, connexion: sqlite3.Connection = Depends(base)):
    try:
        stockage.supprimer_composant(connexion, U, identifiant)
    except LookupError as erreur:
        raise erreur_requete(erreur) from None
    return stockage.composants(connexion, U)


@routeur.get("/api/groupes")
def lister_groupes(connexion: sqlite3.Connection = Depends(base)):
    return stockage.groupes(connexion, U)


@routeur.post("/api/groupes")
def creer_groupe(corps: dict = Body(...), connexion: sqlite3.Connection = Depends(base)):
    """Crée un groupe ; renvoie son identifiant et la liste à jour."""
    try:
        identifiant = stockage.creer_groupe(connexion, U, corps)
    except ValueError as erreur:
        raise erreur_requete(erreur) from None
    return {"id": identifiant, "groupes": stockage.groupes(connexion, U)}


@routeur.put("/api/groupes/{identifiant}")
def modifier_groupe(identifiant: int, corps: dict = Body(...), connexion: sqlite3.Connection = Depends(base)):
    try:
        stockage.modifier_groupe(connexion, U, identifiant, corps)
    except (ValueError, LookupError) as erreur:
        raise erreur_requete(erreur) from None
    return stockage.groupes(connexion, U)


@routeur.delete("/api/groupes/{identifiant}")
def supprimer_groupe(identifiant: int, connexion: sqlite3.Connection = Depends(base)):
    try:
        stockage.supprimer_groupe(connexion, U, identifiant)
    except (ValueError, LookupError) as erreur:
        raise erreur_requete(erreur) from None
    return stockage.groupes(connexion, U)

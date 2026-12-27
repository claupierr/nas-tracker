"""Routes des réglages de l'utilisateur."""

import sqlite3

from fastapi import APIRouter, Body, Depends

import stockage

from .commun import U, base, erreur_requete

routeur = APIRouter()


@routeur.get("/api/reglages")
def lire_reglages(connexion: sqlite3.Connection = Depends(base)):
    return stockage.lire_reglages(connexion, U)


@routeur.patch("/api/reglages")
def modifier_reglages(corps: dict = Body(...), connexion: sqlite3.Connection = Depends(base)):
    try:
        return stockage.modifier_reglages(connexion, U, corps)
    except ValueError as erreur:
        raise erreur_requete(erreur) from None

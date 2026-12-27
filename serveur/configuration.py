"""Emplacements des données : variable d'environnement, sinon `.env` du projet, sinon `data/`. Rien à régler pour une installation normale.

Lus au démarrage. Tous les autres réglages se font dans la page Paramètres (stockage/reglages.py).
"""

import os
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
WEB = RACINE / "web"

def _lire_env(chemin: Path) -> dict[str, str]:
    valeurs: dict[str, str] = {}
    if not chemin.is_file():
        return valeurs
    for numero, ligne in enumerate(chemin.read_text(encoding="utf-8").splitlines(), 1):
        ligne = ligne.strip()
        if not ligne or ligne.startswith("#"):
            continue
        cle, signe, valeur = ligne.partition("=")
        if not signe:
            raise ValueError(f"{chemin}, ligne {numero} : « CLE=valeur » attendu")
        valeurs[cle.strip()] = valeur.strip().strip("'\"")
    return valeurs

_ENV = _lire_env(RACINE / ".env")

def _valeur(cle: str, defaut: str) -> str:
    return os.environ.get(cle, _ENV.get(cle, defaut))

BASE = Path(_valeur("TRACKER_BASE", str(RACINE / "data" / "tracker.sqlite")))
# Clé API Garmin : dans le dossier privé que systemd donne au service (`StateDirectory` : /var/lib/tracker, hors du projet et de ses
# sauvegardes) ; sans systemd (Docker, lancement à la main), à côté de la base.
COFFRE = Path(_valeur("TRACKER_COFFRE", str(Path(os.environ.get("STATE_DIRECTORY") or BASE.parent) / "secrets.json")))

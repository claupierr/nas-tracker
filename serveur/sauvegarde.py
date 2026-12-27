"""Sauvegarde hebdomadaire de la base : copie cohérente, compressée, les 5 dernières gardées.

Lancé par `tracker-sauvegarde.timer` (jeudi 03:30), sans arrêter `tracker-web` : l'API de sauvegarde de SQLite
copie un instantané cohérent même si un import écrit au même moment. La copie est vérifiée (`quick_check`)
avant d'être compressée ; une copie défectueuse n'est pas gardée et n'entraîne la suppression d'aucune autre.

    python serveur/sauvegarde.py      # à la main : même effet que le timer
"""

import gzip
import shutil
import sqlite3
import sys
from datetime import datetime
from pathlib import Path

GARDEES = 5
MOTIF = "tracker-*.sqlite.gz"


def sauvegarder(base: Path, dossier: Path, gardees: int = GARDEES) -> Path:
    if not base.is_file():
        raise FileNotFoundError(f"base introuvable : {base}")
    dossier.mkdir(parents=True, exist_ok=True)
    cible = dossier / f"tracker-{datetime.now():%Y-%m-%d}.sqlite.gz"
    copie = dossier / ".copie.sqlite"
    partielle = cible.with_name(cible.name + ".part")
    try:
        source = sqlite3.connect(f"file:{base}?mode=ro", uri=True, timeout=60)
        destination = sqlite3.connect(copie)
        try:
            source.backup(destination)
            etat = destination.execute("PRAGMA quick_check").fetchone()[0]
        finally:
            destination.close()
            source.close()
        if etat != "ok":
            raise RuntimeError(f"copie défectueuse : {etat}")
        with open(copie, "rb") as entree, gzip.open(partielle, "wb", compresslevel=6) as sortie:
            shutil.copyfileobj(entree, sortie, 1 << 20)
        partielle.replace(cible)
    finally:
        copie.unlink(missing_ok=True)
        partielle.unlink(missing_ok=True)
    for ancienne in sorted(dossier.glob(MOTIF), reverse=True)[gardees:]:  # nom daté : ordre alphabétique = chronologique
        ancienne.unlink()
    return cible


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from configuration import BASE

    fichier = sauvegarder(BASE, BASE.parent / "sauvegardes")
    gardees = len(list(fichier.parent.glob(MOTIF)))
    print(f"sauvegarde : {fichier.name} ({fichier.stat().st_size / 1e6:.1f} Mo) ; sauvegardes gardées : {gardees}")

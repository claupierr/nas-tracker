"""Outils communs des tests : dossiers jetables en mémoire, supprimés en fin de suite.

/dev/shm est un tmpfs : une base SQLite y valide ses écritures sans attendre le disque (ici, /tmp est sur
le disque système : ≈ 19 ms par validation, soit 0,8 s pour la suite). Repli sur le dossier temporaire
habituel si /dev/shm manque.
"""
import atexit
import shutil
import tempfile
from pathlib import Path

_MEMOIRE = Path("/dev/shm")


def dossier_jetable(prefixe: str) -> Path:
    """Dossier vide, propre au test, retiré à la fin du processus de test."""
    dossier = Path(tempfile.mkdtemp(prefix=prefixe, dir=_MEMOIRE if _MEMOIRE.is_dir() else None))
    atexit.register(shutil.rmtree, dossier, True)
    return dossier

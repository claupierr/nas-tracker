"""Coffre des secrets : fichier JSON en 600.

Il contient la clé API personnelle Garmin de chaque utilisateur. Rien n'en sort vers le navigateur.
Sous systemd, il est hors du projet (StateDirectory de l'unité, `/var/lib/tracker/`) ; sinon à côté de la base, dans `data/`,
jamais suivi par git. Perdu, il suffit de créer une nouvelle clé sur Garmin Connect et de l'enregistrer.
"""

import json
import os
import threading
from collections.abc import Callable
from pathlib import Path


class Coffre:
    def __init__(self, chemin: Path):
        self.chemin = Path(chemin)
        self._verrou = threading.Lock()

    def lire(self) -> dict:
        try:
            return json.loads(self.chemin.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return {}

    def modifier(self, transformation: Callable[[dict], dict]) -> dict:
        """Applique `transformation` au contenu et réécrit le fichier d'un coup (fichier temporaire renommé)."""
        with self._verrou:
            contenu = transformation(self.lire())
            self.chemin.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            temporaire = self.chemin.with_name(self.chemin.name + ".tmp")
            descripteur = os.open(temporaire, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            os.fchmod(descripteur, 0o600)
            with os.fdopen(descripteur, "w", encoding="utf-8") as fichier:
                json.dump(contenu, fichier)
                fichier.flush()
                os.fsync(fichier.fileno())
            os.replace(temporaire, self.chemin)
            return contenu

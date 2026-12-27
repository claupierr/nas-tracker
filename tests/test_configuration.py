"""Emplacements par défaut : une installation neuve marche sans `.env` ; la clé Garmin va dans le dossier privé de systemd s'il y en a un."""
import json
import os
import subprocess
import sys
import unittest
from pathlib import Path

SERVEUR = Path(__file__).resolve().parent.parent / "serveur"


def emplacements(**environnement) -> tuple[str, str]:
    """(base, coffre) vus par un serveur lancé avec cet environnement ; configuration n'est lue qu'une fois par processus."""
    propre = {cle: valeur for cle, valeur in os.environ.items() if not cle.startswith("TRACKER_") and cle != "STATE_DIRECTORY"}
    programme = "import json, configuration as c; print(json.dumps([str(c.BASE), str(c.COFFRE)]))"
    sortie = subprocess.run([sys.executable, "-B", "-c", programme], cwd=SERVEUR, env={**propre, **environnement},
                            capture_output=True, text=True, check=True, timeout=30).stdout
    return tuple(json.loads(sortie))


class Emplacements(unittest.TestCase):
    def test_sans_systemd_tout_est_dans_le_dossier_de_la_base(self):
        base, coffre = emplacements(TRACKER_BASE="/donnees/tracker.sqlite")
        self.assertEqual((base, coffre), ("/donnees/tracker.sqlite", "/donnees/secrets.json"))

    def test_sous_systemd_la_cle_reste_hors_du_projet(self):
        self.assertEqual(emplacements(STATE_DIRECTORY="/var/lib/tracker")[1], "/var/lib/tracker/secrets.json")

    def test_emplacement_impose(self):
        self.assertEqual(emplacements(STATE_DIRECTORY="/var/lib/tracker", TRACKER_COFFRE="/ailleurs/cle.json")[1], "/ailleurs/cle.json")


if __name__ == "__main__":
    unittest.main()

"""Migration du schéma v4 au v5 : un groupe par type du carnet, composants rattachés, ordre et replis repris."""
import json
import sqlite3
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "serveur"))

import stockage  # noqa: E402
from socle import dossier_jetable  # noqa: E402

COMPOSANTS_V4 = """CREATE TABLE composants (
    id INTEGER PRIMARY KEY, utilisateur INTEGER NOT NULL REFERENCES utilisateurs(id), type TEXT NOT NULL,
    nom TEXT NOT NULL, pose TEXT NOT NULL, retrait TEXT,
    indicateur TEXT CHECK (indicateur IN ('km', 'heures_mouvement', 'heures_totales', 'echeance')), seuil REAL, echeance TEXT)"""


class MigrationV4V5(unittest.TestCase):
    def test_migration(self):
        base = dossier_jetable("tracker-migration-") / "tracker.sqlite"
        stockage.initialiser(base)
        connexion = stockage.ouvrir(base)
        # retour à une base v4 : carnet par type, réglage du carnet par type
        connexion.executescript("DROP TABLE composants; DROP TABLE groupes;" + COMPOSANTS_V4 + ";")
        connexion.executemany("INSERT INTO composants (utilisateur, type, nom, pose) VALUES (1, ?, ?, '2026-01-01')",
                              [("cycling", "chaîne"), ("resort_skiing", "fart"), ("cycling", "pneu")])
        reglages = stockage.lire_reglages(connexion, 1)
        reglages["carnet"] = {"types": ["resort_skiing", "cycling"], "composants": [3, 1, 2], "replies": ["cycling"]}
        connexion.execute("UPDATE reglages SET valeurs = ?", (json.dumps(reglages),))
        connexion.execute("PRAGMA user_version = 4")
        connexion.commit()
        connexion.close()

        stockage.initialiser(base)
        connexion = stockage.ouvrir(base)
        self.assertEqual(connexion.execute("PRAGMA user_version").fetchone()[0], 5)
        groupes = {g["type"]: g["id"] for g in stockage.groupes(connexion, 1)}
        self.assertEqual(set(groupes), {"cycling", "resort_skiing"})
        par_nom = {c["nom"]: c["groupe"] for c in stockage.composants(connexion, 1)}
        self.assertEqual(par_nom, {"chaîne": groupes["cycling"], "pneu": groupes["cycling"], "fart": groupes["resort_skiing"]})
        self.assertEqual(stockage.lire_reglages(connexion, 1)["carnet"],
                         {"groupes": [groupes["resort_skiing"], groupes["cycling"]], "composants": [3, 1, 2],
                          "replies": [groupes["cycling"]]})
        with self.assertRaises(sqlite3.IntegrityError):  # composant sans groupe existant refusé
            connexion.execute("INSERT INTO composants (utilisateur, groupe, nom, pose) VALUES (1, 999, 'x', '2026-01-01')")
        connexion.close()


if __name__ == "__main__":
    unittest.main()

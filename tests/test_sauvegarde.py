"""Sauvegarde de la base : copie compressée lisible, rotation des 5 dernières, base absente."""
import gzip
import sqlite3
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "serveur"))

from sauvegarde import sauvegarder  # noqa: E402
from socle import dossier_jetable  # noqa: E402


class Sauvegarde(unittest.TestCase):
    def setUp(self):
        self.dossier = dossier_jetable("tracker-sauvegarde-")
        self.base = self.dossier / "tracker.sqlite"
        with sqlite3.connect(self.base) as connexion:
            connexion.execute("CREATE TABLE t (v INTEGER)")
            connexion.executemany("INSERT INTO t VALUES (?)", [(i,) for i in range(1000)])
        self.cible = self.dossier / "sauvegardes"

    def test_copie_et_rotation(self):
        self.cible.mkdir()
        for jour in range(1, 7):  # six anciennes : avec la nouvelle, les deux plus vieilles doivent partir
            (self.cible / f"tracker-2020-01-0{jour}.sqlite.gz").write_bytes(b"")
        fichier = sauvegarder(self.base, self.cible)
        restantes = sorted(p.name for p in self.cible.iterdir())
        self.assertEqual(len(restantes), 5)
        self.assertIn(fichier.name, restantes)
        self.assertNotIn("tracker-2020-01-01.sqlite.gz", restantes)
        copie = self.dossier / "relue.sqlite"
        copie.write_bytes(gzip.decompress(fichier.read_bytes()))
        with sqlite3.connect(copie) as connexion:
            self.assertEqual(connexion.execute("SELECT count(*) FROM t").fetchone()[0], 1000)

    def test_base_absente(self):
        with self.assertRaises(FileNotFoundError):
            sauvegarder(self.dossier / "absente.sqlite", self.cible)
        self.assertFalse(self.cible.exists())


if __name__ == "__main__":
    unittest.main()

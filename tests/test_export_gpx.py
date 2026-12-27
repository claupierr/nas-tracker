"""Export GPX : tous les points dans un seul segment, même après une coupure de plus de 500 m ; relu à l'identique."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "serveur"))

from analyse import export_gpx  # noqa: E402
from sources import lecture_gpx  # noqa: E402


class ExportGpx(unittest.TestCase):
    def test_coupure_gardee_dans_un_segment(self):
        positions = [[round(45.0 + i * 1e-4, 6), 4.8] for i in range(10)] + [None] + [[round(45.1 + i * 1e-4, 6), 4.9] for i in range(10)]
        activite = {"nom": "Aller & retour", "type": "cycling", "debut_utc": 1_700_000_000,
                    "series": {"latlng": positions, "temps": list(range(21)), "altitude": [200.0] * 21}}
        texte = export_gpx.gpx(activite)
        self.assertEqual((texte.count("<trkseg>"), texte.count("<trkpt")), (1, 20))
        self.assertIn("Aller &amp; retour", texte)
        _, series = lecture_gpx.lire(texte.encode(), "cycling", "Europe/Paris")
        self.assertEqual(series["latlng"], [p for p in positions if p])


if __name__ == "__main__":
    unittest.main()

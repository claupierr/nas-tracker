import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "serveur"))

from analyse import geometrie  # noqa: E402


decoder = geometrie.decoder


class Geometrie(unittest.TestCase):
    def test_aller_retour_encodage(self):
        points = [(45.76001, 4.83512), (45.76123, 4.83601), (-12.5, -0.00001), (0.00002, 179.99999)]
        self.assertEqual(decoder(geometrie.encoder(points)), points)

    def test_exemple_google(self):
        self.assertEqual(geometrie.encoder([(38.5, -120.2), (40.7, -120.95), (43.252, -126.453)]),
                         "_p~iF~ps|U_ulLnnqC_mqNvxq`@")

    def test_simplification_droite(self):
        ligne = [(45.0, 4.0 + i * 0.0001) for i in range(100)]
        self.assertEqual(geometrie.simplifier(ligne, 1.0), [ligne[0], ligne[-1]])

    def test_boucle_conservee(self):
        boucle = [(45.0, 4.0), (45.01, 4.0), (45.01, 4.01), (45.0, 4.01), (45.0, 4.0)]
        self.assertEqual(len(geometrie.simplifier(boucle, 10.0)), 5)

    def test_niveaux_et_emprise(self):
        # 500 points suffisent à distinguer les niveaux (2 000 coûtaient 0,8 s de simplification)
        points = [[45.0 + i * 1e-4, 4.0 + (i % 7) * 3e-5] for i in range(500)] + [[0, 0], None, [None, 1]]
        emprise, polylignes = geometrie.construire(points)
        self.assertEqual(len(polylignes), geometrie.NIVEAUX)
        tailles = [len(decoder(p)) for p in polylignes]
        self.assertEqual(tailles, sorted(tailles))
        self.assertEqual(tailles[-1], 500)
        self.assertLess(tailles[0], tailles[-1])         # le niveau le plus simple retire bien des points
        self.assertAlmostEqual(emprise[1], 45.0)
        self.assertAlmostEqual(emprise[3], 45.0499, places=4)

    def test_coupure_au_dela_de_500_m(self):
        aller = [[45.0 + i * 1e-4, 4.0] for i in range(60)]
        retour = [[45.1 + i * 1e-4, 4.1] for i in range(60)]
        emprise, polylignes = geometrie.construire(aller + [None] + retour)
        for polyligne in polylignes:
            self.assertEqual(len(polyligne.split(geometrie.SEPARATEUR)), 2)
        self.assertEqual(emprise[2], 4.1)

    def test_sans_trace(self):
        self.assertIsNone(geometrie.construire([[45.0, 4.0]]))
        self.assertIsNone(geometrie.construire([]))


if __name__ == "__main__":
    unittest.main()

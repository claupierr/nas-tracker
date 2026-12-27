"""Course de la heatmap (analyse/course.py) et temps en mouvement (analyse/mouvement.py) : fonctions pures."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "serveur"))

from analyse import course, geometrie, rognage  # noqa: E402
from analyse.mouvement import cumul_mouvement  # noqa: E402

LAT0 = 45.75
RAYON = 10  # m
M_LAT = 1 / 111_195  # degrés de latitude par mètre (rayon de 6 371 km)


def droite_nord(points=60, pas_m=8.0, lng=4.85, pas_s=1):
    """Trace vers le nord, un point tous les pas_m mètres et pas_s secondes, avec distance cumulée (mouvement à 8 m/s)."""
    return {"latlng": [[LAT0 + i * pas_m * M_LAT, lng] for i in range(points)],
            "temps": [i * pas_s for i in range(points)], "distance": [i * pas_m for i in range(points)]}


def points_de(portion):
    return [p for morceau in portion["polyligne"].split(" ") for p in geometrie.decoder(morceau)]


class Course(unittest.TestCase):
    def test_depart_projete_et_temps_depuis_le_passage(self):
        # point à 6 m à l'est de la trace, au quart du segment 10 → 11 (2 m plus au nord que le point 10)
        centre = (LAT0 + 82 * M_LAT, 4.85 + 6 / (111_195 * 0.6978))
        portion = course.portion_depuis(droite_nord(), centre, RAYON)
        points = points_de(portion)
        self.assertEqual(len(points), len(portion["temps"]) == len(portion["mouvement"]) and len(portion["temps"]))
        self.assertAlmostEqual(points[0][0], centre[0], places=5)  # départ au pied de la perpendiculaire
        self.assertEqual(points[0][1], 4.85)
        self.assertEqual(portion["temps"][:3], [0, 1, 2])          # départ à 10,25 s : point 11 à 0,75 s, 12 à 1,75 s (arrondis)
        self.assertEqual(len(points), 60 - 11 + 1)

    def test_calage_sur_la_trace_la_plus_proche(self):
        # deux traces vers le nord, à 4,85 et 40 m plus à l'est ; clic à 25 m à l'ouest de la première, au niveau de son 10e point
        kx = 111_195 * 0.6978
        traces = [geometrie.encoder(droite_nord(lng=lng)["latlng"]) for lng in (4.85, 4.85 + 40 / kx)]
        clic = (LAT0 + 80 * M_LAT, 4.85 - 25 / kx)
        lat, lng = course.caler(traces, clic, 30)
        self.assertAlmostEqual(lat, clic[0], places=6)  # pied de la perpendiculaire
        self.assertAlmostEqual(lng, 4.85, places=6)
        self.assertIsNone(course.caler(traces, clic, 20))
        self.assertIsNone(course.caler([], clic, 30))

    def test_trop_loin_rien(self):
        centre = (LAT0 + 80 * M_LAT, 4.85 + 15 / (111_195 * 0.6978))  # à 15 m de la trace
        self.assertIsNone(course.portion_depuis(droite_nord(), centre, RAYON))
        self.assertEqual(course.portion_depuis(droite_nord(), centre, 20)["temps"][:2], [0, 1])  # rayon réglable

    def test_echantillonnage_espace_detecte_par_segment(self):
        # un point tous les 60 m : aucun point à 10 m du centre, mais le segment y passe
        portion = course.portion_depuis(droite_nord(pas_m=60, pas_s=8), (LAT0 + 90 * M_LAT, 4.85), RAYON)
        self.assertEqual(points_de(portion)[0][0], round(LAT0 + 90 * M_LAT, 5))
        self.assertEqual(portion["temps"][1], 4)  # 30 m restants à 60 m en 8 s

    def test_premier_passage_aller_retour(self):
        aller = droite_nord(30)
        series = {cle: valeurs + valeurs[::-1] if cle == "latlng" else valeurs + [v + valeurs[-1] + 1 for v in valeurs]
                  for cle, valeurs in aller.items()}
        portion = course.portion_depuis(series, (LAT0 + 10 * 8 * M_LAT, 4.85), RAYON)
        self.assertEqual(portion["temps"][0], 0)
        self.assertEqual(len(portion["temps"]), 20 + 30 - 1)  # 10 → 29 puis le retour (doublon au demi-tour retiré)

    def test_premier_passage_sans_sortir_du_rayon(self):
        # carrés de 30 m de côté, entiers dans le rayon (50 m) : le 2e tour passe plus près du point que le 1er, qui l'emporte
        def tour(ecart_m):  # par pas de 10 m, depuis ecart_m au nord du point
            coins = [(0, k) for k in range(0, 30, 10)] + [(k, 30) for k in range(0, 30, 10)] \
                + [(30, k) for k in range(30, 0, -10)] + [(k, 0) for k in range(30, 0, -10)]
            return [[LAT0 + (ecart_m + y) * M_LAT, 4.85 + x * M_LAT / 0.6978] for x, y in coins]
        latlng = tour(6) + tour(0)
        series = {"latlng": latlng, "temps": list(range(len(latlng)))}
        portion = course.portion_depuis(series, (LAT0, 4.85), 50)
        self.assertEqual(points_de(portion)[0], (round(LAT0 + 6 * M_LAT, 5), 4.85))
        self.assertEqual(portion["temps"][-1], len(latlng) - 1)  # parti dès le 1er tour

    def test_recul_du_gps_pendant_l_approche(self):
        # approche du point avec un recul de 3 m (tremblement) : départ au plus près, pas là où le recul commence
        nords = [-60, -40, -20, -12, -15, -8, 0, 20, 40, 60]
        series = {"latlng": [[LAT0 + n * M_LAT, 4.85] for n in nords], "temps": list(range(len(nords)))}
        portion = course.portion_depuis(series, (LAT0, 4.85), 15)
        self.assertEqual(points_de(portion)[0], (LAT0, 4.85))
        self.assertEqual(portion["temps"], [0, 1, 2, 3])

    def test_pause_mouvement_fige(self):
        series = droite_nord(40)
        series["latlng"][20:] = [series["latlng"][20]] * 5 + series["latlng"][21:-4]  # immobile 5 points…
        series["temps"] = list(range(20)) + [20 + 60 * k for k in range(5)] + [260 + k for k in range(1, 16)]  # …pendant 4 min
        series["distance"] = [min(i, 20) * 8.0 + max(0, i - 24) * 8.0 for i in range(40)]
        portion = course.portion_depuis(series, (LAT0, 4.85), RAYON)
        self.assertEqual(portion["temps"][21], 261)       # le point suivant la pause : 4 min plus tard
        self.assertEqual(portion["mouvement"][21], 21)    # mais 21 s de mouvement seulement (intervalles de 60 s : pause)

    def test_saut_deux_morceaux_et_sans_temps(self):
        series = droite_nord(20)
        series["latlng"][10:] = [[lat + 0.01, lng] for lat, lng in series["latlng"][10:]]  # 1,1 km plus loin
        self.assertEqual(course.portion_depuis(series, (LAT0, 4.85), RAYON)["polyligne"].count(" "), 1)
        self.assertIsNone(course.portion_depuis({"latlng": droite_nord()["latlng"]}, (LAT0, 4.85), RAYON))

    def test_mouvement_meme_regle_que_le_rognage(self):
        series = droite_nord(30)
        series["temps"][15:] = [t + 100 for t in series["temps"][15:]]
        cumul = cumul_mouvement(series["temps"], series["distance"], None)
        self.assertEqual((cumul[0], cumul[-1]), (0, 28))
        self.assertEqual(rognage._duree_mouvement(series["temps"], series["distance"], None), 28)
        self.assertEqual(cumul_mouvement([5, 7, 9], None, None), [0, 2, 4])  # sans vitesse ni distance : temps écoulé


if __name__ == "__main__":
    unittest.main()

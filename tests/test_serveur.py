"""Import (source factice), API, source Garmin (réponses simulées) et lecture FIT, sur une base temporaire."""
import io
import json
import os
import re
import sys
import time
import unittest
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

from socle import dossier_jetable  # noqa: E402

DOSSIER = dossier_jetable("traces-test-")
os.environ["TRACKER_BASE"] = f"{DOSSIER}/traces.sqlite"
os.environ["TRACKER_COFFRE"] = f"{DOSSIER}/coffre/secrets.json"
RACINE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RACINE / "serveur"))

from fastapi.testclient import TestClient  # noqa: E402
from garmin_fit_sdk import Encoder, Profile  # noqa: E402

from sources import lecture_fit  # noqa: E402
from stockage.reglages import BORNES_RELIEF, EPAISSEUR, EXAGERATION, IMPORT_INITIAL, RAYON_COURSE, VITESSES_COURSE, VOILE_MAX  # noqa: E402
import principal  # noqa: E402
from api import garmin as api_garmin  # noqa: E402
from sources import source_garmin  # noqa: E402
from sources.source import ErreurSource, Introuvable, QuotaAtteint  # noqa: E402


def _activite(numero: int, type_: str = "cycling", manuelle: bool = False) -> dict:
    return {"id_source": str(1000 + numero), "nom": f"Sortie {numero}", "type": type_,
            "debut_utc": 1_700_000_000 + numero * 86400, "debut_local": f"2026-01-{numero:02d}T10:00:00",
            "distance": 1000.0 * numero, "duree": 600 * numero, "duree_totale": 700 * numero, "denivele": 10.0,
            "series_possibles": not manuelle, "mesures": {"fc_moyenne": 130}, "brut": {"activityId": 1000 + numero}}


class SourceFactice:
    nom = "garmin"

    def __init__(self, activites, quota_apres=None):
        self._activites = activites
        self._quota_apres = quota_apres
        self.appels = 0

    def activites(self, apres, limite):
        lot = sorted((a for a in self._activites if apres is None or a["debut_utc"] > apres), key=lambda a: -a["debut_utc"])
        return lot[:limite] if limite else lot

    def zones_fc(self):
        return [100, 120, 140, 160, 180]

    def series(self, id_source):
        self.appels += 1
        if self._quota_apres is not None and self.appels > self._quota_apres:
            raise QuotaAtteint("Garmin limite le nombre de requêtes : relancer l’import plus tard")
        if id_source == "1003":
            raise Introuvable("absent")
        numero = int(id_source) - 1000
        if numero == 2:  # natation en piscine : séries sans position
            return {"temps": list(range(10)), "frequence_cardiaque": [120] * 10}
        return {"latlng": [[45.0 + numero * 0.01 + i * 1e-4, 4.0 + i * 1e-4] for i in range(500)],
                "frequence_cardiaque": [120] * 500}


def fichier_fit(points: int = 5, gps: bool = True) -> bytes:
    numeros = Profile["mesg_num"]
    encodeur = Encoder()
    t0 = datetime(2026, 11, 8, 14, 49, 12, tzinfo=timezone.utc)
    encodeur.write_mesg({"mesg_num": numeros["FILE_ID"], "type": "activity", "manufacturer": "garmin", "time_created": t0})
    for i in range(points):
        enregistrement = {"mesg_num": numeros["RECORD"], "timestamp": t0 + timedelta(seconds=i * 2),
                          "enhanced_altitude": 170 + i, "distance": i * 12.0, "heart_rate": 120 + i}
        if gps:
            enregistrement.update(position_lat=int(45.75 / 180 * 2**31) + i * 1000, position_long=int(4.87 / 180 * 2**31))
        encodeur.write_mesg(enregistrement)
    encodeur.write_mesg({"mesg_num": numeros["RECORD"], "timestamp": t0 + timedelta(seconds=points * 2), "heart_rate": 99})
    return encodeur.close()


def archive(contenu: bytes, nom: str = "1_ACTIVITY.fit") -> bytes:
    tampon = io.BytesIO()
    with zipfile.ZipFile(tampon, "w") as z:
        z.writestr(nom, contenu)
    return tampon.getvalue()


class Serveur(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(principal.app).__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.client.__exit__(None, None, None)

    def _importer(self, source):
        principal.importateur._fabrique_source = lambda en_pause: source
        principal.coffre.modifier(lambda c: {"utilisateurs": {"1": {"cle": "k" * 40, "enregistree": 1}}})
        reponse = self.client.post("/api/import")
        self.assertEqual(reponse.status_code, 200, reponse.text)
        for _ in range(200):
            if not self.client.get("/api/import").json()["en_cours"]:
                break
            time.sleep(0.02)
        return self.client.get("/api/import").json()

    def test_1_parcours_complet(self):
        self.assertEqual(self.client.get("/sante").text, "ok")
        self.assertEqual(self.client.patch("/api/reglages", json={"application": {"import_initial": 4, "fuseau": "Europe/Paris"}}).status_code, 200)
        source = SourceFactice([_activite(n) for n in range(1, 5)] + [_activite(5, "lap_swimming", manuelle=True)])
        etat = self._importer(source)
        # premier import : les 4 plus récentes (5 manuelle, 4, 3 sans séries, 2 piscine)
        self.assertEqual((etat["activites"], etat["dernier"]["statut"], etat["en_attente"]), (4, "ok", 0))
        self.assertEqual(source.appels, 3)

        lignes = {l[0]: l for l in self.client.get("/api/activites").json()["lignes"]}
        self.assertEqual(sum(1 for l in lignes.values() if l[7] is None), 3)  # manuelle, sans séries, piscine
        etiquette = self.client.get("/api/activites").headers["etag"]
        self.assertEqual(self.client.get("/api/activites", headers={"If-None-Match": etiquette}).status_code, 304)

        apercu = self.client.get("/api/traces?niveau=0").json()
        self.assertEqual(len(apercu), 1)
        un = next(iter(apercu))
        self.assertGreater(len(self.client.get(f"/api/traces?niveau=3&ids={un}").json()[un]), len(apercu[un]))
        fiche = self.client.get(f"/api/activites/{un}").json()
        self.assertEqual((sorted(fiche["series"]), fiche["mesures"]), (["frequence_cardiaque", "latlng"], {"fc_moyenne": 130}))
        self.assertEqual(fiche["zones_fc"], [100, 120, 140, 160, 180])
        export = self.client.get(f"/api/activites/{un}/gpx")
        self.assertEqual((export.status_code, export.text.count("<trkpt"), export.text.count("<gpxtpx:hr>120")), (200, 500, 500))
        self.assertIn("attachment", export.headers["content-disposition"])
        self.assertEqual(fiche["lien"], "https://connect.garmin.com/modern/activity/1004")
        self.assertEqual(self.client.get("/api/activites/999").status_code, 404)

        # import suivant : la nouvelle (6) et la semaine de recouvrement (1) ; arrêt au détail
        etat = self._importer(SourceFactice([_activite(n) for n in range(1, 7)], quota_apres=0))
        self.assertEqual((etat["activites"], etat["dernier"]["statut"], etat["en_attente"]), (6, "quota", 2))

    def test_2_familles_et_reglages(self):
        donnees = self.client.get("/api/familles").json()
        self.assertEqual([f["nom"] for f in donnees["familles"]], ["Vélo", "Natation", "Ski", "Marche", "Course", "Autres"])
        autres = donnees["familles"][-1]
        self.assertTrue(autres["autres"])
        self.assertEqual(self.client.delete(f"/api/familles/{autres['id']}").status_code, 400)

        donnees = self.client.post("/api/familles", json={"nom": "Glisse", "couleur": "#AA0011"}).json()
        glisse = next(f for f in donnees["familles"] if f["nom"] == "Glisse")
        self.assertEqual(glisse["couleur"], "#aa0011")
        self.assertEqual(self.client.post("/api/familles", json={"nom": "Glisse", "couleur": "#aa0011"}).status_code, 400)
        donnees = self.client.put("/api/types/cycling", json={"famille": glisse["id"]}).json()
        self.assertEqual(next(t for t in donnees["types"] if t["type"] == "cycling")["famille"], glisse["id"])

        # filtres de la heatmap : ceux de Traces tant que rien n'est enregistré, puis indépendants dans les deux sens
        depart = self.client.get("/api/reglages").json()
        herites = {cle: depart[cle] for cle in ("periode", "distance", "familles_masquees", "types_masques")}
        self.assertEqual(depart["filtres_heatmap"], herites)
        change = self.client.patch("/api/reglages", json={"familles_masquees": [glisse["id"]], "periode": {"mode": "tout"}}).json()
        self.assertEqual((change["familles_masquees"], change["filtres_heatmap"]), ([glisse["id"]], herites))
        propres = {"periode": {"mode": "annee", "annee": 2025}, "distance": {"mode": "plus", "seuil": 60},
                   "familles_masquees": [glisse["id"]], "types_masques": ["hiking"]}
        change = self.client.patch("/api/reglages", json={"filtres_heatmap": propres}).json()
        self.assertEqual(change["filtres_heatmap"], propres)
        self.assertEqual((change["periode"], change["distance"], change["types_masques"]), ({"mode": "tout"}, herites["distance"], []))
        for invalide in (None, [], {"periode": {"mode": "tout"}}, {**propres, "piscine": True}, {**propres, "periode": {"mode": "x"}},
                         {**propres, "distance": {"mode": "plus", "seuil": 50}}, {**propres, "familles_masquees": ["a"]}):
            self.assertEqual(self.client.patch("/api/reglages", json={"filtres_heatmap": invalide}).status_code, 400, invalide)
        donnees = self.client.delete(f"/api/familles/{glisse['id']}").json()
        velo = next(t for t in donnees["types"] if t["type"] == "cycling")
        self.assertEqual((velo["famille"], velo["nombre"]), (autres["id"], 5))
        lus = self.client.get("/api/reglages").json()  # famille supprimée : retirée des filtres des deux pages
        self.assertEqual((lus["familles_masquees"], lus["filtres_heatmap"]), ([], {**propres, "familles_masquees": []}))

        donnees = self.client.put(f"/api/familles/{autres['id']}", json={**autres, "epaisseur": 3.5}).json()
        self.assertEqual(donnees["familles"][-1]["epaisseur"], 3.5)
        self.assertEqual(self.client.put(f"/api/familles/{autres['id']}", json={**autres, "epaisseur": 20}).status_code, 400)
        reglages = self.client.patch("/api/reglages", json={
            "periode": {"mode": "mois", "annee": 2026, "mois": 3},
            "fonds_reglages": {"plan-ign": {"gamma": 3.456, "saturation": -0.5, "luminosite": 0.2, "contraste": -0.1}},
            "carnet": {"groupes": [2, 1], "composants": [3, 1], "replies": [2]},
            "activite": {"abscisse": "distance", "variables": ["vitesse", "altitude"], "couleur": "frequence_cardiaque",
                         "mode": "paliers", "synchro": False, "paliers": {"vitesse": [10, 20, 30]}}}).json()
        self.assertEqual(reglages["periode"], {"mode": "mois", "annee": 2026, "mois": 3})
        self.assertEqual(reglages["fonds_reglages"], {"plan-ign": {"gamma": 3.46, "saturation": -0.5, "luminosite": 0.2,
                                                                   "contraste": -0.1}})
        self.assertEqual(reglages["carnet"]["composants"], [3, 1])
        tableau = {"metrique": "distance", "familles_masquees": [2], "types_masques": ["hiking"],
                   "evolution": {"jours": 730.4, "fin": "2025-06-30"}, "comparaison": {"masquees": [2016, 2016], "vue": {"debut": 10.26, "jours": 90}}}
        enregistre = self.client.patch("/api/reglages", json={"tableau": tableau}).json()["tableau"]
        self.assertEqual(enregistre, {**tableau, "evolution": {"jours": 730, "fin": "2025-06-30"}, "comparaison": {"masquees": [2016], "vue": {"debut": 10.3, "jours": 90.0}},
                                      "replies": []})
        # vue de la comparaison : début ramené dans l'année si la fenêtre déborde ; hors bornes ou mal formée : refusée
        zoom = self.client.patch("/api/reglages", json={"tableau": {**tableau, "comparaison": {"masquees": [], "vue": {"debut": 350, "jours": 100}}}})
        self.assertEqual(zoom.json()["tableau"]["comparaison"]["vue"], {"debut": 265.0, "jours": 100.0})
        for invalide in ({"debut": 0, "jours": 10}, {"debut": -1, "jours": 100}, {"debut": 0, "jours": 400}, {"debut": "0", "jours": 100}, [1, 2]):
            reponse = self.client.patch("/api/reglages", json={"tableau": {**tableau, "comparaison": {"masquees": [], "vue": invalide}}})
            self.assertEqual(reponse.status_code, 400, invalide)
        compte = self.client.patch("/api/reglages", json={"tableau": {**tableau, "metrique": "activites", "replies": ["comparaison", "evolution", "comparaison"]}}).json()["tableau"]
        self.assertEqual((compte["metrique"], compte["replies"]), ("activites", ["evolution", "comparaison"]))
        self.assertEqual(self.client.patch("/api/reglages", json={"tableau": {**tableau, "replies": ["autre"]}}).status_code, 400)
        for invalide in ("evolution", [["evolution"]], [1]):
            self.assertEqual(self.client.patch("/api/reglages", json={"tableau": {**tableau, "replies": invalide}}).status_code, 400, invalide)
        for invalide in ({"metrique": "calories"}, {"evolution": {"jours": 20, "fin": None}}, {"evolution": {"jours": 365, "fin": "hier"}}):
            self.assertEqual(self.client.patch("/api/reglages", json={"tableau": {**tableau, **invalide}}).status_code, 400, invalide)
        self.assertEqual(reglages["activite"]["profil_hauteur"], 0.34)
        # fonds Relief et Pente : page d'une activité seulement ; opacité de l'ombrage, seuils et couleurs (une de plus que de seuils
        # pour la pente), bornes de chaque fond ; mêmes bornes que la configuration du navigateur
        config = (RACINE / "web/js/config/relief.js").read_text(encoding="utf-8")
        for fond, b in BORNES_RELIEF.items():
            motif = rf"id: '{fond}'.*?bornes: \{{ min: (\d+), max: (\d+),(?: exclus: true,)? nombreMin: (\d+), nombreMax: (\d+) \}}"
            trouve = re.search(motif, config, re.S)
            self.assertEqual(tuple(int(v) for v in trouve.groups()), (b["min"], b["max"], *b["nombre"]), fond)
            self.assertEqual(f"exclus: true" in trouve.group(0), b["exclus"], fond)
        relief = {"ombrage": 0.3, "seuils": [0, 500.5, 2000], "couleurs": ["#5E9E55", "#c9d98f", "#ffffff"]}
        pente = {"ombrage": 0.7, "seuils": [10, 30], "couleurs": ["#eef6e6", "#ffd92f", "#8e44ad"]}
        enregistre = self.client.patch("/api/reglages", json={"fond_activite": "pente", "fonds_reglages": {
            **reglages["fonds_reglages"], "relief": relief, "pente": pente}}).json()
        self.assertEqual(enregistre["fond_activite"], "pente")
        self.assertEqual(enregistre["fonds_reglages"]["relief"], {**relief, "couleurs": ["#5e9e55", "#c9d98f", "#ffffff"]})
        self.assertEqual(enregistre["fonds_reglages"]["pente"], pente)
        defauts = self.client.patch("/api/reglages", json={"fonds_reglages": {"relief": {}, "pente": {"ombrage": 0}}}).json()["fonds_reglages"]
        self.assertEqual(defauts, {"relief": {"ombrage": 0.55}, "pente": {"ombrage": 0.0}})
        for invalide in ({"fond": "relief"}, {"fond": "pente"}, {"relief": "pente"}, {"relief": {"ombrage": 1.5}}, {"relief": {"ombrage": True}},
                         {"relief": {"seuils": [500]}}, {"relief": {"seuils": [-10, 500]}}, {"relief": {"seuils": [500, 200]}},
                         {"pente": {"seuils": [0, 10]}}, {"pente": {"seuils": [10, 90]}}, {"pente": {"seuils": list(range(1, 14))}},
                         {"pente": {"seuils": [10], "couleurs": ["#ffffff", "#000000", "#123456"]}},
                         {"relief": {"seuils": [0, 10], "couleurs": ["#ffffff", "#000000", "#123456"]}},
                         {"pente": {"couleurs": ["#fff", "#000000"]}}, {"pente": {"couleurs": "#ffffff"}}):
            corps = invalide if "fond" in invalide else {"fonds_reglages": invalide}
            self.assertEqual(self.client.patch("/api/reglages", json=corps).status_code, 400, invalide)
        connexion = principal.stockage.ouvrir(principal.configuration.BASE)  # réglage de l'essai de la V3.6 : oublié à la lecture
        connexion.execute("UPDATE reglages SET valeurs = json_set(valeurs, '$.fonds_reglages.relief', "
                          "json('{\"couleurs\": \"pente\", \"ombrage\": true}'))")
        connexion.commit()
        self.assertNotIn("relief", principal.stockage.lire_reglages(connexion, 1)["fonds_reglages"])
        connexion.close()
        self.client.patch("/api/reglages", json={"fond_activite": "plan-ign", "fonds_reglages": reglages["fonds_reglages"]})
        # dernière vue (2D ou 3D) retenue : 2D par défaut
        self.assertIs(reglages["activite"]["en3d"], False)
        self.assertIs(self.client.patch("/api/reglages", json={"activite": {**reglages["activite"], "en3d": True}}).json()["activite"]["en3d"], True)
        self.assertEqual(self.client.patch("/api/reglages", json={"activite": {**reglages["activite"], "en3d": 1}}).status_code, 400)
        self.client.patch("/api/reglages", json={"activite": reglages["activite"]})
        # vue 3D : exagération de 1 à 5 au pas de 0,5, 1 par défaut ; mêmes bornes que le curseur x3D de la page
        self.assertEqual(reglages["activite"]["exageration"], 1)
        bornes = re.search(r"EXAGERATION = \{ min: ([\d.]+), max: ([\d.]+), pas: ([\d.]+) \}",
                           (RACINE / "web/js/pages/activite/vue3d.js").read_text(encoding="utf-8"))
        self.assertEqual(tuple(float(b) for b in bornes.groups()), EXAGERATION)
        exagere = self.client.patch("/api/reglages", json={"activite": {**reglages["activite"], "exageration": 2.5}}).json()
        self.assertEqual(exagere["activite"]["exageration"], 2.5)
        for invalide in (0.5, 5.5, 1.2, "2", True):
            self.assertEqual(self.client.patch("/api/reglages", json={"activite": {**reglages["activite"], "exageration": invalide}})
                             .status_code, 400, invalide)
        self.client.patch("/api/reglages", json={"activite": reglages["activite"]})
        # heatmap : épaisseur (rouge de la palette automatique, dans la page) ; fond sombre propre à la page (voile de 0 à 0,8) ;
        # mêmes bornes que la page
        course = {"vitesse": 120, "pauses": False, "rayon": 15}  # course : 1 min = 2 h, pauses exclues, traces à 15 m ; mêmes bornes
        self.assertEqual(reglages["heatmap"], {"epaisseur": 1, "course": course})
        vitesses = re.search(r"VITESSES_COURSE = \[([\d, ]+)\];", (RACINE / "web/js/donnees/passages.js").read_text(encoding="utf-8"))
        self.assertEqual(tuple(int(v) for v in vitesses.group(1).split(",")), VITESSES_COURSE)
        rayon = re.search(r"RAYON_COURSE = \{ min: (\d+), max: (\d+), pas: (\d+) \}", (RACINE / "web/js/donnees/passages.js").read_text(encoding="utf-8"))
        self.assertEqual(tuple(int(b) for b in rayon.groups()), RAYON_COURSE)
        bornes = re.search(r"EPAISSEUR = \{ min: ([\d.]+), max: ([\d.]+), pas: ([\d.]+), defaut: 1 \}",
                           (RACINE / "web/js/donnees/passages.js").read_text(encoding="utf-8"))
        self.assertEqual(tuple(float(b) for b in bornes.groups()), EPAISSEUR)
        voile = re.search(r"VOILE_MAX = ([\d.]+);", (RACINE / "web/js/rendu/fond-sombre.js").read_text(encoding="utf-8"))
        self.assertEqual(float(voile.group(1)), VOILE_MAX)
        enregistre = self.client.patch("/api/reglages", json={"heatmap": {"epaisseur": 2.25, "course": {"vitesse": 480, "pauses": True, "rayon": 30}}, "fonds_reglages": {
            **reglages["fonds_reglages"], "sombre": {"voile": 0.456}}}).json()
        self.assertEqual((enregistre["heatmap"], enregistre["fonds_reglages"]["sombre"]), ({"epaisseur": 2.25, "course": {"vitesse": 480, "pauses": True, "rayon": 30}}, {"voile": 0.46}))
        au_plus = self.client.patch("/api/reglages", json={"heatmap": {"epaisseur": 1, "course": {**course, "rayon": 100}}}).json()
        self.assertEqual(au_plus["heatmap"]["course"]["rayon"], 100)
        sans_rayon = self.client.patch("/api/reglages", json={"heatmap": {"epaisseur": 2.25, "course": {"vitesse": 480, "pauses": True}}}).json()
        self.assertEqual(sans_rayon["heatmap"]["course"]["rayon"], 15)  # page ouverte avant la V3.9
        connexion = principal.stockage.ouvrir(principal.configuration.BASE)  # nmax réglé à la main (premier essai) : oublié
        connexion.execute("UPDATE reglages SET valeurs = json_set(valeurs, '$.heatmap.nmax', 12)")
        connexion.commit()
        self.assertEqual(principal.stockage.lire_reglages(connexion, 1)["heatmap"]["epaisseur"], 2.25)
        connexion.execute("UPDATE reglages SET valeurs = json_remove(valeurs, '$.heatmap.course')")  # avant la V3.8 : défaut
        connexion.commit()
        self.assertEqual(principal.stockage.lire_reglages(connexion, 1)["heatmap"], {"epaisseur": 2.25, "course": course})
        connexion.close()
        for invalide in ({"heatmap": {"epaisseur": 0.3}}, {"heatmap": {"epaisseur": 1.1}}, {"heatmap": {"epaisseur": True}},
                         {"heatmap": {"epaisseur": 1, "course": {"vitesse": 90, "pauses": False}}},
                         {"heatmap": {"epaisseur": 1, "course": {"vitesse": 120}}},
                         {"heatmap": {"epaisseur": 1, "course": {"vitesse": True, "pauses": False}}},
                         {"heatmap": {"epaisseur": 1, "course": 120}},
                         *({"heatmap": {"epaisseur": 1, "course": {**course, "rayon": r}}} for r in (0, 12, 105, "15", True)),
                         {"heatmap": {}}, {"heatmap": 30}, {"fond": "sombre"}, {"fond_activite": "sombre"}, {"fonds_reglages": {"sombre": {"voile": 0.9}}},
                         {"fonds_reglages": {"sombre": 0.5}}):
            self.assertEqual(self.client.patch("/api/reglages", json=invalide).status_code, 400, invalide)
        self.client.patch("/api/reglages", json={"heatmap": reglages["heatmap"], "fonds_reglages": reglages["fonds_reglages"]})
        self.assertIs(reglages["activite"]["legende_masquee"], False)
        replie = self.client.patch("/api/reglages", json={"activite": {**reglages["activite"], "legende_masquee": True}}).json()
        self.assertIs(replie["activite"]["legende_masquee"], True)
        self.assertEqual(self.client.patch("/api/reglages", json={"activite": {**reglages["activite"], "legende_masquee": "oui"}})
                         .status_code, 400)
        self.client.patch("/api/reglages", json={"activite": reglages["activite"]})
        activite = {**reglages["activite"], "couleur": "aucune",
                    "couleurs_paliers": {"pente_abs": ["#0070c0", "#00B050", "#FFC000", "#C00000", "#FF0000"]}}
        enregistre = self.client.patch("/api/reglages", json={"activite": activite}).json()["activite"]
        self.assertEqual(enregistre["couleurs_paliers"], {"pente_abs": ["#0070C0", "#00B050", "#FFC000", "#C00000", "#FF0000"]})
        self.assertEqual(enregistre["couleur"], "aucune")
        for invalide in ({"pente_abs": ["#123456", "#0070C0"]}, {"pente": ["#0070C0", "#C00000"]}, {"pente_abs": ["#0070C0"]}):
            self.assertEqual(self.client.patch("/api/reglages", json={"activite": {**activite, "couleurs_paliers": invalide}})
                             .status_code, 400, invalide)
        connexion = principal.stockage.ouvrir(principal.configuration.BASE)  # réglage d'une version antérieure
        connexion.execute("UPDATE reglages SET valeurs = json_set(json_remove(valeurs, '$.activite.panneau_replie'), "
                          "'$.activite.paliers.pente', json('[-5, 0, 5]'))")
        connexion.commit()
        lus = principal.stockage.lire_reglages(connexion, 1)["activite"]
        self.assertIs(lus["panneau_replie"], False)
        self.assertNotIn("pente", lus["paliers"])  # paliers de la pente signée oubliés
        connexion.close()
        self.assertEqual(reglages["activite"]["variables"], ["altitude", "vitesse"])
        invalides = ({"fonds_reglages": {"plan-ign": {"gamma": 5, "saturation": 0}}}, {"inconnu": 1},
                     {"cadrage": [5.2, 45.5, 4.5, 45.9]},
                     {"activite": {**reglages["activite"], "paliers": {"vitesse": [30, 10]}}})
        for invalide in invalides:
            self.assertEqual(self.client.patch("/api/reglages", json=invalide).status_code, 400)
        cadrage = self.client.patch("/api/reglages", json={"cadrage": [4.5, 45.5, 5.2, 45.9]}).json()["cadrage"]
        self.assertEqual(cadrage, [4.5, 45.5, 5.2, 45.9])

    def test_2b_reglages_de_fonctionnement(self):
        """Onglet Application : valeurs contrôlées, jamais à moitié remises à l'origine ; mêmes bornes dans la page."""
        bons = {"import_initial": 200, "fuseau": "America/Montreal"}
        self.assertEqual(self.client.patch("/api/reglages", json={"application": bons}).json()["application"], bons)
        for invalide in ({"import_initial": 0}, {"import_initial": 5001}, {"import_initial": 1.5}, {"import_initial": True},
                         {"fuseau": "Paris"}, {"fuseau": "../etc/passwd"}, {"fuseau": None}, {"autre": 1}):
            self.assertEqual(self.client.patch("/api/reglages", json={"application": {**bons, **invalide}}).status_code, 400, invalide)
        self.assertEqual(self.client.patch("/api/reglages", json={"application": {"import_initial": 5}}).status_code, 400)
        page = (RACINE / "web/js/pages/parametres/application.js").read_text(encoding="utf-8")
        self.assertIn(f"IMPORT_INITIAL = {{ min: {IMPORT_INITIAL[0]}, max: {IMPORT_INITIAL[1]} }}", page)
        gpx = fichier_gpx("2015-07-01T12:00:00+00:00")
        familles = self.client.get("/api/familles").json()
        self.assertEqual(self.client.post("/api/gpx", data={"type": familles["types"][0]["type"]}, files=[("fichiers", ("m.gpx", gpx, "application/gpx+xml"))]).json()["importees"], 1)
        ligne = next(l for l in self.client.get("/api/activites").json()["lignes"] if any(str(c).startswith("2015-07-01") for c in l))
        self.assertEqual(self.client.get(f"/api/activites/{ligne[0]}").json()["debut"], "2015-07-01T08:00:00")  # heure de Montréal
        connexion = principal.stockage.ouvrir(principal.configuration.BASE)  # la base est commune aux tests suivants
        try:
            with connexion:
                connexion.execute("DELETE FROM activites WHERE id = ?", (ligne[0],))
        finally:
            connexion.close()
        self.client.patch("/api/reglages", json={"application": {**bons, "fuseau": "Europe/Paris"}})

    def test_3_cle_garmin_et_securite(self):
        origine = source_garmin.obtenir_jeton
        try:
            source_garmin.obtenir_jeton = lambda cle: (_ for _ in ()).throw(ErreurSource("Garmin refuse la clé API"))
            self.assertEqual(self.client.put("/api/garmin/cle", json={"cle": "b" * 40}).status_code, 400)
            source_garmin.obtenir_jeton = lambda cle: "jeton"
            self.assertEqual(self.client.put("/api/garmin/cle", json={"cle": "court"}).status_code, 400)
            etat = self.client.put("/api/garmin/cle", json={"cle": "c" * 40}).json()
        finally:
            source_garmin.obtenir_jeton = origine
        self.assertTrue(etat["cle"])
        self.assertNotIn("c" * 40, json.dumps(self.client.get("/api/garmin").json()))
        self.assertEqual(oct(os.stat(os.environ["TRACKER_COFFRE"]).st_mode & 0o777), "0o600")
        reponse = self.client.patch("/api/reglages", json={"gamma": 1}, headers={"Sec-Fetch-Site": "cross-site"})
        self.assertEqual(reponse.status_code, 403)
        principal.coffre.modifier(lambda c: {})
        self.assertEqual(self.client.post("/api/import").status_code, 409)
        self.assertEqual(self.client.get("/").headers["cache-control"], "no-cache")


GPX = """<?xml version="1.0" encoding="UTF-8"?>
<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1" creator="gpx.py">
<trk><trkseg>{}</trkseg></trk></gpx>"""


def fichier_gpx(depart: str, points: int = 120, decalage: float = 0.0) -> bytes:
    t0 = datetime.fromisoformat(depart)
    corps = "".join(
        f'<trkpt lat="{45.77 + i * 1e-4 + decalage:.6f}" lon="4.866"><ele>{176 + i * 0.5:.1f}</ele>'
        f'<time>{(t0 + timedelta(seconds=i * 2)).strftime("%Y-%m-%dT%H:%M:%SZ")}</time></trkpt>' for i in range(points))
    return GPX.format(corps).encode()


class SuiteArchive2(unittest.TestCase):  # après Serveur : la base est commune
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(principal.app).__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.client.__exit__(None, None, None)

    def test_types_perso_reclassement_carnet_gpx(self):
        familles = self.client.get("/api/familles").json()["familles"]
        velo = familles[0]["id"]
        donnees = self.client.post("/api/types", json={"libelle": "Vélo gravel", "famille": velo}).json()
        perso = next(t for t in donnees["types"] if t["libelle"] == "Vélo gravel")
        self.assertEqual((perso["type"], perso["famille"]), ("perso_velo_gravel", velo))

        envoi = self.client.post("/api/gpx", data={"type": perso["type"]}, files=[
            ("fichiers", ("a.gpx", fichier_gpx("2016-04-09T12:27:09+00:00"), "application/gpx+xml")),
            ("fichiers", ("b.gpx", fichier_gpx("2016-04-09T12:28:00+00:00", decalage=0.01), "application/gpx+xml")),
            ("fichiers", ("a-bis.gpx", fichier_gpx("2016-04-09T12:27:09+00:00"), "application/gpx+xml")),
            ("fichiers", ("c.gpx", b"<gpx>", "application/gpx+xml"))])
        bilan = envoi.json()
        self.assertEqual((bilan["importees"], bilan["doublons"], len(bilan["erreurs"])), (1, 2, 1))
        activite = next(l for l in self.client.get("/api/activites").json()["lignes"] if l[2] == perso["type"])
        fiche = self.client.get(f"/api/activites/{activite[0]}").json()
        self.assertEqual((fiche["source"], fiche["debut"], fiche["lien"]), ("gpx", "2016-04-09T14:27:09", None))
        self.assertEqual(len(fiche["series"]["latlng"]), 120)
        self.assertGreater(fiche["denivele"], 50)
        # course de la heatmap : départ au point 50 de la trace (à 2 m), temps depuis ce passage ; point invalide refusé
        course = self.client.get("/api/course", params={"lat": 45.775, "lng": 4.86603}).json()
        portion = course[str(activite[0])]
        self.assertEqual((len(portion["temps"]), portion["temps"][:3], portion["polyligne"].count(" ")), (70, [0, 2, 4], 0))
        self.assertEqual(portion["mouvement"], portion["temps"])  # 5,5 m/s sans pause
        self.assertEqual(self.client.get("/api/course", params={"lat": 45.775, "lng": 4.8665}).json(), {})  # à 39 m
        cale = self.client.get("/api/course", params={"lat": 45.775, "lng": 4.8665, "tolerance": 50}).json()
        self.assertEqual(cale[str(activite[0])]["polyligne"], portion["polyligne"])  # calé sur la trace (point 50)
        self.assertEqual(self.client.get("/api/course", params={"lat": 45.775, "lng": 4.8665, "tolerance": 30}).json(), {})
        # à 39 m de la trace : hors d'un rayon de 15 m, dans un rayon de 45 m
        self.assertEqual(self.client.get("/api/course", params={"lat": 45.775, "lng": 4.8665, "rayon": 15}).json(), {})
        self.assertIn(str(activite[0]), self.client.get("/api/course", params={"lat": 45.775, "lng": 4.8665, "rayon": 45}).json())
        self.assertIn(str(activite[0]), self.client.get("/api/course", params={"lat": 45.775, "lng": 4.8665, "rayon": 100}).json())
        for invalide in ({"lat": 45.775, "lng": 4.866, "rayon": 4}, {"lat": 45.775, "lng": 4.866, "rayon": 101}, {"lat": 95, "lng": 4.866}, {"lat": 45.775, "lng": 4.866, "tolerance": 2001},
                         {"lat": 45.775, "lng": 4.866, "tolerance": -1}):
            self.assertEqual(self.client.get("/api/course", params=invalide).status_code, 400, invalide)
        traces = self.client.get("/api/traces?niveau=0")  # séries et trace écrites avec l'activité
        self.assertIn(str(activite[0]), traces.json())
        self.assertIn("frame-ancestors 'none'", traces.headers["content-security-policy"])

        self.assertEqual(self.client.delete(f"/api/types/{perso['type']}").status_code, 400)  # type d'origine d'une activité importée
        self.assertEqual(self.client.put(f"/api/activites/{activite[0]}/type", json={"type": "inconnu"}).status_code, 400)
        self.client.put(f"/api/activites/{activite[0]}/type", json={"type": "hiking"})
        self.assertEqual(self.client.get(f"/api/activites/{activite[0]}").json()["type"], "hiking")
        self.client.put(f"/api/activites/{activite[0]}/type", json={"type": None})
        self.assertEqual(self.client.get(f"/api/activites/{activite[0]}").json()["type"], perso["type"])

        # groupes du carnet : type, nom facultatif, zones d'inclusion et d'exclusion
        zone = {"sens": "inclusion", "anneau": [[4.8, 45.7], [4.9, 45.7], [4.9, 45.8]]}
        velo = self.client.post("/api/groupes", json={"type": "cycling", "zones": [zone]}).json()["id"]
        ski = self.client.post("/api/groupes", json={"type": "resort_skiing", "nom": " Ski alpin "}).json()
        self.assertEqual(next(g for g in ski["groupes"] if g["id"] == ski["id"])["nom"], "Ski alpin")
        for invalide in ({"type": "inconnu"}, {"type": "cycling", "zones": [{**zone, "sens": "autre"}]},
                         {"type": "cycling", "zones": [{**zone, "anneau": zone["anneau"][:2]}]},
                         {"type": "cycling", "zones": [{**zone, "anneau": [[4.8, 95], [4.9, 45], [5, 45]]}]}, {"type": "cycling", "zones": ["x"]}):
            self.assertEqual(self.client.post("/api/groupes", json=invalide).status_code, 400, invalide)
        groupes = self.client.put(f"/api/groupes/{velo}", json={"nom": "Vélo de ville", "zones": []}).json()
        self.assertEqual({k: v for k, v in groupes[0].items() if k != "id"}, {"type": "cycling", "nom": "Vélo de ville", "zones": []})
        composant = {"groupe": velo, "nom": "chaîne Toti", "pose": "2026-04-01", "indicateur": "km", "seuil": 2500}
        self.assertEqual(len(self.client.post("/api/composants", json=composant).json()), 1)
        for invalide in ({**composant, "pose": "01/04/2026"}, {**composant, "indicateur": "echeance"},
                         {**composant, "retrait": "2026-01-01"}, {**composant, "groupe": 999}, {**composant, "groupe": True}):
            self.assertEqual(self.client.post("/api/composants", json=invalide).status_code, 400, invalide)
        self.assertEqual(self.client.delete(f"/api/groupes/{velo}").status_code, 400)  # groupe qui a un composant
        liste = self.client.post("/api/composants", json={"groupe": ski["id"], "nom": "fartage", "pose": "2022-01-01",
                                                         "indicateur": "echeance", "echeance": "2027-01-01"}).json()
        fart = next(c for c in liste if c["nom"] == "fartage")
        liste = self.client.put(f"/api/composants/{fart['id']}", json={**fart, "retrait": "2026-11-01"}).json()
        self.assertEqual(liste[-1]["retrait"], "2026-11-01")
        self.assertEqual(len(self.client.delete(f"/api/composants/{fart['id']}").json()), 1)
        self.assertEqual(len(self.client.delete(f"/api/groupes/{ski['id']}").json()), 1)

    def test_rogner_une_activite(self):
        envoi = self.client.post("/api/gpx", data={"type": "cycling"}, files=[
            ("fichiers", ("r.gpx", fichier_gpx("2016-05-01T08:00:00+00:00"), "application/gpx+xml"))])
        self.assertEqual(envoi.json()["importees"], 1)
        identifiant = max(l[0] for l in self.client.get("/api/activites").json()["lignes"])
        avant = self.client.get(f"/api/activites/{identifiant}").json()
        self.assertEqual((len(avant["series"]["temps"]), avant["duree_totale"]), (120, 238))

        url = f"/api/activites/{identifiant}/rogner"
        for invalide in ({"debut": 0, "fin": 1000}, {"debut": 40, "fin": 50}, {"debut": "a", "fin": 100},
                         {"debut": True, "fin": 100}, {"debut": 40}):
            self.assertEqual(self.client.put(url, json=invalide).status_code, 400, invalide)
        self.assertEqual(self.client.put("/api/activites/99999/rogner", json={"debut": 40, "fin": 120}).status_code, 404)

        version = self.client.get("/api/activites").headers.get("etag")
        champs = self.client.put(url, json={"debut": 40, "fin": 120}).json()   # points 20 à 60 : 41 points
        apres = self.client.get(f"/api/activites/{identifiant}").json()
        self.assertEqual((len(apres["series"]["temps"]), apres["series"]["temps"][0], apres["series"]["temps"][-1]), (41, 0, 80))
        self.assertEqual((apres["series"]["distance"][0], apres["duree_totale"], apres["id"]), (0.0, 80, identifiant))
        self.assertEqual((apres["debut_utc"], apres["debut"]), (avant["debut_utc"] + 40, "2016-05-01T10:00:40"))
        self.assertEqual(apres["distance"], champs["distance"])
        self.assertAlmostEqual(apres["distance"], avant["distance"] * 40 / 119, delta=1.0)
        self.assertEqual(apres["mesures"], {})
        self.assertLess(apres["denivele"], avant["denivele"])
        self.assertEqual(self.client.put(url, json={"debut": 0, "fin": 80}).status_code, 400)   # plus rien à retirer
        self.assertNotEqual(self.client.get("/api/activites").headers.get("etag"), version)     # version incrémentée


class SuiteSynchronisation(unittest.TestCase):  # après les autres : base commune
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(principal.app).__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.client.__exit__(None, None, None)

    def test_comparaison_et_suppression(self):
        principal.coffre.modifier(lambda c: {"utilisateurs": {"1": {"cle": "k" * 40, "enregistree": 1}}})
        lignes = self.client.get("/api/activites").json()["lignes"]
        garmin = [l for l in lignes if self.client.get(f"/api/activites/{l[0]}").json()["source"] == "garmin"]
        gpx = [l for l in lignes if l not in garmin]
        self.assertTrue(garmin and gpx)
        gardees = [_activite(n) for n in range(2, 7)]  # 1001 supprimée chez Garmin
        origine = api_garmin._fabrique_source
        api_garmin._fabrique_source = lambda en_pause: SourceFactice(gardees)
        try:
            resultat = self.client.post("/api/garmin/comparaison").json()
            api_garmin._fabrique_source = lambda en_pause: SourceFactice([])
            self.assertEqual(self.client.post("/api/garmin/comparaison").status_code, 502)  # liste vide : prudence
        finally:
            api_garmin._fabrique_source = origine
        self.assertEqual([a["id_source"] for a in resultat["absentes"]], ["1001"])
        self.assertEqual(len(lignes), len(self.client.get("/api/activites").json()["lignes"]))  # rien retiré
        ids = [a["id"] for a in resultat["absentes"]] + [gpx[0][0]]  # un GPX glissé dans la liste : ignoré
        self.assertEqual(self.client.post("/api/garmin/suppression", json={"ids": ids}).json(), {"supprimees": 1})
        self.assertEqual(len(self.client.get("/api/activites").json()["lignes"]), len(lignes) - 1)
        self.assertEqual(self.client.get(f"/api/activites/{gpx[0][0]}").status_code, 200)
        reglages = self.client.patch("/api/reglages", json={"distance": {"mode": "plus", "seuil": 60}}).json()
        self.assertEqual(reglages["distance"], {"mode": "plus", "seuil": 60})
        self.assertEqual(self.client.patch("/api/reglages", json={"distance": {"mode": "plus", "seuil": 50}}).status_code, 400)


class Garmin(unittest.TestCase):
    def setUp(self):
        self.pauses = []
        self.source = source_garmin.SourceGarmin("k" * 40, self.pauses.append)
        self.reponses, self.requetes = [], []
        self._origines = (source_garmin._http, source_garmin.obtenir_jeton, source_garmin.time.sleep,
                          source_garmin.ECART_S)
        source_garmin.obtenir_jeton = lambda cle: "jeton"
        source_garmin.time.sleep = lambda s: None
        source_garmin.ECART_S = 0

        def http(methode, chemin, entetes, parametres=None):
            self.requetes.append((chemin, parametres))
            return self.reponses.pop(0)
        source_garmin._http = http

    def tearDown(self):
        (source_garmin._http, source_garmin.obtenir_jeton, source_garmin.time.sleep,
         source_garmin.ECART_S) = self._origines

    @staticmethod
    def _brute(numero: int) -> dict:
        debut = datetime(2026, 11, 8, 14, 0, tzinfo=timezone.utc) - timedelta(days=numero)
        return {"activityId": 25000 + numero, "activityName": f"A{numero}", "activityType": {"typeKey": "cycling"},
                "startTimeGMT": debut.strftime("%Y-%m-%d %H:%M:%S"),
                "startTimeLocal": (debut + timedelta(hours=1)).strftime("%Y-%m-%d %H:%M:%S"),
                "distance": 43416.05, "duration": 7224.0, "elapsedDuration": 8016.9, "movingDuration": 7155.0,
                "elevationGain": 648.7, "averageHR": 138.0, "maxHR": 174.0, "averageBikingCadenceInRevPerMinute": 74.0,
                "manualActivity": False}

    def test_liste_limite_et_increment(self):
        page = [self._brute(n) for n in range(100)]
        self.reponses = [(200, {}, json.dumps(page).encode()), (200, {}, json.dumps([self._brute(100)]).encode())]
        lot = list(self.source.activites(None, 101))
        self.assertEqual(len(lot), 101)
        self.assertEqual([r[1]["start"] for r in self.requetes], [0, 100])
        a = lot[0]
        self.assertEqual((a["id_source"], a["debut_local"], a["duree"], a["duree_totale"]),
                         ("25000", "2026-11-08T15:00:00", 7155, 8016))
        self.assertEqual(a["mesures"], {"fc_moyenne": 138, "fc_max": 174, "cadence_moyenne": 74})
        # import suivant : arrêt à la première activité déjà couverte, sans page supplémentaire
        self.reponses, self.requetes = [(200, {}, json.dumps(page).encode())], []
        self.assertEqual(len(list(self.source.activites(lot[3]["debut_utc"], None))), 3)
        self.assertEqual(len(self.requetes), 1)

    def test_jeton_renouvele_puis_429(self):
        self.reponses = [(401, {}, b""), (429, {"Retry-After": "120"}, b""), (200, {}, b"[]")]
        self.assertEqual(list(self.source.activites(None, 10)), [])
        self.assertEqual(self.pauses[1], None)
        self.assertGreaterEqual(self.pauses[0] - time.time(), 115)
        self.reponses = [(429, {}, b"")] * 4
        with self.assertRaises(QuotaAtteint):
            list(self.source.activites(None, 10))

    def test_series_fit(self):
        self.reponses = [(200, {}, archive(fichier_fit()))]
        series = self.source.series("1")
        self.assertEqual(series["temps"], [0, 2, 4, 6, 8, 10])
        self.assertEqual(series["latlng"][0], [45.75, 4.87])
        self.assertIsNone(series["latlng"][-1])
        self.assertEqual(series["frequence_cardiaque"][-1], 99)
        self.assertEqual(sorted(series), ["altitude", "distance", "frequence_cardiaque", "latlng", "temps"])
        self.reponses = [(200, {}, archive(b"<gpx/>", "1.gpx"))]
        with self.assertRaises(Introuvable):
            self.source.series("1")
        self.reponses = [(200, {}, b"pas une archive")]
        with self.assertRaises(Introuvable):
            self.source.series("1")

    def test_fit_sans_gps(self):
        series = lecture_fit.series(fichier_fit(gps=False))
        self.assertNotIn("latlng", series)
        self.assertEqual(len(series["frequence_cardiaque"]), 6)


if __name__ == "__main__":
    unittest.main()

"""Réglages de l'utilisateur (valeurs par défaut, contrôle de chaque clé) et zones de fréquence cardiaque."""

import json
import re
from zoneinfo import available_timezones

from .commun import _date, _nombre


PERIODES_GLISSANTES = ("30j", "3m", "6m", "1a", "2a")
SEUILS_DISTANCE = (20, 40, 60, 80, 100)
# Filtres de Traces (clés de premier niveau) ; la heatmap a les siens, de même forme : réglage `filtres_heatmap`.
FILTRES = ("periode", "distance", "familles_masquees", "types_masques")
TEINTES_PALIERS = ("#C00000", "#FF0000", "#FFC000", "#FFFF00", "#92D050", "#00B050", "#00B0F0", "#0070C0")
REGLAGES_DEFAUT = {
    "periode": {"mode": "glissante", "valeur": "1a"},
    "familles_masquees": [],
    "types_masques": [],
    "piscine": False,  # séances de natation en piscine (sans trace) dans la sélection de l'accueil
    "distance": {"mode": "toutes", "seuil": 40},  # filtre de distance de Traces : toutes, moins de, plus de (km)
    "filtres_heatmap": None,  # filtres de la heatmap (clés FILTRES), indépendants ; None (jamais enregistrés) : ceux de Traces
    "fond": "plan-ign",  # fond de l'accueil
    "fond_activite": "plan-ign",  # fond de la page d'une activité
    "fonds_reglages": {},  # par fond : gamma (0,4 à 4), saturation, luminosite, contraste (-1 à 1)
    "table": {"hauteur": 0.33, "repliee": False},
    "cadrage": None,  # emprise [ouest, sud, est, nord] retenue par l'utilisateur ; None : cadrer sur les traces
    "activite": {  # page d'une activité
        "abscisse": "temps", "variables": ["altitude", "vitesse", "frequence_cardiaque"],
        "couleur": "vitesse", "mode": "continu", "synchro": True, "paliers": {},  # couleur : variable ou « aucune »
        "panneau_replie": False, "profil_replie": False, "profil_hauteur": 0.34, "legende_masquee": False,
        "couleurs_paliers": {},  # par variable : couleur de chaque palier, parmi TEINTES_PALIERS
        "exageration": 1,  # vue 3D : exagération du relief (la trace y est plaquée)
        "en3d": False,  # dernière vue choisie (2D ou 3D) : la page s'y ouvre
    },
    "carnet": {"groupes": [], "composants": [], "replies": []},  # ordre des groupes et des composants, groupes repliés
    "heatmap": {  # facteur de l'épaisseur des traits (rouge de la palette : automatique, dans la page ; fond :
        "epaisseur": 1,  # fonds_reglages["sombre"])
        # course des traces : minutes de course par minute réelle, pauses comprises, distance au point choisi (m)
        "course": {"vitesse": 120, "pauses": False, "rayon": 15},
    },
    "tableau": {  # tableau de bord : filtres généraux, graphique d'évolution, comparaison des années
        "metrique": "distance", "familles_masquees": [], "types_masques": [],
        "evolution": {"jours": 365, "fin": None},  # vue glissante : jours affichés, dernier jour (None : aujourd'hui)
        "comparaison": {"masquees": [], "vue": {"debut": 0, "jours": 365}},  # vue : fenêtre zoomée de l'axe des jours (0 à 365)
        "replies": [],  # cartes repliées : « evolution », « comparaison »
    },
    "application": {  # fonctionnement du serveur (Paramètres, onglet Application)
        "import_initial": 100,  # activités lues au tout premier import Garmin (les plus récentes) ; ensuite, toutes les nouvelles
        "fuseau": "Europe/Paris",  # heure locale des fichiers GPX importés (horodatés en UTC)
    },
}
IMPORT_INITIAL = (1, 5000)  # bornes de application.import_initial (mêmes valeurs dans web/js/pages/parametres/application.js)
VARIABLES = ("altitude", "vitesse", "pente", "frequence_cardiaque", "cadence", "puissance", "temperature")
# paliers : pente en valeur absolue ; vitesse propre à chaque unité d'affichage
PALIERS = tuple(v for v in VARIABLES if v != "pente") + ("pente_abs", "allure_km", "allure_100m")
CARTES_TABLEAU = ("evolution", "comparaison")  # cartes repliables du tableau de bord
COMPARAISON_JOURS = (28, 365)  # comparaison des années : de 4 semaines à l'année entière (intervalles de l'axe des jours)
EVOLUTION_JOURS = (56, 10958)  # vue d'évolution : de 8 semaines à 30 ans
# Fonds Relief (altitudes en dégradé) et Pente (classes) : page d'une activité seulement (web/js/config/relief.js, mêmes bornes).
# Seuils : bornes (exclues pour la pente), nombre ; couleurs : une par seuil (relief), une de plus que de seuils (pente).
BORNES_RELIEF = {
    "relief": {"min": 0, "max": 9000, "exclus": False, "nombre": (2, 12), "couleurs_en_plus": 0},
    "pente": {"min": 0, "max": 90, "exclus": True, "nombre": (1, 12), "couleurs_en_plus": 1},
}
FONDS_ACTIVITE_SEULS = tuple(BORNES_RELIEF)
COULEUR_HEX = re.compile(r"#[0-9a-fA-F]{6}")
# Heatmap : fond sombre (voile noir, mêmes bornes que web/js/rendu/fond-sombre.js), propre à cette page ; facteur de l'épaisseur
# (minimum, maximum, pas : EPAISSEUR de web/js/donnees/passages.js) ; vitesses de la course (VITESSES_COURSE du même module).
FONDS_HEATMAP_SEULS = ("sombre",)
VOILE_MAX = 0.8
EPAISSEUR = (0.5, 3, 0.25)
VITESSES_COURSE = (10, 30, 60, 120, 240, 480)
RAYON_COURSE = (5, 100, 5)  # course : distance des traces au point choisi, en mètres (RAYON_COURSE du même module)
EXAGERATION = (1, 5, 0.5)  # vue 3D : minimum, maximum, pas (mêmes bornes que pages/activite/vue3d.js)


# --- Réglages -------------------------------------------------------------------------------------

def lire_reglages(connexion, utilisateur: int) -> dict:
    ligne = connexion.execute("SELECT valeurs FROM reglages WHERE utilisateur = ?", (utilisateur,)).fetchone()
    enregistres = json.loads(ligne[0])
    reglages = {cle: enregistres.get(cle, defaut) for cle, defaut in REGLAGES_DEFAUT.items()}
    for cle in ("activite", "carnet", "tableau", "heatmap", "application"):  # réglages composés : clés ajoutées depuis l'enregistrement
        reglages[cle] = {**REGLAGES_DEFAUT[cle], **reglages[cle]}
    for cle in ("evolution", "comparaison"):
        reglages["tableau"][cle] = {**REGLAGES_DEFAUT["tableau"][cle], **reglages["tableau"][cle]}
    reglages["heatmap"]["course"] = {**REGLAGES_DEFAUT["heatmap"]["course"], **reglages["heatmap"].get("course", {})}
    # filtres de la heatmap jamais enregistrés : ceux de Traces, figés au premier enregistrement d'un réglage, quel qu'il soit
    # (modifier_reglages écrit tout) ; ensuite, les deux pages sont indépendantes
    if reglages["filtres_heatmap"] is None:
        reglages["filtres_heatmap"] = {cle: reglages[cle] for cle in FILTRES}
    # heatmap : nmax réglé à la main (premier essai de la V3.7, rouge automatique depuis) oublié
    reglages["heatmap"] = {cle: reglages["heatmap"][cle] for cle in REGLAGES_DEFAUT["heatmap"]}
    # paliers d'une variable abandonnée (pente signée avant la V2.7) : oubliés
    activite = reglages["activite"]
    for cle in ("paliers", "couleurs_paliers"):
        activite[cle] = {k: v for k, v in activite[cle].items() if k in PALIERS}
    # fonds Relief et Pente : un réglage d'une forme antérieure (essai de la V3.6 : couleurs exclusives, ombrage vrai ou faux) est
    # oublié ; sinon le prochain enregistrement de fonds_reglages, qui les renvoie tous, serait refusé
    fonds = reglages["fonds_reglages"]
    for fond in FONDS_ACTIVITE_SEULS:
        if fond in fonds:
            try:
                _verifier_relief(fond, fonds[fond])
            except ValueError:
                del fonds[fond]
    return reglages


def _verifier_relief(fond: str, reglage) -> dict:
    """Réglages d'un fond Relief ou Pente : opacité de l'ombrage ; seuils et couleurs facultatifs (valeurs par défaut du
    navigateur s'ils manquent)."""
    if not isinstance(reglage, dict):
        raise ValueError(f"fonds_reglages : ombrage, seuils et couleurs du fond {fond} attendus")
    bornes = BORNES_RELIEF[fond]
    propres = {"ombrage": round(_nombre(reglage.get("ombrage", 0.55), 0, 1, "ombrage"), 2)}
    seuils = reglage.get("seuils")
    if seuils is not None:
        minimum, maximum = bornes["nombre"]
        if not isinstance(seuils, list) or not minimum <= len(seuils) <= maximum:
            raise ValueError(f"fonds_reglages : de {minimum} à {maximum} seuils pour le fond {fond}")
        nombres = [_nombre(v, bornes["min"], bornes["max"], "seuil") for v in seuils]
        if bornes["exclus"] and any(v in (bornes["min"], bornes["max"]) for v in nombres):
            raise ValueError(f"fonds_reglages : seuils strictement entre {bornes['min']} et {bornes['max']} pour le fond {fond}")
        if any(a >= b for a, b in zip(nombres, nombres[1:])):
            raise ValueError(f"fonds_reglages : seuils croissants attendus pour le fond {fond}")
        propres["seuils"] = [int(v) if v.is_integer() else v for v in nombres]
    couleurs = reglage.get("couleurs")
    if couleurs is not None:
        attendu = len(propres["seuils"]) + bornes["couleurs_en_plus"] if "seuils" in propres else None
        if (not isinstance(couleurs, list) or not 2 <= len(couleurs) <= 13
                or not all(isinstance(c, str) and COULEUR_HEX.fullmatch(c) for c in couleurs)
                or (attendu is not None and len(couleurs) != attendu)):
            raise ValueError(f"fonds_reglages : couleurs « #rrggbb » du fond {fond}, une par classe")
        propres["couleurs"] = [c.lower() for c in couleurs]
    return propres


def _verifier_reglage(cle: str, valeur):
    if cle == "periode":
        mode = valeur.get("mode") if isinstance(valeur, dict) else None
        if mode == "tout":
            return {"mode": "tout"}
        if mode == "glissante" and valeur.get("valeur") in PERIODES_GLISSANTES:
            return {"mode": "glissante", "valeur": valeur["valeur"]}
        if mode in ("annee", "mois"):
            annee = int(_nombre(valeur.get("annee"), 1970, 2100, "année"))
            if mode == "annee":
                return {"mode": "annee", "annee": annee}
            return {"mode": "mois", "annee": annee, "mois": int(_nombre(valeur.get("mois"), 1, 12, "mois"))}
        raise ValueError("Période invalide")
    if cle == "familles_masquees":
        if not isinstance(valeur, list) or not all(isinstance(v, int) and not isinstance(v, bool) for v in valeur):
            raise ValueError("familles_masquees : liste d'identifiants attendue")
        return sorted(set(valeur))
    if cle == "types_masques":
        if not isinstance(valeur, list) or not all(isinstance(v, str) and len(v) <= 60 for v in valeur):
            raise ValueError("types_masques : liste de types attendue")
        return sorted(set(valeur))
    if cle == "distance":
        if not isinstance(valeur, dict) or valeur.get("mode") not in ("toutes", "moins", "plus") \
                or valeur.get("seuil") not in SEUILS_DISTANCE:
            raise ValueError("distance : mode (toutes, moins, plus) et seuil (20 à 100 km) attendus")
        return {"mode": valeur["mode"], "seuil": valeur["seuil"]}
    if cle == "filtres_heatmap":
        if not isinstance(valeur, dict) or set(valeur) != set(FILTRES):
            raise ValueError(f"filtres_heatmap : {', '.join(FILTRES)} attendus")
        return {filtre: _verifier_reglage(filtre, valeur[filtre]) for filtre in FILTRES}
    if cle == "piscine":
        if not isinstance(valeur, bool):
            raise ValueError("piscine : vrai ou faux attendu")
        return valeur
    if cle in ("fond", "fond_activite"):
        if not isinstance(valeur, str) or not valeur or len(valeur) > 30 or not valeur.replace("-", "").isalnum():
            raise ValueError("Fond de plan invalide")
        if cle == "fond" and valeur in FONDS_ACTIVITE_SEULS:
            raise ValueError("fond : les fonds Relief et Pente n'existent que sur la page d'une activité")
        if valeur in FONDS_HEATMAP_SEULS:
            raise ValueError(f"{cle} : le fond sombre n'existe que sur la heatmap")
        return valeur
    if cle == "fonds_reglages":
        if not isinstance(valeur, dict) or len(valeur) > 20:
            raise ValueError("fonds_reglages : dictionnaire par fond attendu")
        propres = {}
        for fond, reglage in valeur.items():
            if fond in FONDS_HEATMAP_SEULS:
                if not isinstance(reglage, dict):
                    raise ValueError(f"fonds_reglages : voile attendu pour le fond {fond}")
                propres[fond] = {"voile": round(_nombre(reglage.get("voile", 0), 0, VOILE_MAX, "voile"), 2)}
                continue
            _verifier_reglage("fond_activite", fond)
            if fond in FONDS_ACTIVITE_SEULS:
                propres[fond] = _verifier_relief(fond, reglage)
                continue
            if not isinstance(reglage, dict):
                raise ValueError("fonds_reglages : gamma, saturation, luminosité et contraste attendus")
            propres[fond] = {"gamma": round(_nombre(reglage.get("gamma", 1), 0.4, 4, "gamma"), 2),
                             **{cle_: round(_nombre(reglage.get(cle_, 0), -1, 1, cle_), 2)
                                for cle_ in ("saturation", "luminosite", "contraste")}}
        return propres
    if cle == "activite":
        if not isinstance(valeur, dict):
            raise ValueError("activite : dictionnaire attendu")
        variables = valeur.get("variables")
        paliers = valeur.get("paliers")
        if (valeur.get("abscisse") not in ("temps", "distance") or valeur.get("couleur") not in (*VARIABLES, "aucune")
                or valeur.get("mode") not in ("continu", "paliers") or not isinstance(valeur.get("synchro"), bool)
                or not isinstance(variables, list) or not set(variables) <= set(VARIABLES)
                or not isinstance(paliers, dict) or not set(paliers) <= set(PALIERS)):
            raise ValueError("activite : abscisse, variables, couleur, mode, synchro et paliers attendus")
        propres = {}
        for variable, seuils in paliers.items():
            if not isinstance(seuils, list) or not 1 <= len(seuils) <= 12:
                raise ValueError("paliers : de 1 à 12 seuils par variable")
            nombres = [_nombre(v, -1e6, 1e6, "seuil") for v in seuils]
            if nombres != sorted(set(nombres)):
                raise ValueError("paliers : seuils croissants attendus")
            propres[variable] = nombres
        couleurs = valeur.get("couleurs_paliers", {})
        if (not isinstance(couleurs, dict) or not set(couleurs) <= set(PALIERS)
                or not all(isinstance(liste, list) and 2 <= len(liste) <= 13 and all(
                    isinstance(c, str) and c.upper() in TEINTES_PALIERS for c in liste) for liste in couleurs.values())):
            raise ValueError("activite : couleurs des paliers à choisir parmi les huit teintes")
        booleens = {cle_: valeur.get(cle_, False) for cle_ in ("panneau_replie", "profil_replie", "legende_masquee", "en3d")}
        if not all(isinstance(v, bool) for v in booleens.values()):
            raise ValueError("activite : panneau_replie, profil_replie, legende_masquee et en3d vrais ou faux")
        minimum, maximum, pas = EXAGERATION
        exageration = _nombre(valeur.get("exageration", 1), minimum, maximum, "exageration")
        if (exageration / pas) % 1:
            raise ValueError(f"exageration : multiple de {pas} attendu")
        return {"abscisse": valeur["abscisse"], "variables": [v for v in VARIABLES if v in variables],
                "couleur": valeur["couleur"], "mode": valeur["mode"], "synchro": valeur["synchro"], "paliers": propres,
                **booleens, "profil_hauteur": round(_nombre(valeur.get("profil_hauteur", 0.34), 0.1, 0.8, "profil_hauteur"), 3),
                "couleurs_paliers": {v: [c.upper() for c in liste] for v, liste in couleurs.items()},
                "exageration": exageration}
    if cle == "tableau":
        if not isinstance(valeur, dict):
            raise ValueError("tableau : dictionnaire attendu")
        evolution, comparaison = valeur.get("evolution"), valeur.get("comparaison")
        if (valeur.get("metrique") not in ("activites", "distance", "duree", "denivele")
                or not isinstance(evolution, dict) or not isinstance(comparaison, dict)):
            raise ValueError("tableau : métrique, évolution et comparaison attendues")
        fin = evolution.get("fin")
        if fin is not None:
            fin = _date(fin, "dernier jour de l'évolution")
        masquees = comparaison.get("masquees")
        if not isinstance(masquees, list) or not all(isinstance(a, int) and not isinstance(a, bool) for a in masquees):
            raise ValueError("tableau : années masquées attendues")
        vue = comparaison.get("vue", REGLAGES_DEFAUT["tableau"]["comparaison"]["vue"])
        if not isinstance(vue, dict):
            raise ValueError("tableau : vue de la comparaison attendue (début et jours)")
        jours_vue = _nombre(vue.get("jours"), *COMPARAISON_JOURS, "jours de la comparaison")
        debut_vue = min(_nombre(vue.get("debut"), 0, COMPARAISON_JOURS[1], "début de la comparaison"), COMPARAISON_JOURS[1] - jours_vue)
        replies = valeur.get("replies", [])
        if not isinstance(replies, list) or not all(isinstance(c, str) and c in CARTES_TABLEAU for c in replies):
            raise ValueError("tableau : cartes repliées parmi « evolution » et « comparaison »")
        return {"metrique": valeur["metrique"],
                "familles_masquees": _verifier_reglage("familles_masquees", valeur.get("familles_masquees", [])),
                "types_masques": _verifier_reglage("types_masques", valeur.get("types_masques", [])),
                "evolution": {"jours": round(_nombre(evolution.get("jours"), *EVOLUTION_JOURS, "jours de l'évolution")), "fin": fin},
                "comparaison": {"masquees": sorted(set(masquees)), "vue": {"debut": round(debut_vue, 1), "jours": round(jours_vue, 1)}},
                "replies": [c for c in CARTES_TABLEAU if c in replies]}
    if cle == "application":
        if not isinstance(valeur, dict) or set(valeur) != set(REGLAGES_DEFAUT["application"]):
            raise ValueError("application : import_initial et fuseau attendus")
        nombre = _nombre(valeur["import_initial"], *IMPORT_INITIAL, "import_initial")
        if not nombre.is_integer():
            raise ValueError("import_initial : nombre entier attendu")
        if not isinstance(valeur["fuseau"], str) or valeur["fuseau"] not in available_timezones():
            raise ValueError("fuseau : nom de fuseau horaire attendu, par exemple Europe/Paris")
        return {"import_initial": int(nombre), "fuseau": valeur["fuseau"]}
    if cle == "carnet":
        if not isinstance(valeur, dict):
            raise ValueError("carnet : dictionnaire attendu")
        listes = [valeur.get(cle_, []) for cle_ in ("groupes", "composants", "replies")]
        if not all(isinstance(liste, list) and len(liste) <= 1000
                   and all(isinstance(i, int) and not isinstance(i, bool) for i in liste) for liste in listes):
            raise ValueError("carnet : listes d'identifiants (groupes, composants, groupes repliés) attendues")
        return dict(zip(("groupes", "composants", "replies"), listes))
    if cle == "heatmap":
        if not isinstance(valeur, dict):
            raise ValueError("heatmap : dictionnaire attendu")
        epaisseur = _nombre(valeur.get("epaisseur"), *EPAISSEUR[:2], "epaisseur")
        if (epaisseur / EPAISSEUR[2]) % 1:
            raise ValueError(f"heatmap : épaisseur au pas de {EPAISSEUR[2]} attendue")
        course = valeur.get("course", REGLAGES_DEFAUT["heatmap"]["course"])
        if not isinstance(course, dict) or course.get("vitesse") not in VITESSES_COURSE or isinstance(course.get("vitesse"), bool) \
                or not isinstance(course.get("pauses"), bool):
            raise ValueError(f"heatmap : course {{vitesse parmi {VITESSES_COURSE}, pauses vrai ou faux}} attendue")
        # rayon absent : page ouverte avant la V3.9
        rayon = _nombre(course.get("rayon", REGLAGES_DEFAUT["heatmap"]["course"]["rayon"]), *RAYON_COURSE[:2], "rayon")
        if rayon % RAYON_COURSE[2]:
            raise ValueError(f"heatmap : rayon de la course au pas de {RAYON_COURSE[2]} m attendu")
        return {"epaisseur": epaisseur, "course": {"vitesse": course["vitesse"], "pauses": course["pauses"], "rayon": int(rayon)}}
    if cle == "table":
        if not isinstance(valeur, dict) or not isinstance(valeur.get("repliee"), bool):
            raise ValueError("table : hauteur et repliee attendus")
        return {"hauteur": round(_nombre(valeur.get("hauteur"), 0.1, 0.9, "hauteur"), 3), "repliee": valeur["repliee"]}
    if cle == "cadrage":
        if valeur is None:
            return None
        if not isinstance(valeur, list) or len(valeur) != 4:
            raise ValueError("cadrage : emprise [ouest, sud, est, nord] attendue")
        ouest, sud, est, nord = (round(_nombre(v, -180, 180, "cadrage"), 6) for v in valeur)
        if not (ouest < est and -90 <= sud < nord <= 90):
            raise ValueError("cadrage : emprise incohérente")
        return [ouest, sud, est, nord]
    raise ValueError(f"Réglage inconnu : {cle}")


def modifier_reglages(connexion, utilisateur: int, modifications: dict) -> dict:
    """Lecture et écriture dans une même transaction : deux appareils qui modifient des réglages différents au
    même moment ne s'écrasent pas."""
    with connexion:
        connexion.execute("BEGIN IMMEDIATE")
        nouveaux = lire_reglages(connexion, utilisateur)
        for cle, valeur in modifications.items():
            nouveaux[cle] = _verifier_reglage(cle, valeur)
        connexion.execute("UPDATE reglages SET valeurs = ? WHERE utilisateur = ?", (json.dumps(nouveaux), utilisateur))
    return nouveaux


# --- Zones de fréquence cardiaque (seuils par défaut des paliers) -----------------------------------

def zones_fc(connexion) -> list[int] | None:
    ligne = connexion.execute("SELECT valeur FROM meta WHERE cle = 'zones_fc'").fetchone()
    return json.loads(ligne[0]) if ligne else None


def enregistrer_zones_fc(connexion, seuils: list[int]) -> None:
    with connexion:
        connexion.execute("INSERT OR REPLACE INTO meta VALUES ('zones_fc', ?)", (json.dumps(seuils),))

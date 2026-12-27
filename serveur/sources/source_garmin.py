"""Source Garmin : API personnelle officielle de Garmin Connect.

Seul module qui s'adresse à Garmin (contrat dans `source.py`). La clé API personnelle, créée par
l'utilisateur sur Garmin Connect et saisie dans Gestion des données, s'échange contre un jeton d'accès valable
24 heures, redemandé à chaque import (pas de jeton de renouvellement). Garmin ne publie aucun quota :
les requêtes sont espacées, et une réponse 429 met l'import en pause, puis l'arrête.
"""

import json
import struct
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from collections.abc import Callable, Iterator
from datetime import datetime, timezone

from sources import lecture_fit
from sources.source import ErreurSource, Introuvable, QuotaAtteint

URL_API = "https://personal.connectapi.garmin.com"
CHEMIN_JETON = "/personalapitoken-service/personal-api/personal-api-key/token"
CHEMIN_LISTE = "/activitylist-service/activities/search/activities"
CHEMIN_FICHIER = "/download-service/files/activity/{}"
CHEMIN_ZONES = "/biometric-service/heartRateZones/v2"
PAGE_CLE = "https://connect.garmin.com/app/settings/personalApiToken"
PAR_PAGE = 100
ECART_S = 0.5                 # entre deux requêtes
PAUSES_429_S = (60, 300, 900)  # attentes successives après un refus 429, puis abandon
DELAI_RESEAU_S = 60
MESURES = (("fc_moyenne", "averageHR"), ("fc_max", "maxHR"), ("puissance_moyenne", "avgPower"),
           ("cadence_moyenne", "averageBikingCadenceInRevPerMinute"),
           ("cadence_moyenne", "averageRunningCadenceInStepsPerMinute"), ("calories", "calories"))


def _http(methode: str, chemin: str, entetes: dict, parametres: dict | None = None):
    """Requête → (code, en-têtes, corps en octets). Erreur réseau → ErreurSource."""
    url = URL_API + chemin + ("?" + urllib.parse.urlencode(parametres) if parametres else "")
    requete = urllib.request.Request(url, method=methode, headers=entetes)
    try:
        with urllib.request.urlopen(requete, timeout=DELAI_RESEAU_S) as reponse:
            return reponse.status, reponse.headers, reponse.read()
    except urllib.error.HTTPError as erreur:
        return erreur.code, erreur.headers, erreur.read()[:300]
    except (urllib.error.URLError, TimeoutError, OSError) as erreur:
        raise ErreurSource(f"Garmin injoignable ({type(erreur).__name__} : {erreur})") from erreur


def obtenir_jeton(cle: str) -> str:
    """Clé API personnelle → jeton d'accès (24 h)."""
    statut, _, corps = _http("POST", CHEMIN_JETON, {"Authorization": f"ApiKey {cle}"})
    if statut == 200 and corps.strip():
        return corps.decode().strip()
    if statut in (400, 401, 403):
        raise ErreurSource("Garmin refuse la clé API (expirée, supprimée ou mal copiée) : "
                           "en créer une nouvelle sur Garmin Connect et l'enregistrer dans Gestion des données")
    raise ErreurSource(f"Garmin : HTTP {statut} à l'obtention du jeton")


def lien(id_source: str) -> str:
    return f"https://connect.garmin.com/modern/activity/{id_source}"


def normaliser(a: dict) -> dict:
    debut = datetime.strptime(a["startTimeGMT"], "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)
    mesures = {}
    for cle, champ in MESURES:
        if a.get(champ) is not None and cle not in mesures:
            mesures[cle] = round(float(a[champ]))
    return {
        "id_source": str(a["activityId"]),
        "nom": a.get("activityName") or "",
        "type": (a.get("activityType") or {}).get("typeKey") or "uncategorized",
        "debut_utc": int(debut.timestamp()),
        "debut_local": a["startTimeLocal"].replace(" ", "T")[:19],
        "distance": float(a.get("distance") or 0),
        "duree": int(a.get("movingDuration") or a.get("duration") or 0),
        "duree_totale": int(a.get("elapsedDuration") or a.get("duration") or 0),
        "denivele": float(a.get("elevationGain") or 0),
        "series_possibles": not a.get("manualActivity", False),
        "mesures": mesures,
        "brut": a,
    }


class SourceGarmin:
    nom = "garmin"

    def __init__(self, cle: str, en_pause: Callable[[int | None], None]):
        self._cle = cle
        self._en_pause = en_pause
        self._jeton: str | None = None
        self._derniere = 0.0

    def _lire(self, chemin: str, parametres: dict | None = None, accepte: str = "application/json") -> bytes:
        jeton_renouvele = False
        pauses = iter(PAUSES_429_S)
        while True:
            time.sleep(max(0.0, self._derniere + ECART_S - time.monotonic()))
            if self._jeton is None:
                self._jeton = obtenir_jeton(self._cle)
            statut, entetes, corps = _http("GET", chemin, {"Authorization": f"Bearer {self._jeton}", "Accept": accepte},
                                           parametres)
            self._derniere = time.monotonic()
            if statut == 200:
                return corps
            if statut == 401 and not jeton_renouvele:
                self._jeton, jeton_renouvele = None, True
            elif statut == 404:
                raise Introuvable(chemin)
            elif statut == 429:
                attente = next(pauses, None)
                if attente is None:
                    raise QuotaAtteint("Garmin limite le nombre de requêtes : relancer l’import plus tard")
                annonce = entetes.get("Retry-After", "")
                attente = max(attente, int(annonce)) if annonce.isdigit() else attente
                self._en_pause(int(time.time()) + attente)
                time.sleep(attente)
                self._en_pause(None)
            else:
                raise ErreurSource(f"Garmin : HTTP {statut} sur {chemin} ({corps.decode('utf-8', 'replace')[:200]})")

    def activites(self, apres: int | None, limite: int | None) -> Iterator[dict]:
        """Liste de la plus récente à la plus ancienne : arrêt à la première activité déjà couverte."""
        debut = rendues = 0
        while True:
            lot = json.loads(self._lire(CHEMIN_LISTE, {"start": debut, "limit": PAR_PAGE}) or b"[]")
            for brute in lot:
                activite = normaliser(brute)
                if apres is not None and activite["debut_utc"] <= apres:
                    return
                yield activite
                rendues += 1
                if limite is not None and rendues >= limite:
                    return
            if len(lot) < PAR_PAGE:
                return
            debut += PAR_PAGE

    def zones_fc(self) -> list[int] | None:
        """Planchers des zones 1 à 5 de fréquence cardiaque (profil par défaut), None si illisibles."""
        profils = json.loads(self._lire(CHEMIN_ZONES) or b"null")
        if isinstance(profils, dict):
            profils = [profils]
        if not isinstance(profils, list):
            return None
        profil = next((p for p in profils if isinstance(p, dict) and p.get("sport") == "DEFAULT"), None) \
            or next((p for p in profils if isinstance(p, dict)), None)
        planchers = [profil.get(f"zone{n}Floor") for n in range(1, 6)] if profil else []
        if all(isinstance(v, (int, float)) for v in planchers) and planchers == sorted(planchers) and planchers:
            return [round(v) for v in planchers]
        return None

    def series(self, id_source: str) -> dict:
        archive = self._lire(CHEMIN_FICHIER.format(id_source),
                             accepte="application/zip, application/x-zip-compressed, application/octet-stream")
        try:
            resultat = lecture_fit.depuis_archive(archive)
        # fichier illisible : l'activité est gardée, sans séries
        except (ValueError, KeyError, IndexError, OSError, struct.error, zipfile.BadZipFile) as erreur:
            raise Introuvable(f"fichier de l'activité {id_source} illisible : {erreur}") from erreur
        if resultat is None:
            raise Introuvable(f"pas de fichier FIT pour l'activité {id_source}")
        return resultat

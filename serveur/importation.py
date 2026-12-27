"""Import incrémentiel, lancé depuis Traces ou Paramètres (module Garmin) ; un seul à la fois, dans un fil du serveur.

1. Liste : les activités nouvelles (au premier import, les plus récentes : nombre réglé dans Paramètres), avec leur
   résumé ; une requête par page de la source.
2. Détail : les séries de mesures de chaque activité en attente (une requête chacune), dont est tirée
   la trace ; l'activité apparaît alors sur la carte.

Chaque activité est enregistrée dès qu'elle est lue : un import interrompu (quota, réseau, arrêt du
service) reprend où il en était au clic suivant.
"""

import threading
import traceback
from collections.abc import Callable
from pathlib import Path

import stockage
from sources.source import ErreurSource, Introuvable, QuotaAtteint

RECOUVREMENT_S = 7 * 86400  # la liste repart une semaine avant la dernière activité connue (envois tardifs)


def _journal(message: str) -> None:
    print(f"import : {message}", flush=True)


class Importateur:
    def __init__(self, base: Path, utilisateur: int, fabrique_source: Callable):
        self._base = base
        self._utilisateur = utilisateur
        self._fabrique_source = fabrique_source  # fabrique_source(en_pause) → source
        self._verrou = threading.Lock()
        self._fil: threading.Thread | None = None
        self._etat = {"en_cours": False}

    def etat(self) -> dict:
        with self._verrou:
            return dict(self._etat)

    def _maj(self, **valeurs) -> None:
        with self._verrou:
            self._etat.update(valeurs)

    def lancer(self) -> bool:
        with self._verrou:
            if self._etat["en_cours"]:
                return False
            self._etat = {"en_cours": True, "etape": "liste", "faites": 0, "total": 0, "pause_jusqu_a": None}
            self._fil = threading.Thread(target=self._executer, name="import", daemon=True)
            self._fil.start()
            return True

    def _executer(self) -> None:
        connexion = stockage.ouvrir(self._base)
        numero = stockage.debuter_import(connexion, self._utilisateur)
        statut, message, nouvelles, detaillees = "ok", "", 0, 0
        try:
            source = self._fabrique_source(lambda reprise: self._maj(pause_jusqu_a=reprise))
            dernier = stockage.dernier_debut(connexion, self._utilisateur)
            if dernier is None:
                lot = list(source.activites(None, stockage.lire_reglages(connexion, self._utilisateur)["application"]["import_initial"]))
            else:
                lot = list(source.activites(dernier - RECOUVREMENT_S, None))
            nouvelles = stockage.ajouter_activites(connexion, self._utilisateur, source.nom, lot)
            try:  # seuils par défaut des paliers de fréquence cardiaque ; sans eux, des paliers réguliers
                zones = source.zones_fc()
                if zones:
                    stockage.enregistrer_zones_fc(connexion, zones)
            except ErreurSource as erreur:
                _journal(f"zones de fréquence cardiaque non lues ({erreur})")
            attente = stockage.series_en_attente(connexion, self._utilisateur, source.nom)
            self._maj(etape="detail", total=len(attente))
            for identifiant, id_source in attente:
                try:
                    series = source.series(id_source)
                except Introuvable:
                    series = None
                stockage.enregistrer_series(connexion, identifiant, series)
                detaillees += 1
                self._maj(faites=detaillees)
        except QuotaAtteint as erreur:
            statut, message = "quota", str(erreur)
        except ErreurSource as erreur:
            statut, message = "erreur", str(erreur)
        except Exception as erreur:  # noqa: BLE001 — affichée dans la page et détaillée au journal
            statut, message = "erreur", f"{type(erreur).__name__} : {erreur}"
            traceback.print_exc()
        finally:
            stockage.terminer_import(connexion, numero, statut, nouvelles, detaillees, message)
            connexion.close()
            _journal(f"{statut}, {nouvelles} nouvelles, {detaillees} détaillées" + (f" — {message}" if message else ""))
            self._maj(en_cours=False, etape=None, pause_jusqu_a=None)

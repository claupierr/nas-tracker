"""Carnet d'entretien : composants et groupes (type, nom, zones géographiques)."""

import json

from .commun import _date, _nombre
from .familles import _types_connus


# --- Carnet d'entretien ---------------------------------------------------------------------------

INDICATEURS = ("km", "heures_mouvement", "heures_totales", "echeance")


def _composant(connexion, utilisateur: int, c: dict) -> tuple:
    nom = (c.get("nom") or "").strip()
    if not 1 <= len(nom) <= 60:
        raise ValueError("Le nom d'un composant compte de 1 à 60 caractères")
    groupe = c.get("groupe")
    if isinstance(groupe, bool) or not isinstance(groupe, int) or connexion.execute(
            "SELECT 1 FROM groupes WHERE id = ? AND utilisateur = ?", (groupe, utilisateur)).fetchone() is None:
        raise ValueError("Groupe inconnu")
    pose = _date(c.get("pose"), "date de mise en place")
    retrait = _date(c["retrait"], "date de retrait") if c.get("retrait") else None
    if retrait and retrait < pose:
        raise ValueError("La date de retrait précède la mise en place")
    indicateur = c.get("indicateur") or None
    if indicateur not in (None, *INDICATEURS):
        raise ValueError("Indicateur inconnu")
    seuil = echeance = None
    if indicateur == "echeance":
        echeance = _date(c.get("echeance"), "échéance")
    elif indicateur:
        seuil = _nombre(c.get("seuil"), 0.1, 1e6, "seuil")
    return groupe, nom, pose, retrait, indicateur, seuil, echeance


def composants(connexion, utilisateur: int) -> list[dict]:
    return [dict(r) for r in connexion.execute(
        "SELECT id, groupe, nom, pose, retrait, indicateur, seuil, echeance FROM composants WHERE utilisateur = ? "
        "ORDER BY retrait IS NOT NULL, pose DESC", (utilisateur,))]


def enregistrer_composant(connexion, utilisateur: int, donnees: dict, identifiant: int | None = None) -> None:
    valeurs = _composant(connexion, utilisateur, donnees)
    with connexion:
        if identifiant is None:
            connexion.execute("INSERT INTO composants (utilisateur, groupe, nom, pose, retrait, indicateur, seuil, echeance) "
                              "VALUES (?, ?, ?, ?, ?, ?, ?, ?)", (utilisateur, *valeurs))
        elif connexion.execute("UPDATE composants SET groupe = ?, nom = ?, pose = ?, retrait = ?, indicateur = ?, seuil = ?, "
                               "echeance = ? WHERE id = ? AND utilisateur = ?", (*valeurs, identifiant, utilisateur)).rowcount == 0:
            raise LookupError("Composant introuvable")


def supprimer_composant(connexion, utilisateur: int, identifiant: int) -> None:
    with connexion:
        if connexion.execute("DELETE FROM composants WHERE id = ? AND utilisateur = ?", (identifiant, utilisateur)).rowcount == 0:
            raise LookupError("Composant introuvable")


# Groupes du carnet : un type d'activité, un nom facultatif, des zones d'inclusion et d'exclusion
# (polygones [[longitude, latitude], …]). Le partage des activités entre groupes se fait dans le navigateur.
ZONES_MAX, SOMMETS_MAX = 50, 500


def _zones(zones) -> list[dict]:
    if not isinstance(zones, list) or len(zones) > ZONES_MAX:
        raise ValueError(f"zones : liste de {ZONES_MAX} polygones au plus attendue")
    propres = []
    for zone in zones:
        anneau = zone.get("anneau") if isinstance(zone, dict) else None
        if anneau is None or zone.get("sens") not in ("inclusion", "exclusion") or not isinstance(anneau, list) \
                or not 3 <= len(anneau) <= SOMMETS_MAX or not all(isinstance(p, list) and len(p) == 2 for p in anneau):
            raise ValueError(f"zone : sens (inclusion ou exclusion) et polygone de 3 à {SOMMETS_MAX} sommets attendus")
        propres.append({"sens": zone["sens"], "anneau": [[round(_nombre(lng, -180, 180, "longitude"), 6),
                                                           round(_nombre(lat, -90, 90, "latitude"), 6)] for lng, lat in anneau]})
    return propres


def groupes(connexion, utilisateur: int) -> list[dict]:
    return [{**dict(r), "zones": json.loads(r["zones"])} for r in connexion.execute(
        "SELECT id, type, nom, zones FROM groupes WHERE utilisateur = ? ORDER BY id", (utilisateur,))]


def creer_groupe(connexion, utilisateur: int, donnees: dict) -> int:
    if donnees.get("type") not in _types_connus(connexion, utilisateur):
        raise ValueError("Type inconnu")
    with connexion:
        return connexion.execute("INSERT INTO groupes (utilisateur, type, nom, zones) VALUES (?, ?, ?, ?)",
                                 (utilisateur, donnees["type"], _nom_groupe(donnees.get("nom")),
                                  json.dumps(_zones(donnees.get("zones", []))))).lastrowid


def _nom_groupe(nom) -> str | None:
    if nom is None or (isinstance(nom, str) and not nom.strip()):
        return None  # nom par défaut : celui du type, numéroté s'il y a plusieurs groupes
    if not isinstance(nom, str) or len(nom.strip()) > 60:
        raise ValueError("Le nom d'un groupe compte au plus 60 caractères")
    return nom.strip()


def modifier_groupe(connexion, utilisateur: int, identifiant: int, donnees: dict) -> None:
    valeurs = (_nom_groupe(donnees.get("nom")), json.dumps(_zones(donnees.get("zones", []))))
    with connexion:
        if connexion.execute("UPDATE groupes SET nom = ?, zones = ? WHERE id = ? AND utilisateur = ?",
                             (*valeurs, identifiant, utilisateur)).rowcount == 0:
            raise LookupError("Groupe introuvable")


def supprimer_groupe(connexion, utilisateur: int, identifiant: int) -> None:
    if connexion.execute("SELECT 1 FROM composants WHERE groupe = ? AND utilisateur = ?", (identifiant, utilisateur)).fetchone():
        raise ValueError("Ce groupe a des composants (en service ou retirés) : les supprimer ou les déplacer d'abord")
    with connexion:
        if connexion.execute("DELETE FROM groupes WHERE id = ? AND utilisateur = ?", (identifiant, utilisateur)).rowcount == 0:
            raise LookupError("Groupe introuvable")

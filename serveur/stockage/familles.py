"""Familles et types : rangement, reclassement d'une activité, types personnalisés."""

import json
import sqlite3
import unicodedata

from .commun import TYPE, _nombre, _nouvelle_version
from .reglages import lire_reglages


# types Garmin Connect (activityType.typeKey)
FAMILLES_DEFAUT = [
    ("Vélo", "#e8590c", ["cycling", "road_biking", "mountain_biking", "gravel_cycling", "indoor_cycling",
                         "virtual_ride", "e_bike_fitness", "e_bike_mountain"]),
    ("Natation", "#1c7ed6", ["lap_swimming", "open_water_swimming"]),
    ("Ski", "#7048e8", ["resort_skiing", "resort_skiing_snowboarding", "backcountry_skiing",
                        "cross_country_skiing_ws", "skate_skiing_ws"]),
    ("Marche", "#2b8a3e", ["walking", "hiking", "snow_shoe_ws"]),
    ("Course", "#e64980", ["running", "trail_running", "track_running", "treadmill_running", "indoor_running"]),
]
FAMILLE_AUTRES = ("Autres", "#868e96")  # reçoit tout type non classé ; ne peut pas être supprimée


# --- Familles et types ----------------------------------------------------------------------------

def familles(connexion, utilisateur: int) -> dict:
    """Familles, et chaque type connu (classé ou rencontré) avec sa famille et son nombre d'activités."""
    liste = [dict(r) for r in connexion.execute(
        "SELECT id, nom, couleur, epaisseur, autres FROM familles WHERE utilisateur = ? ORDER BY autres, id",
        (utilisateur,))]
    autres = next(f["id"] for f in liste if f["autres"])
    types = connexion.execute(
        "SELECT t.type, COALESCE(c.famille, :autres) AS famille, COALESCE(a.nombre, 0) AS nombre, p.libelle "
        "FROM (SELECT type FROM types WHERE utilisateur = :u UNION SELECT type FROM types_perso WHERE utilisateur = :u "
        f"      UNION SELECT {TYPE} FROM activites WHERE utilisateur = :u) t "
        "LEFT JOIN types c ON c.utilisateur = :u AND c.type = t.type "
        "LEFT JOIN types_perso p ON p.utilisateur = :u AND p.type = t.type "
        f"LEFT JOIN (SELECT {TYPE} AS type, COUNT(*) AS nombre FROM activites WHERE utilisateur = :u GROUP BY 1) a "
        "ON a.type = t.type ORDER BY t.type", {"autres": autres, "u": utilisateur}).fetchall()
    for famille in liste:
        famille["autres"] = bool(famille["autres"])
    return {"familles": liste, "types": [dict(r) for r in types]}


def _verifier_famille(nom: str, couleur: str) -> tuple[str, str]:
    nom = (nom or "").strip()
    if not 1 <= len(nom) <= 40:
        raise ValueError("Le nom d'une famille compte de 1 à 40 caractères")
    couleur = (couleur or "").lower()
    if len(couleur) != 7 or couleur[0] != "#" or any(c not in "0123456789abcdef" for c in couleur[1:]):
        raise ValueError("Couleur attendue au format #rrggbb")
    return nom, couleur


def creer_famille(connexion, utilisateur: int, nom: str, couleur: str) -> int:
    nom, couleur = _verifier_famille(nom, couleur)
    try:
        with connexion:
            return connexion.execute("INSERT INTO familles (utilisateur, nom, couleur) VALUES (?, ?, ?)",
                                     (utilisateur, nom, couleur)).lastrowid
    except sqlite3.IntegrityError:
        raise ValueError(f"La famille « {nom} » existe déjà") from None


def modifier_famille(connexion, utilisateur: int, identifiant: int, nom: str, couleur: str, epaisseur) -> None:
    nom, couleur = _verifier_famille(nom, couleur)
    epaisseur = round(_nombre(epaisseur, 0.5, 8, "épaisseur"), 1)
    try:
        with connexion:
            curseur = connexion.execute(
                "UPDATE familles SET nom = ?, couleur = ?, epaisseur = ? WHERE id = ? AND utilisateur = ?",
                (nom, couleur, epaisseur, identifiant, utilisateur))
    except sqlite3.IntegrityError:
        raise ValueError(f"La famille « {nom} » existe déjà") from None
    if curseur.rowcount == 0:
        raise LookupError("Famille introuvable")


def supprimer_famille(connexion, utilisateur: int, identifiant: int) -> None:
    """Ses types rejoignent la famille « Autres »."""
    ligne = connexion.execute("SELECT autres FROM familles WHERE id = ? AND utilisateur = ?",
                              (identifiant, utilisateur)).fetchone()
    if ligne is None:
        raise LookupError("Famille introuvable")
    if ligne[0]:
        raise ValueError("Cette famille reçoit les types non classés : elle ne peut pas être supprimée")
    with connexion:
        connexion.execute("DELETE FROM types WHERE famille = ?", (identifiant,))
        connexion.execute("DELETE FROM familles WHERE id = ?", (identifiant,))
        # réglages : la famille disparue ne doit plus figurer parmi les familles masquées (Traces et heatmap)
        reglages_actuels = lire_reglages(connexion, utilisateur)
        for filtres in (reglages_actuels, reglages_actuels["filtres_heatmap"]):
            filtres["familles_masquees"] = [f for f in filtres["familles_masquees"] if f != identifiant]
        connexion.execute("UPDATE reglages SET valeurs = ? WHERE utilisateur = ?",
                          (json.dumps(reglages_actuels), utilisateur))


def ranger_type(connexion, utilisateur: int, type_: str, famille: int) -> None:
    if connexion.execute("SELECT 1 FROM familles WHERE id = ? AND utilisateur = ?",
                         (famille, utilisateur)).fetchone() is None:
        raise LookupError("Famille introuvable")
    if not 1 <= len(type_) <= 60:
        raise ValueError("Type invalide")
    with connexion:
        connexion.execute("INSERT OR REPLACE INTO types VALUES (?, ?, ?)", (utilisateur, type_, famille))


# --- Reclassement et types personnalisés ---------------------------------------------------------

def _types_connus(connexion, utilisateur: int) -> set[str]:
    return {t["type"] for t in familles(connexion, utilisateur)["types"]}


def reclasser(connexion, utilisateur: int, identifiant: int, type_: str | None) -> None:
    """Type choisi par l'utilisateur (None : retour au type de la source)."""
    if type_ is not None and type_ not in _types_connus(connexion, utilisateur):
        raise ValueError("Type inconnu")
    with connexion:
        curseur = connexion.execute("UPDATE activites SET type_force = ? WHERE id = ? AND utilisateur = ?",
                                    (type_, identifiant, utilisateur))
        if curseur.rowcount == 0:
            raise LookupError("Activité introuvable")
        _nouvelle_version(connexion)


def creer_type_perso(connexion, utilisateur: int, libelle: str, famille: int) -> str:
    libelle = (libelle or "").strip()
    if not 1 <= len(libelle) <= 40:
        raise ValueError("Le nom d'un type compte de 1 à 40 caractères")
    if connexion.execute("SELECT 1 FROM types_perso WHERE utilisateur = ? AND lower(libelle) = lower(?)",
                         (utilisateur, libelle)).fetchone():
        raise ValueError(f"Le type « {libelle} » existe déjà")
    ascii_ = unicodedata.normalize("NFKD", libelle.lower()).encode("ascii", "ignore").decode()
    base = "perso_" + "".join(c if c.isalnum() else "_" for c in ascii_).strip("_")[:30]
    cle, n = base, 2
    while cle in _types_connus(connexion, utilisateur):
        cle, n = f"{base}_{n}", n + 1
    ranger_type(connexion, utilisateur, cle, famille)
    with connexion:
        connexion.execute("INSERT INTO types_perso VALUES (?, ?, ?)", (utilisateur, cle, libelle))
    return cle


def supprimer_type_perso(connexion, utilisateur: int, type_: str) -> None:
    if connexion.execute("SELECT 1 FROM types_perso WHERE utilisateur = ? AND type = ?", (utilisateur, type_)).fetchone() is None:
        raise LookupError("Type personnalisé introuvable")
    utilise = connexion.execute(
        "SELECT (SELECT COUNT(*) FROM activites WHERE utilisateur = ?1 AND (type_force = ?2 OR type = ?2))"
        " + (SELECT COUNT(*) FROM groupes WHERE utilisateur = ?1 AND type = ?2)", (utilisateur, type_)).fetchone()[0]
    if utilise:
        raise ValueError("Ce type est utilisé (activités ou carnet d'entretien) : le libérer d'abord")
    with connexion:
        connexion.execute("DELETE FROM types_perso WHERE utilisateur = ? AND type = ?", (utilisateur, type_))
        connexion.execute("DELETE FROM types WHERE utilisateur = ? AND type = ?", (utilisateur, type_))

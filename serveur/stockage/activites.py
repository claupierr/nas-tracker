"""Activités : lecture pour l'affichage, rognage, écriture des séries et des traces, import de fichiers, synchronisation."""

import json
import zlib

from analyse import geometrie
from analyse import rognage

from .commun import TYPE, _nouvelle_version


# --- Lecture pour l'affichage ---------------------------------------------------------------------

def activites(connexion, utilisateur: int) -> list[list]:
    """Une ligne compacte par activité : id, nom, type, début local, distance, durée, dénivelé, emprise, durée totale."""
    lignes = connexion.execute(
        f"SELECT id, nom, {TYPE}, debut_local, distance, duree, denivele, ouest, sud, est, nord, duree_totale "
        "FROM activites WHERE utilisateur = ? ORDER BY debut_utc DESC", (utilisateur,))
    return [[r[0], r[1], r[2], r[3], round(r[4]), r[5], round(r[6]),
             None if r[7] is None else [r[7], r[8], r[9], r[10]], r[11]] for r in lignes]


def traces(connexion, utilisateur: int, niveau: int, ids: list[int] | None = None) -> dict[int, str]:
    requete = ("SELECT g.activite, g.polyligne FROM geometries g JOIN activites a ON a.id = g.activite "
               "WHERE a.utilisateur = ? AND g.niveau = ?")
    if ids is None:
        return dict(connexion.execute(requete, (utilisateur, niveau)).fetchall())
    if not ids:
        return {}
    return dict(connexion.execute(requete + f" AND g.activite IN ({','.join('?' * len(ids))})",
                                  (utilisateur, niveau, *ids)).fetchall())


# Course de la heatmap : activités dont l'emprise, élargie des marges (degrés), contient le point
_AUTOUR = "a.utilisateur = ? AND a.ouest <= ? AND a.est >= ? AND a.sud <= ? AND a.nord >= ?"


def _autour(utilisateur: int, lat: float, lng: float, marge_lat: float, marge_lng: float) -> tuple:
    return utilisateur, lng + marge_lng, lng - marge_lng, lat + marge_lat, lat - marge_lat


def traces_autour(connexion, utilisateur: int, niveau: int, lat: float, lng: float, marge_lat: float, marge_lng: float) -> list[str]:
    """Polylignes du niveau de détail des activités autour du point (calage du point de départ)."""
    return [p for (p,) in connexion.execute(
        f"SELECT g.polyligne FROM activites a JOIN geometries g ON g.activite = a.id WHERE g.niveau = ? AND {_AUTOUR}",
        (niveau, *_autour(utilisateur, lat, lng, marge_lat, marge_lng)))]


def candidats_course(connexion, utilisateur: int, lat: float, lng: float, marge_lat: float, marge_lng: float):
    """(id, séries décodées) des activités autour du point : la course n'ouvre que leurs séries."""
    lignes = connexion.execute(f"SELECT a.id, s.donnees FROM activites a JOIN series s ON s.activite = a.id WHERE {_AUTOUR}",
                               _autour(utilisateur, lat, lng, marge_lat, marge_lng))
    for identifiant, donnees in lignes:
        yield identifiant, json.loads(zlib.decompress(donnees))


def activite(connexion, utilisateur: int, identifiant: int) -> dict | None:
    ligne = connexion.execute("SELECT * FROM activites WHERE id = ? AND utilisateur = ?",
                              (identifiant, utilisateur)).fetchone()
    if ligne is None:
        return None
    trace = connexion.execute("SELECT polyligne FROM geometries WHERE activite = ? AND niveau = ?",
                              (identifiant, geometrie.NIVEAUX - 1)).fetchone()
    series = connexion.execute("SELECT donnees FROM series WHERE activite = ?", (identifiant,)).fetchone()
    return {
        "id": ligne["id"], "source": ligne["source"], "id_source": ligne["id_source"],
        "nom": ligne["nom"], "type": ligne["type_force"] or ligne["type"], "type_origine": ligne["type"],
        "debut": ligne["debut_local"], "debut_utc": ligne["debut_utc"],
        "distance": ligne["distance"], "duree": ligne["duree"], "duree_totale": ligne["duree_totale"],
        "denivele": ligne["denivele"], "mesures": json.loads(ligne["mesures"]),
        "emprise": None if ligne["ouest"] is None else [ligne["ouest"], ligne["sud"], ligne["est"], ligne["nord"]],
        "polyligne": trace[0] if trace else None,
        "series": json.loads(zlib.decompress(series[0])) if series else {},
    }


def rogner(connexion, utilisateur: int, identifiant: int, debut_s: float, fin_s: float) -> dict:
    """Ne garde que la portion [debut_s, fin_s] (secondes depuis le départ) : séries, trace, emprise, date de début,
    distance, durées et dénivelé sont recalculés ; les moyennes de la source (`mesures`) ne valent plus et sont vidées.
    Irréversible (le fichier d'origine n'est pas conservé) ; l'id et la source restent, les imports n'y touchent plus."""
    ligne = connexion.execute("SELECT debut_utc, debut_local FROM activites WHERE id = ? AND utilisateur = ?",
                              (identifiant, utilisateur)).fetchone()
    if ligne is None:
        raise LookupError("Activité introuvable")
    brutes = connexion.execute("SELECT donnees FROM series WHERE activite = ?", (identifiant,)).fetchone()
    if brutes is None:
        raise ValueError("Cette activité n'a pas de séries : rien à rogner")
    series, champs = rognage.rogner(json.loads(zlib.decompress(brutes[0])), debut_s, fin_s,
                                    ligne["debut_utc"], ligne["debut_local"])
    with connexion:
        _ecrire_series(connexion, identifiant, series)
        connexion.execute(
            "UPDATE activites SET debut_utc = :debut_utc, debut_local = :debut_local, distance = :distance, "
            "duree = :duree, duree_totale = :duree_totale, denivele = :denivele, mesures = '{}' "
            "WHERE id = :id AND utilisateur = :u", {**champs, "id": identifiant, "u": utilisateur})
        _nouvelle_version(connexion)
    return champs


# --- Import ---------------------------------------------------------------------------------------

def dernier_debut(connexion, utilisateur: int) -> int | None:
    return connexion.execute("SELECT MAX(debut_utc) FROM activites WHERE utilisateur = ?", (utilisateur,)).fetchone()[0]


def _ecrire_geometrie(connexion, identifiant: int, construite) -> None:
    emprise, polylignes = construite
    connexion.execute("UPDATE activites SET ouest = ?, sud = ?, est = ?, nord = ? WHERE id = ?", (*emprise, identifiant))
    connexion.executemany("INSERT OR REPLACE INTO geometries VALUES (?, ?, ?)",
                          [(identifiant, niveau, p) for niveau, p in enumerate(polylignes)])


def ajouter_activites(connexion, utilisateur: int, source: str, lot: list[dict]) -> int:
    """Ajoute les activités absentes (sans trace jusqu'à la lecture de leurs séries) ; retourne leur nombre."""
    nouvelles = 0
    with connexion:
        for a in lot:
            curseur = connexion.execute(
                "INSERT OR IGNORE INTO activites (utilisateur, source, id_source, nom, type, debut_utc, debut_local, "
                "distance, duree, duree_totale, denivele, series, mesures, brut) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (utilisateur, source, a["id_source"], a["nom"], a["type"], a["debut_utc"], a["debut_local"],
                 a["distance"], a["duree"], a["duree_totale"], a["denivele"],
                 "attente" if a["series_possibles"] else "aucune", json.dumps(a["mesures"]), json.dumps(a["brut"])))
            nouvelles += curseur.rowcount
        if nouvelles:
            _nouvelle_version(connexion)
    return nouvelles


def series_en_attente(connexion, utilisateur: int, source: str) -> list[tuple[int, str]]:
    return [tuple(r) for r in connexion.execute(
        "SELECT id, id_source FROM activites WHERE utilisateur = ? AND series = 'attente' AND source = ? "
        "ORDER BY debut_utc DESC", (utilisateur, source))]


def _ecrire_series(connexion, identifiant: int, series: dict) -> None:
    connexion.execute("INSERT OR REPLACE INTO series VALUES (?, ?)",
                      (identifiant, zlib.compress(json.dumps(series, separators=(",", ":")).encode(), 6)))
    construite = geometrie.construire(series.get("latlng") or [])
    if construite:
        _ecrire_geometrie(connexion, identifiant, construite)


def enregistrer_series(connexion, identifiant: int, series: dict | None) -> None:
    """Séries reçues (None ou vides : la source n'en a pas) ; la trace en est tirée."""
    with connexion:
        if series:
            _ecrire_series(connexion, identifiant, series)
        connexion.execute("UPDATE activites SET series = ? WHERE id = ?", ("ok" if series else "aucune", identifiant))
        _nouvelle_version(connexion)


# --- Import de fichiers ---------------------------------------------------------------------------

def importer_fichier(connexion, utilisateur: int, activite: dict, series: dict, marge_s: int = 120) -> bool:
    """Activité lue dans un fichier, enregistrée avec ses séries en une seule transaction ; False si doublon
    (même fichier, ou une activité commence à moins de `marge_s` secondes)."""
    with connexion:
        connexion.execute("BEGIN IMMEDIATE")
        if connexion.execute("SELECT 1 FROM activites WHERE utilisateur = ? AND debut_utc BETWEEN ? AND ?",
                             (utilisateur, activite["debut_utc"] - marge_s, activite["debut_utc"] + marge_s)).fetchone():
            return False
        curseur = connexion.execute(
            "INSERT OR IGNORE INTO activites (utilisateur, source, id_source, nom, type, debut_utc, debut_local, "
            "distance, duree, duree_totale, denivele, series, mesures, brut) "
            "VALUES (?, 'gpx', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ok', ?, ?)",
            (utilisateur, activite["id_source"], activite["nom"], activite["type"], activite["debut_utc"],
             activite["debut_local"], activite["distance"], activite["duree"], activite["duree_totale"],
             activite["denivele"], json.dumps(activite["mesures"]), json.dumps(activite["brut"])))
        if not curseur.rowcount:
            return False
        _ecrire_series(connexion, curseur.lastrowid, series)
        _nouvelle_version(connexion)
    return True


# --- Synchronisation complète : activités supprimées chez la source ------------------------------

def activites_de_source(connexion, utilisateur: int, source: str) -> list[dict]:
    return [dict(r) for r in connexion.execute(
        f"SELECT id, id_source, nom, {TYPE} AS type, debut_local AS debut, distance FROM activites "
        "WHERE utilisateur = ? AND source = ? ORDER BY debut_utc DESC", (utilisateur, source))]


def supprimer_activites(connexion, utilisateur: int, source: str, ids: list[int]) -> int:
    """Supprime ces activités de cette source (séries et géométries suivent) ; retourne leur nombre."""
    total = 0
    with connexion:
        for debut in range(0, len(ids), 500):
            lot = ids[debut:debut + 500]
            total += connexion.execute(
                f"DELETE FROM activites WHERE utilisateur = ? AND source = ? AND id IN ({','.join('?' * len(lot))})",
                (utilisateur, source, *lot)).rowcount
        if total:
            _nouvelle_version(connexion)
    return total

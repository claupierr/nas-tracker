"""Schéma de la base, ouverture, création et migrations (au démarrage du service)."""

import json
import sqlite3
import zlib
from pathlib import Path

from analyse import geometrie

from .activites import _ecrire_geometrie
from .commun import UTILISATEUR, _nouvelle_version
from .familles import FAMILLES_DEFAUT, FAMILLE_AUTRES
from .reglages import REGLAGES_DEFAUT


VERSION_SCHEMA = 5

SCHEMA = """
CREATE TABLE meta (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL);
CREATE TABLE utilisateurs (id INTEGER PRIMARY KEY);
CREATE TABLE reglages (
    utilisateur INTEGER PRIMARY KEY REFERENCES utilisateurs(id),
    valeurs TEXT NOT NULL);
CREATE TABLE familles (
    id INTEGER PRIMARY KEY,
    utilisateur INTEGER NOT NULL REFERENCES utilisateurs(id),
    nom TEXT NOT NULL,
    couleur TEXT NOT NULL,
    epaisseur REAL NOT NULL DEFAULT 2,
    autres INTEGER NOT NULL DEFAULT 0,
    UNIQUE (utilisateur, nom));
CREATE TABLE types (
    utilisateur INTEGER NOT NULL REFERENCES utilisateurs(id),
    type TEXT NOT NULL,
    famille INTEGER NOT NULL REFERENCES familles(id),
    PRIMARY KEY (utilisateur, type)) WITHOUT ROWID;
CREATE TABLE activites (
    id INTEGER PRIMARY KEY,
    utilisateur INTEGER NOT NULL REFERENCES utilisateurs(id),
    source TEXT NOT NULL,
    id_source TEXT NOT NULL,
    nom TEXT NOT NULL,
    type TEXT NOT NULL,
    debut_utc INTEGER NOT NULL,
    debut_local TEXT NOT NULL,
    distance REAL NOT NULL,
    duree INTEGER NOT NULL,
    duree_totale INTEGER NOT NULL,
    denivele REAL NOT NULL,
    ouest REAL, sud REAL, est REAL, nord REAL,
    type_force TEXT,  -- reclassement par l'utilisateur ; jamais touché par un import
    series TEXT NOT NULL CHECK (series IN ('attente', 'ok', 'aucune')),
    mesures TEXT NOT NULL,
    brut TEXT NOT NULL,
    UNIQUE (source, id_source));
CREATE INDEX activites_utilisateur_debut ON activites (utilisateur, debut_utc);
CREATE INDEX activites_attente ON activites (utilisateur, series) WHERE series = 'attente';
CREATE TABLE geometries (
    activite INTEGER NOT NULL REFERENCES activites(id) ON DELETE CASCADE,
    niveau INTEGER NOT NULL,
    polyligne TEXT NOT NULL,
    PRIMARY KEY (activite, niveau)) WITHOUT ROWID;
CREATE TABLE series (
    activite INTEGER PRIMARY KEY REFERENCES activites(id) ON DELETE CASCADE,
    donnees BLOB NOT NULL);
CREATE TABLE types_perso (
    utilisateur INTEGER NOT NULL REFERENCES utilisateurs(id),
    type TEXT NOT NULL,
    libelle TEXT NOT NULL,
    PRIMARY KEY (utilisateur, type)) WITHOUT ROWID;
CREATE TABLE groupes (
    id INTEGER PRIMARY KEY,
    utilisateur INTEGER NOT NULL REFERENCES utilisateurs(id),
    type TEXT NOT NULL,
    nom TEXT,
    zones TEXT NOT NULL DEFAULT '[]');
CREATE TABLE composants (
    id INTEGER PRIMARY KEY,
    utilisateur INTEGER NOT NULL REFERENCES utilisateurs(id),
    groupe INTEGER NOT NULL REFERENCES groupes(id),
    nom TEXT NOT NULL,
    pose TEXT NOT NULL,
    retrait TEXT,
    indicateur TEXT CHECK (indicateur IN ('km', 'heures_mouvement', 'heures_totales', 'echeance')),
    seuil REAL,
    echeance TEXT);
CREATE TABLE imports (
    id INTEGER PRIMARY KEY,
    utilisateur INTEGER NOT NULL REFERENCES utilisateurs(id),
    debut INTEGER NOT NULL,
    fin INTEGER,
    statut TEXT,
    nouvelles INTEGER NOT NULL DEFAULT 0,
    detaillees INTEGER NOT NULL DEFAULT 0,
    message TEXT NOT NULL DEFAULT '');
"""


def ouvrir(chemin: Path) -> sqlite3.Connection:
    """Connexion utilisable depuis un autre fil que celui qui l'a ouverte (une requête à la fois)."""
    connexion = sqlite3.connect(chemin, timeout=15, check_same_thread=False)
    connexion.row_factory = sqlite3.Row
    connexion.execute("PRAGMA foreign_keys = ON")
    return connexion


def initialiser(chemin: Path) -> None:
    """Crée la base au premier démarrage ; refuse une base d'un schéma plus récent."""
    Path(chemin).parent.mkdir(parents=True, exist_ok=True)
    connexion = ouvrir(chemin)
    try:
        version = connexion.execute("PRAGMA user_version").fetchone()[0]
        if version > VERSION_SCHEMA:
            raise RuntimeError(f"Base au schéma v{version}, plus récent que ce code (v{VERSION_SCHEMA})")
        if version == 1:
            raise RuntimeError(f"Base au schéma v1 (version Strava, sans activité) : arrêter tracker-web, "
                               f"supprimer {chemin}, redémarrer")
        if version == 2:
            _migrer_v2_v3(connexion)
            version = 3
        if version == 3:
            _migrer_v3_v4(connexion)  # crée directement les tables du carnet au schéma v5
            return
        if version == 4:
            _migrer_v4_v5(connexion)
            return
        if version == VERSION_SCHEMA:
            return
        connexion.execute("PRAGMA journal_mode = DELETE")
        with connexion:
            connexion.executescript("BEGIN;" + SCHEMA)
            connexion.execute("INSERT INTO meta VALUES ('version', '0')")
            _creer_utilisateur(connexion, UTILISATEUR)
            connexion.execute(f"PRAGMA user_version = {VERSION_SCHEMA}")
    finally:
        connexion.close()


def _migrer_v2_v3(connexion) -> None:
    """Épaisseur par famille, réglages des fonds par fond, traces recalculées (coupure au-delà de 500 m)."""
    print("migration v2 → v3 : début", flush=True)
    with connexion:
        connexion.execute("ALTER TABLE familles ADD COLUMN epaisseur REAL NOT NULL DEFAULT 2")
        for utilisateur, valeurs in connexion.execute("SELECT utilisateur, valeurs FROM reglages").fetchall():
            anciens = json.loads(valeurs)
            gamma, saturation = anciens.pop("gamma", 1.0), anciens.pop("saturation", 0.0)
            if (gamma, saturation) != (1.0, 0.0):
                anciens["fonds_reglages"] = {anciens.get("fond", "plan-ign"): {"gamma": gamma, "saturation": saturation}}
            connexion.execute("UPDATE reglages SET valeurs = ? WHERE utilisateur = ?", (json.dumps(anciens), utilisateur))
        lignes = connexion.execute("SELECT activite, donnees FROM series").fetchall()
        for numero, (identifiant, donnees) in enumerate(lignes, 1):
            construite = geometrie.construire(json.loads(zlib.decompress(donnees)).get("latlng") or [])
            connexion.execute("DELETE FROM geometries WHERE activite = ?", (identifiant,))
            if construite:
                _ecrire_geometrie(connexion, identifiant, construite)
            else:
                connexion.execute("UPDATE activites SET ouest = NULL, sud = NULL, est = NULL, nord = NULL WHERE id = ?",
                                  (identifiant,))
            if numero % 100 == 0:
                print(f"migration v2 → v3 : {numero} traces sur {len(lignes)}", flush=True)
        _nouvelle_version(connexion)
        connexion.execute("PRAGMA user_version = 3")
    print("migration v2 → v3 : terminée", flush=True)


def _migrer_v3_v4(connexion) -> None:
    """Reclassement des activités, types personnalisés, carnet d'entretien."""
    with connexion:
        connexion.execute("ALTER TABLE activites ADD COLUMN type_force TEXT")
        debut = SCHEMA.index("CREATE TABLE types_perso")
        connexion.executescript(SCHEMA[debut:SCHEMA.index("CREATE TABLE imports")])
        connexion.execute(f"PRAGMA user_version = {VERSION_SCHEMA}")
    print(f"migration v3 → v{VERSION_SCHEMA} : terminée", flush=True)


def _migrer_v4_v5(connexion) -> None:
    """Carnet par groupes : un groupe par type déjà utilisé, composants rattachés, ordre et replis repris."""
    with connexion:
        connexion.execute("BEGIN IMMEDIATE")
        debut = SCHEMA.index("CREATE TABLE groupes")
        connexion.execute(SCHEMA[debut:SCHEMA.index("CREATE TABLE composants")].rstrip().rstrip(";"))
        ids_groupes = {}
        for utilisateur, type_ in connexion.execute("SELECT DISTINCT utilisateur, type FROM composants ORDER BY 1, 2").fetchall():
            ids_groupes[(utilisateur, type_)] = connexion.execute(
                "INSERT INTO groupes (utilisateur, type) VALUES (?, ?)", (utilisateur, type_)).lastrowid
        connexion.execute("ALTER TABLE composants RENAME TO composants_v4")
        connexion.execute(SCHEMA[SCHEMA.index("CREATE TABLE composants"):SCHEMA.index("CREATE TABLE imports")].rstrip().rstrip(";"))
        connexion.execute("INSERT INTO composants (id, utilisateur, groupe, nom, pose, retrait, indicateur, seuil, echeance) "
                          "SELECT c.id, c.utilisateur, g.id, c.nom, c.pose, c.retrait, c.indicateur, c.seuil, c.echeance "
                          "FROM composants_v4 c JOIN groupes g ON g.utilisateur = c.utilisateur AND g.type = c.type")
        connexion.execute("DROP TABLE composants_v4")
        for utilisateur, valeurs in connexion.execute("SELECT utilisateur, valeurs FROM reglages").fetchall():
            reglages = json.loads(valeurs)
            carnet = reglages.get("carnet", {})
            reglages["carnet"] = {"groupes": [ids_groupes[(utilisateur, t)] for t in carnet.get("types", [])
                                              if (utilisateur, t) in ids_groupes],
                                  "composants": carnet.get("composants", []),
                                  "replies": [ids_groupes[(utilisateur, t)] for t in carnet.get("replies", [])
                                              if (utilisateur, t) in ids_groupes]}
            connexion.execute("UPDATE reglages SET valeurs = ? WHERE utilisateur = ?", (json.dumps(reglages), utilisateur))
        connexion.execute("PRAGMA user_version = 5")
    print(f"migration v4 → v5 : terminée ({len(ids_groupes)} groupes)", flush=True)


def _creer_utilisateur(connexion, utilisateur: int) -> None:
    connexion.execute("INSERT INTO utilisateurs (id) VALUES (?)", (utilisateur,))
    connexion.execute("INSERT INTO reglages VALUES (?, ?)", (utilisateur, json.dumps(REGLAGES_DEFAUT)))
    for nom, couleur, types in FAMILLES_DEFAUT:
        famille = connexion.execute("INSERT INTO familles (utilisateur, nom, couleur) VALUES (?, ?, ?)",
                                    (utilisateur, nom, couleur)).lastrowid
        connexion.executemany("INSERT INTO types VALUES (?, ?, ?)", [(utilisateur, t, famille) for t in types])
    connexion.execute("INSERT INTO familles (utilisateur, nom, couleur, autres) VALUES (?, ?, ?, 1)",
                      (utilisateur, *FAMILLE_AUTRES))

"""Éléments communs du stockage : utilisateur unique, type effectif, version des données, contrôles de valeurs."""

import time


UTILISATEUR = 1
TYPE = "COALESCE(type_force, type)"  # type effectif d'une activité (reclassement prioritaire)


# --- Version des données (ETag des listes d'activités et de traces) -------------------------------

def version(connexion) -> int:
    return int(connexion.execute("SELECT valeur FROM meta WHERE cle = 'version'").fetchone()[0])


def _nouvelle_version(connexion) -> None:
    connexion.execute("UPDATE meta SET valeur = CAST(valeur AS INTEGER) + 1 WHERE cle = 'version'")


def _nombre(valeur, minimum: float, maximum: float, nom: str) -> float:
    if isinstance(valeur, bool) or not isinstance(valeur, (int, float)) or not minimum <= valeur <= maximum:
        raise ValueError(f"{nom} : nombre entre {minimum} et {maximum} attendu")
    return float(valeur)


def _date(valeur, nom: str) -> str:
    try:
        return time.strftime("%Y-%m-%d", time.strptime(str(valeur), "%Y-%m-%d"))
    except ValueError:
        raise ValueError(f"{nom} : date AAAA-MM-JJ attendue") from None

"""Journal des imports (début, fin, bilan)."""

import time


def debuter_import(connexion, utilisateur: int) -> int:
    with connexion:
        return connexion.execute("INSERT INTO imports (utilisateur, debut) VALUES (?, ?)",
                                 (utilisateur, int(time.time()))).lastrowid


def terminer_import(connexion, identifiant: int, statut: str, nouvelles: int, detaillees: int, message: str) -> None:
    with connexion:
        connexion.execute("UPDATE imports SET fin = ?, statut = ?, nouvelles = ?, detaillees = ?, message = ? WHERE id = ?",
                          (int(time.time()), statut, nouvelles, detaillees, message, identifiant))


def bilan_imports(connexion, utilisateur: int) -> dict:
    def dernier(condition: str):
        ligne = connexion.execute(
            f"SELECT fin, statut, nouvelles, detaillees, message FROM imports "
            f"WHERE utilisateur = ? AND fin IS NOT NULL AND {condition} ORDER BY id DESC LIMIT 1", (utilisateur,)).fetchone()
        return dict(ligne) if ligne else None

    compte = connexion.execute(
        "SELECT COUNT(*), SUM(series = 'attente') FROM activites WHERE utilisateur = ?", (utilisateur,)).fetchone()
    return {
        "dernier": dernier("1"),
        "derniere_reussite": dernier("statut IN ('ok', 'quota')"),
        "derniere_erreur": dernier("statut = 'erreur'"),
        "activites": compte[0],
        "en_attente": compte[1] or 0,
    }

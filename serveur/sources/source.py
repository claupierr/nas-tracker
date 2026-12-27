"""Contrat d'une source d'activités (Garmin aujourd'hui ; une autre demain).

Une source fournit :
- `nom` : identifiant court enregistré avec chaque activité (« garmin ») ;
- `activites(apres, limite)` : résumés au format commun ci-dessous ; les `limite` plus récents si
  `apres` vaut None (premier import), sinon tous ceux qui commencent après `apres` (secondes UTC) ;
- `zones_fc()` : planchers des zones de fréquence cardiaque de l'utilisateur, ou None ;
- `series(id_source)` : séries de mesures alignées {grandeur: [valeurs]} ; grandeurs possibles :
  `temps` (s depuis le début), `latlng` ([lat, lng]), `altitude` (m), `distance` (m), `vitesse` (m/s),
  `frequence_cardiaque` (bpm), `cadence`, `puissance` (W), `temperature` (°C).

Format commun d'une activité : `id_source` (texte), `nom`, `type` (type de la source), `debut_utc`
(secondes), `debut_local` (« AAAA-MM-JJTHH:MM:SS », heure du lieu), `distance` (m), `duree` (s, en
mouvement), `duree_totale` (s), `denivele` (m), `series_possibles` (False pour une saisie manuelle),
`mesures` (moyennes et maximums connus : `fc_moyenne`, `fc_max`, `cadence_moyenne`,
`puissance_moyenne`, `calories`), `brut` (réponse complète de la source).

L'affichage ne lit que la base : changer de source ne touche ni au serveur web ni à la page.
"""


class ErreurSource(Exception):
    """Échec qui interrompt l'import ; le message est affiché tel quel."""


class QuotaAtteint(ErreurSource):
    """La source limite les requêtes : l'import reprendra au prochain clic."""


class Introuvable(ErreurSource):
    """Donnée absente chez la source (activité sans séries) : l'import continue."""

"""Base SQLite : activités, séries de mesures, géométries, familles, réglages, journal des imports.

Un seul utilisateur (`UTILISATEUR`), mais chaque donnée personnelle lui est rattachée : un passage au
multi-utilisateur garderait des réglages, des familles et des activités propres à chacun.

Journal de transactions classique (`journal_mode=DELETE`) : hors écriture, le fichier est toujours
cohérent, et le miroir du mardi peut le copier tel quel (les écritures n'ont lieu qu'aux imports et
aux changements de réglages).
"""

from .commun import (  # noqa: F401
    UTILISATEUR, TYPE, version)
from .schema import (  # noqa: F401
    VERSION_SCHEMA, SCHEMA, ouvrir, initialiser)
from .activites import (  # noqa: F401
    activites, traces, traces_autour, candidats_course, activite, rogner, dernier_debut, ajouter_activites, series_en_attente,
    enregistrer_series, importer_fichier, activites_de_source, supprimer_activites)
from .journal import (  # noqa: F401
    debuter_import, terminer_import, bilan_imports)
from .familles import (  # noqa: F401
    FAMILLES_DEFAUT, FAMILLE_AUTRES, familles, creer_famille, modifier_famille, supprimer_famille, ranger_type,
    reclasser, creer_type_perso, supprimer_type_perso)
from .reglages import (  # noqa: F401
    PERIODES_GLISSANTES, SEUILS_DISTANCE, TEINTES_PALIERS, REGLAGES_DEFAUT, VARIABLES, PALIERS, CARTES_TABLEAU,
    COMPARAISON_JOURS, EVOLUTION_JOURS, RAYON_COURSE, lire_reglages, modifier_reglages, zones_fc, enregistrer_zones_fc)
from .carnet import (  # noqa: F401
    INDICATEURS, composants, enregistrer_composant, supprimer_composant, ZONES_MAX, SOMMETS_MAX, groupes,
    creer_groupe, modifier_groupe, supprimer_groupe)

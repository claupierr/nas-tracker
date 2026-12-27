# Tracker

**Toutes vos activités sportives sur une carte, chez vous.** Tracker importe vos sorties depuis Garmin Connect (ou des fichiers GPX),
les garde dans une base sur votre machine et les affiche dans le navigateur : carte, profils, statistiques, carte de chaleur, vue 3D.

- Vos données restent chez vous : ni compte, ni service tiers, ni publicité.
- Une commande pour l'installer, tout le reste se règle dans le site.
- Interface en français, sur ordinateur et téléphone, en thème clair ou sombre.

> ⚠️ **Tracker n'a pas de mot de passe** : quiconque atteint l'adresse voit et modifie tout, y compris vos lieux de départ. Gardez-le
> sur votre ordinateur, sur un réseau local de confiance ou derrière un VPN (Tailscale, WireGuard…). **Ne l'exposez jamais sur Internet.**

## Démarrer en cinq minutes

Il faut [Docker](https://docs.docker.com/get-docker/) et Git.

```bash
git clone https://github.com/claupierr/nas-tracker.git tracker
cd tracker
docker compose up -d
```

Ouvrez **http://localhost:8101** (ou `http://adresse-du-serveur:8101` depuis un autre appareil), puis :

1. Cliquez sur la **molette** en haut à droite : la page Paramètres s'ouvre sur l'onglet Données.
2. **Vous avez une montre ou un compteur Garmin** : créez une clé sur la page
   [Personal API Key](https://connect.garmin.com/app/settings/personalApiToken) de Garmin Connect (gratuit, valable jusqu'à un an),
   collez-la dans le module Garmin, puis cliquez sur « Importer les nouvelles activités ».
3. **Vous avez des fichiers GPX** (export de Strava, Komoot, d'un autre GPS…) : choisissez-les dans le module Import GPX, avec le
   type d'activité.

Le premier import lit les 100 activités les plus récentes. Pour en prendre davantage (5 000 au plus), changez ce nombre **avant** de le
lancer : Paramètres → Application. Les imports suivants prennent toutes les nouvelles activités.

## Ce que l'on peut faire

| Page | Contenu |
|---|---|
| **Traces** | toutes les activités sur une carte, colorées par catégorie ; filtres par période, distance et type ; table et cumuls de ce qui est visible |
| **Activité** | trace colorée par vitesse, altitude, pente, fréquence cardiaque, cadence, puissance ou température ; profil synchronisé avec la carte ; vue 3D ; fonds Relief et Pente ; rognage, changement de type, export GPX |
| **Heatmap** | les passages superposés de toutes les sorties ; « Animation » rejoue, depuis un point, toutes celles qui y passent, comme une course |
| **Stats** | indicateurs sur un an, évolution par semaine, mois ou année, comparaison des années |
| **Entretien** | usure des composants (chaîne, pneus, chaussures…) calculée sur les activités, avec seuils d'alerte |
| **Paramètres** | import Garmin et GPX, catégories et couleurs, réglages de l'application |

## Réglages

Tout se fait dans **Paramètres**, et s'applique sans redémarrage :

| Onglet | Réglages |
|---|---|
| Données | clé Garmin, imports, comparaison avec Garmin Connect, fichiers GPX |
| Catégories | couleurs, épaisseur des traces, rangement des types, types personnalisés |
| Application | nombre d'activités du premier import, fuseau horaire des fichiers GPX |

Le **port** se change dans `docker-compose.yml`. Le fichier `.env` est facultatif : il ne sert qu'à déplacer les données
(`.env.example`).

Les fonds de carte IGN, affichés par défaut, ne couvrent que la France. Ailleurs, choisissez OpenStreetMap, OpenTopoMap ou Sentinel-2,
en bas de la carte : le choix est retenu.

## Mettre à jour, sauvegarder

```bash
git pull && docker compose up -d --build                      # mettre à jour (la base est adaptée au démarrage)
docker compose exec tracker python serveur/sauvegarde.py      # copie vérifiée et compressée de la base, 5 dernières gardées
docker compose cp tracker:/app/data ./copie-tracker           # emporter toutes les données (la clé Garmin comprise)
```

Les données sont dans le volume Docker `donnees`. ⚠️ `docker compose down -v` l'efface ; `docker compose down` le garde.

## Installer sans Docker

Python 3.12 ou plus récent (essayé sous Linux, avec Python 3.12 et 3.14). Sous Ubuntu et Debian, installez d'abord
`sudo apt install python3-venv`.

```bash
git clone https://github.com/claupierr/nas-tracker.git tracker && cd tracker
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python -m uvicorn principal:app --app-dir serveur --host 127.0.0.1 --port 8101
```

`--host 127.0.0.1` réserve le site à cet ordinateur ; `--host 0.0.0.0` l'ouvre à tout le réseau.

<details>
<summary>Lancer Tracker au démarrage de Linux, avec systemd</summary>

Le dossier `systemd/` contient le service, durci (système en lecture seule sauf les données), et une sauvegarde chaque jeudi. Les
chemins y sont ceux du serveur de l'auteur ; ces commandes les adaptent. Le projet doit être hors de `/home`, que le service ne voit
pas : par exemple `/opt/tracker`.

```bash
cd /opt/tracker && mkdir -p data
for u in tracker-web.service tracker-sauvegarde.service tracker-sauvegarde.timer; do
  sed -e "s#/srv/data/server/tracker#$PWD#g" -e "s#/opt/miniconda3/bin/python#$PWD/.venv/bin/python#" -e '/^RequiresMountsFor=/d' \
      -e "s#^User=.*#User=$(id -un)#" -e "s#^Group=.*#Group=$(id -gn)#" systemd/$u | sudo tee /etc/systemd/system/$u > /dev/null
done
sudo systemctl daemon-reload && sudo systemctl enable --now tracker-web tracker-sauvegarde.timer
curl -s http://localhost:8101/sante        # ok
```
</details>

## Vie privée

- **Le serveur** ne contacte que Garmin Connect, et seulement quand vous lancez un import. La clé reste sur le serveur, dans un fichier
  lisible par lui seul ; elle n'est jamais renvoyée au navigateur.
- **Votre navigateur** demande les images des cartes à leurs fournisseurs, qui voient donc votre adresse IP et les zones affichées :
  IGN, OpenStreetMap, OpenTopoMap, EOX (Sentinel-2), OpenFreeMap, Mapterhorn et AWS (relief). Street View ne s'ouvre que si vous le
  demandez. Ces services ont leurs propres conditions d'utilisation.

## Contribuer

Serveur en Python (FastAPI, SQLite), pages en JavaScript natif : ni framework, ni étape de construction. Le code, les commentaires et la
documentation sont en français.

```
serveur/     principal.py (point d'entrée) · api/ (routes) · stockage/ (SQLite) · sources/ (Garmin, FIT, GPX) · analyse/ (calculs)
web/         pages, css/app.css, js/ : noyau/ · donnees/ (calculs purs) · rendu/ · gestes/ · pages/ ; vendor/ (MapLibre GL)
tests/       unittest (Python) et Deno (js/)
systemd/     service et sauvegarde hebdomadaire
```

```bash
.venv/bin/pip install httpx
.venv/bin/python -m unittest discover -s tests      # quelques secondes, sans réseau
deno test tests/js/                                 # facultatif : calculs des pages
```

## Licence

[MIT](LICENSE). MapLibre GL JS, fourni dans `web/vendor/`, est sous [licence BSD](web/vendor/maplibre-gl/LICENSE.txt). Le SDK FIT de
Garmin, installé par `pip`, a sa propre licence. Projet personnel, sans lien avec Garmin.

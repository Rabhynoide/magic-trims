# Serveur maison (jeu en ligne)

Un conteneur Docker chez le user (Proxmox, Portainer, derrière BunkerWeb) : `https://mtg.trimards-island.org`, joignable depuis la France seulement. Il réunit le **serveur central** (comptes Discord, decks, historique, traductions, annonces Discord ; `packages/central`) et les **tables de jeu** (`GameHost` de `packages/host`), sur un seul port. Sans lui, l'appli ne garde que le solo hors ligne contre des bots (serveur local sur 127.0.0.1). Signalement des bugs : `docs/discord-forum.md`.

## Décisions du user (à respecter)

- Tout sur son serveur, pas de Cloudflare ni de relais ; panne de la maison = plus de jeu en ligne (accepté). Un seul dépôt : appli, hôte local et serveur ont le même `ENGINE_VERSION`.
- Connexion Discord seule : un groupe = un serveur Discord (rôle facultatif) ; pas d'invités, pas de code de groupe ni de mot de passe.
- 2 tables au plus, une par membre ; le créateur est l'hôte.
- Le serveur ne fait jamais réfléchir les bots : l'appli du créateur (sinon du premier joueur connecté) les pilote avec seulement ce que le bot voit (`botStateFor`).
- Joueur déconnecté plus de 30 s : vote « attendre » (nouveau vote 5 min plus tard) ou « terminer ».
- Jamais de mise à jour qui coupe une partie : nouvelle version → plus de nouvelle table, puis Watchtower après la dernière partie.
- Historique : en Partie libre, seule une partie finie entre vrais joueurs y entre (une fois) ; les parties contre des bots restent sur le PC. En Campagne, toute partie finie y entre, bots compris (non annoncée sur Discord) : `GET /api/campagne/historique`, avec les pièces gagnées par le demandeur ; `GET /api/games` ne renvoie pas les parties à bots, pour les applis plus anciennes.

## Code

| Où | Quoi |
|---|---|
| `packages/serveur/src/serveur.ts` | HTTP + WebSocket : `/sante`, `/api/tables`, `/api/membres`, `/tables/<id>` (entrée vérifiée par le jeton d'appareil dans le premier `hello`), `/admin`, le reste de `/api` à `central` |
| `serveur/src/tables.ts` | `TableManager` : tables sur le volume, reprise au démarrage, fermeture (fin + vide 1 min, salon vide 5 min, partie sans personne 30 min) |
| `serveur/src/mise-a-jour.ts`, `admin.ts` | Versions sur GHCR, attente des parties, appel de Watchtower ; page `/admin` (clé ou rôle Discord ; avancement des traductions, cartes non traduites, saisie manuelle d'une traduction pour une carte sans version officielle : table `manual_translations`, remplacée si Scryfall publie la version officielle ; image facultative (lien, ou fichier png/jpeg/webp ≤ 300 Ko gardé en `data:` dans la traduction), hôtes autorisés dans `HOTES_IMAGES` de `core/src/translations.ts` et dans le `img-src` de l’appli) |
| `serveur/src/traductions.ts` | Tâche de fond Scryfall (600 ms entre requêtes, `Retry-After`, attente croissante, reprise après redémarrage) |
| `serveur/src/config.ts` | Variables d'environnement (un réglage manquant arrête le conteneur avec la liste) |
| `packages/central/src/handler.ts`, `store.ts` | API `/api/…`, SQLite (`node:sqlite`), webhooks Discord, rapports de bug |
| `packages/host/src/sockets.ts` | WebSocket partagé avec l'hôte local (`permessage-deflate`, limite 60 msg/s, ping 15 s) |
| `core/src/central.ts`, `central-sync.ts`, `ia/etat-du-bot.ts` | Client de l'appli, synchro des decks privés, vue du bot |
| `app` : `OnlineTables.tsx`, `CentralPanel.tsx`, `TranslationsLoading.tsx`, `session.ts` | Tables du groupe, connexion Discord sous « Ton nom », écran des traductions |

## API (`/api`, JSON ; 🔒 `Authorization: Bearer <jeton d'appareil>`, 🔑 clé `ADMIN_KEY`)

| Route | Rôle |
|---|---|
| `GET /api` | Identifie le serveur (`version` 3) |
| `POST /api/auth/start`, `GET /api/auth/callback`, `POST /api/auth/poll`, `POST /api/join` | Connexion Discord par le navigateur (l'appli interroge `poll`, aucun port local), puis inscription au groupe → jeton d'appareil (seule son empreinte SHA-256 est gardée) |
| 🔒 `GET /api/me`, `GET|DELETE /api/devices[/:id]` | Joueur ; appareils (plus affichés dans l'appli, servent aux scripts de vérification) |
| 🔒 `GET|PUT|DELETE /api/my-decks[/:id]` | Decks privés synchronisés entre PC (date la plus récente gagne, 300 au plus) |
| 🔒 `GET|PUT|DELETE /api/decks[/:id]` | Decks partagés du groupe (seul l'auteur modifie) |
| 🔒 `GET|PUT /api/translations`, `GET /api/translations/etat` | Traductions par impression Scryfall, pages de 500 depuis `depuis` ; avancement `{ catalog, translated, none, pending }` |
| 🔒 `GET /api/games`, `GET /api/games/:id/log` | Historique du groupe (écrit par les tables seulement) et journal gzip/base64 |
| 🔒 `GET|POST /api/membres` | Membres du groupe et leur état (`en-ligne`, `absent`, `en-partie`, `hors-ligne`, plus `table` quand ils sont assis : sert au bouton « Regarder »). `POST {active}` = battement de présence de l'appli toutes les 20 s (en mémoire, 60 s de validité ; absent = ni souris ni clavier depuis 5 min). « En partie » se déduit des tables, sans battement |
| 🔒 `GET|POST /api/tables` | Tables du groupe (`version`, `engine`, `maintenance`) ; ouverture (409 si autre `ENGINE_VERSION`, 503 si pleines ou mise à jour en attente) |
| 🔒 `POST /api/bug-reports` | Bouton « Signaler un bug » (6 par membre et par heure) |
| 🔑 `GET|POST|PUT /api/admin/groups`, `POST /api/admin/reset` | Groupes (création, serveur Discord / rôle) ; effacement total (`confirm: "EFFACER TOUTES LES DONNEES"`) |

Hors `/api` : `GET /sante` (sans authentification, sert au `HEALTHCHECK`), `GET /admin` (+ `/admin/connexion`, `/admin/retour`), `wss://…/tables/<id>`. Commandes d'administration depuis le dépôt : `npm run central -- groupes | nouveau-groupe "Nom" --serveur-discord <ID> | lier-discord … | reinitialiser --oui` (avec `--distant https://mtg.trimards-island.org --cle <ADMIN_KEY>` pour le serveur maison).

## Installation (pile Portainer)

Image `ghcr.io/rabhynoide/magic-trims-serveur:latest` (et `0.1.<n>`), publiée par le job `image-serveur` de `build.yml` à chaque fusion sur `main` ; paquet lisible sans jeton au 2026-12-10. Application Discord : celle du groupe ; **OAuth2 → Redirects** doit contenir `https://<domaine>/api/auth/callback` et `https://<domaine>/admin/retour`.

```yaml
services:
  magic-trims:
    image: ghcr.io/rabhynoide/magic-trims-serveur:latest
    container_name: magic-trims
    restart: unless-stopped
    environment:
      DISCORD_CLIENT_ID: "…"
      DISCORD_CLIENT_SECRET: "…"
      ADMIN_KEY: "…"                          # openssl rand -hex 32
      MAGIC_TRIMS_WATCHTOWER_URL: "http://watchtower:8080"
      MAGIC_TRIMS_WATCHTOWER_JETON: "…"       # = WATCHTOWER_HTTP_API_TOKEN
      # Facultatifs : voir le tableau des variables
    labels:
      com.centurylinklabs.watchtower.enable: "true"
    volumes:
      - magic-trims-data:/data
    ports:
      - "47475:47475"                         # vers BunkerWeb seulement, jamais sur la box
    mem_limit: 1g
    cpus: 1
  watchtower:
    image: nickfedor/watchtower:latest
    container_name: watchtower
    restart: unless-stopped
    command: --http-api-update --label-enable --cleanup
    environment:
      WATCHTOWER_HTTP_API_TOKEN: "…"
      WATCHTOWER_TIMEOUT: "15s"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
    mem_limit: 128m                           # pas de ports : API jamais exposée
volumes:
  magic-trims-data:
```

Données (`/data`) : `central.sqlite` (+ `-wal`, `-shm`), `tables/<id>.json` (réécrit au plus toutes les 500 ms), `tables/anciennes/`. Ressources mesurées : ≈ 10 ms de CPU par action, < 3 Mo par table, ≈ 60 Mo au repos.

### Variables

| Variable | Défaut | Rôle |
|---|---|---|
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | obligatoires | Application Discord (sans elles : 503 partout) |
| `ADMIN_KEY` | aucune | Clé d'administration, 24 caractères au moins |
| `DISCORD_WEBHOOK_URL` / `_RESULTS_` / `_DECKS_` / `_BUGS_WEBHOOK_URL` | aucun | Annonces : table ouverte, résultat, deck partagé, post du forum des bugs (webhook créé **sur le forum**). Aucune mention possible ; webhook en échec = journalisé seulement |
| `MAGIC_TRIMS_RELAIS_GITHUB_JETON` / `_DEPOT` / `_INTERVALLE` | aucun / `Rabhynoide/magic-trims` / `15` min | Le cron de GitHub saute presque tous ses passages : le serveur lance lui-même le workflow « Forum Discord vers issues » (`workflow_dispatch`, branche `main`). Jeton GitHub « fine-grained » limité à ce dépôt, permission **Actions : écriture** seulement. Sans jeton : rien (le cron reste en secours) |
| `DISCORD_BUGS_TAG_IDS` | aucun | Étiquettes du forum posées sur chaque post (virgules) |
| `MAGIC_TRIMS_ADMIN_DISCORD_SERVEUR`, `_ROLES` | aucun | Connexion à `/admin` par Discord : identifiants du serveur et des rôles autorisés |
| `MAGIC_TRIMS_WATCHTOWER_URL`, `_JETON` | aucun | Sans eux, `/admin` signale seulement les nouvelles versions |
| `MAGIC_TRIMS_MAJ_AUTO` / `_MAJ_INTERVALLE` / `_MAJ_RECHERCHE` | `oui` / `60` min / active | Attente automatique d'une nouvelle version ; fréquence de recherche (`0` = à la main) ; `non` coupe la recherche |
| `MAGIC_TRIMS_REGISTRE_JETON` | aucun | Jeton GitHub `read:packages` si le paquet redevient privé (alors aussi `REPO_USER` / `REPO_PASS` dans Watchtower) |
| `MAGIC_TRIMS_MAX_TABLES` | `2` | 1 à 10 |
| `MAGIC_TRIMS_LANGUES_CARTES` / `_TRADUCTIONS` | `fr` / actif | Langues cherchées en tâche de fond (celles demandées par les applis s'ajoutent) ; `non` coupe la tâche |
| `MAGIC_TRIMS_PORT`, `_DATA`, `_IMAGE`, `_TRUST_PROXY` | `47475`, `/data`, image GHCR, `oui` | `TRUST_PROXY` lit `X-Forwarded-For` / `-Proto` de BunkerWeb |

GitHub (CI) : secret `DISCORD_RELEASES_WEBHOOK_URL` pour l'annonce des versions.

### BunkerWeb (réglages du service)

`USE_REVERSE_PROXY=yes`, `REVERSE_PROXY_URL=/`, `REVERSE_PROXY_HOST=http://magic-trims:47475`, **`REVERSE_PROXY_WS=yes`**, **`REVERSE_PROXY_INTERCEPT_ERRORS=no`**, `REVERSE_PROXY_READ_TIMEOUT` et `_SEND_TIMEOUT=300s`, **`ALLOWED_METHODS=GET|POST|HEAD|PUT|DELETE`**, `MAX_CLIENT_SIZE=10m`, `USE_ANTIBOT=no`, `LIMIT_REQ_URL=/` à `LIMIT_REQ_RATE=5r/s`, `LIMIT_CONN_MAX_HTTP1=20`, `BAD_BEHAVIOR_STATUS_CODES=400 405 444`, `USE_MODSECURITY=yes` (surveiller), `USE_GZIP=yes` (facultatif). On peut réserver `/admin` à son réseau par liste blanche.

## Exploitation

- **Mise à jour** : automatique (recherche toutes les heures). Sans Watchtower : `/sante` doit montrer `"tables":0`, puis Portainer → pile → *Update the stack* avec « Re-pull image ». `docker stop` sauvegarde les tables.
- **`/admin`** : versions, tables, boutons « Rechercher », « Mettre à jour après les parties », « Annuler l'attente », « Mettre à jour maintenant » (coupe les parties, perdues si le moteur change). Session Discord de 12 h en mémoire ; 10 clés fausses par adresse → blocage 15 min.
- **Applis** : une appli d'un autre `ENGINE_VERSION` ne crée ni ne rejoint de table (le message dit qui doit se mettre à jour) ; l'appli propose la release exacte du serveur (même plus ancienne), toujours au clic.
- **Sauvegarde** : le volume suffit (sauvegarde Proxmox). Copie à chaud : `docker exec magic-trims node -e "new (require('node:sqlite').DatabaseSync)('/data/central.sqlite').exec(\"VACUUM INTO '/data/copie.sqlite'\")"`.
- **Vérifications** (Node 22+, depuis un PC en France ; connexion Discord par un lien affiché) : `node scripts/serveur/verifier-tables.mjs <url>` (entrée aux tables), `verifier-compression.mjs` (après `npm ci`), `npx tsx scripts/serveur/verifier-bots.mts <url>`, `verifier-mise-a-jour.mjs <url> --cle … [--mettre-a-jour]`. Avancement des traductions : lignes `Traductions en cours` des journaux ou `/api/translations/etat`.
- **Essai local** : `DISCORD_CLIENT_ID=… DISCORD_CLIENT_SECRET=… MAGIC_TRIMS_DATA=./essai npm run serveur -w @magic-trims/serveur` (redirect `http://localhost:47475/api/auth/callback` à déclarer) ; image : `docker build -f packages/serveur/Dockerfile .` ; central seul : `npm run central` (base `~/.magic-trims/central.sqlite`).

## Pièges rencontrés

- Sans `REVERSE_PROXY_WS=yes`, les tables `wss://` ne s'ouvrent pas.
- BunkerWeb remplace par défaut les erreurs du serveur par sa page HTML : l'appli perd « connexion expirée », « tables occupées » (`REVERSE_PROXY_INTERCEPT_ERRORS=no`).
- Le défaut de `ALLOWED_METHODS` refuse `PUT` / `DELETE` (405 sur les decks).
- Avec le `BAD_BEHAVIOR` par défaut, les 401 d'une appli à la connexion expirée font bannir l'IP de toute la maison.
- ModSecurity peut refuser (403) un deck à cause du texte des cartes (« destroy », « select ») : exclure la règle pour ce service.
- Sans `X-Forwarded-Proto` lu (`TRUST_PROXY`), l'adresse de retour Discord part en `http://`.
- `containrrr/watchtower` est archivé et ne parle plus à Docker 29 : utiliser `nickfedor/watchtower`, dont l'API n'accepte que `POST` (405 en `GET`).
- Volume sur un dossier de l'hôte : `chown 1000:1000` (le serveur ne tourne pas en root).
- `/admin` par Discord : il faut les identifiants (mode développeur), pas les noms ; la permission « Administrateur » d'un rôle n'est pas lue (il faudrait un bot).
- Chaque fusion sur `main` publie une image : le serveur redémarre après chaque fusion (sans partie en cours).
- Une table sauvegardée par un autre `ENGINE_VERSION` n'est jamais relue (`tables/anciennes/`).
- Une partie commencée où plus personne n'est connecté retient la mise à jour jusqu'à son abandon (30 min).
- Scryfall : un numéro de collection spécial (« ★ ») cassait la requête groupée, et un lot refusé bloquait la tâche ; les cartes sont maintenant reprises une par une.
- Le serveur n'est joignable que depuis la France : une session Claude dans le cloud ne peut ni l'appeler ni lancer les scripts de vérification.
- `node:sqlite` affiche « experimental feature » : sans conséquence.

## Restes connus

Partie arrêtée par vote non gardée dans l'historique ; pas de choix « continuer sans lui » ; le pilote des bots voit leur main ; graine et identifiants sur 32 bits (force brute possible par un tricheur déterminé) ; `/admin` ne dit pas si une nouvelle version change le moteur ; pas d'annonce Discord des mises à jour du serveur ; téléchargement complet (sans différentiel) quand l'appli suit la version du serveur ; écrans des tables et du chargement non vérifiés sous Windows. Pistes (#23) : tournois, remontée des cartes non gérées.

## Mode spectateur

Un membre du groupe regarde une partie commencée avec `hello { spectator: true }` (boutons « 👁 Regarder » des tables en ligne et des membres « en partie »). Le filtrage est fait **côté serveur** (`GameHost.helloSpectator`) : la vue est celle d'un joueur inexistant (`SPECTATOR_ID`), donc seulement ce que tout le monde voit (jamais main, bibliothèque ni carte face cachée, ni leurs données). Le spectateur ne prend aucune place, ne reçoit ni salon ni decks, et toute commande autre que `ping` et `chat` est refusée ; il reçoit le chrono et la discussion, et peut y écrire (nom affiché « 👁 Nom », `fromId` = `SPECTATOR_ID`) ; les joueurs et les autres spectateurs reçoivent ses messages. Refusé avant le début de la partie, pour un membre déjà assis (il reprend sa place) et au-delà de 8 spectateurs par table. Un spectateur connecté garde la table ouverte (elle n'est ramassée qu'une fois tout le monde parti). Sans effet sur le jeu hors ligne ou par bots : seul `GameClient({ spectator: true })` l'utilise.

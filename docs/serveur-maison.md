# Serveur maison (Docker, derrière BunkerWeb)

Un seul conteneur réunit tout le jeu en ligne : le **serveur central** (connexion Discord, decks, historique, annonces Discord ; `packages/central`) et les **tables de jeu** (le même arbitre que l'hôte de l'appli), sur un seul port. Plan et décisions : `docs/etudes/parties-en-ligne.md` ; code : `packages/serveur`.

**État (2026-12-10)** : serveur, tables, bots pilotés par l'appli, traductions, écran des tables et mises à jour après les parties sont en service ; la migration depuis Cloudflare est faite et son outil (`npm run central -- migrer`) a été retiré du dépôt (historique git). L'appli propose ce serveur par défaut.

## Ce que fait le serveur

| Adresse | Rôle |
|---|---|
| `GET /sante` | État (version, moteur, tables ouvertes) ; sert à la vérification de Docker. Sans authentification. |
| `/api/…` | Serveur central (voir `docs/serveur-central.md`), y compris `/api/admin/…` pour `npm run central -- … --distant`. |
| `GET /api/tables`, `POST /api/tables` | Tables du groupe du joueur connecté (créateur, mode, joueurs et connexions, partie commencée ; rien de secret) ; ouverture d'une table, réservée aux membres d'un groupe (jeton d'appareil Discord), avec un message dans le salon du webhook `DISCORD_WEBHOOK_URL`. Une table par membre : s'il en a déjà une en cours, elle lui est rendue. Au plus `MAGIC_TRIMS_MAX_TABLES` tables (2 par défaut) : au-delà, réponse 503 « tables occupées ». |
| `GET /admin` | Page d'administration (lot 6), réservée à la clé `ADMIN_KEY` : version en ligne et dernière version publiée, tables en cours, boutons « Rechercher une mise à jour », « Mettre à jour après les parties », « Annuler l'attente », « Mettre à jour maintenant ». Voir « Mises à jour après les parties ». |
| `wss://…/tables/<id>` | Une table de jeu, en WebSocket compressé (`permessage-deflate` : ≈ 9 % du volume, mesure du lot 0). Le premier message de l'appli porte son jeton d'appareil : seul un membre du groupe de la table entre (sinon refus en 10 s au plus), assis sous son nom du groupe ; il retrouve sa place depuis n'importe quel appareil, le créateur est l'hôte. Les decks sont comparés à Scryfall (deck de l'hôte compris). Une partie finie est enregistrée dans l'historique du groupe et annoncée (`DISCORD_RESULTS_WEBHOOK_URL`). Un joueur déconnecté plus de 30 s pendant la partie ouvre un vote parmi les autres : attendre (nouveau vote 5 min plus tard) ou mettre fin à la partie (la table se ferme). |

Ce que le serveur ne fait pas (choix du user) : faire réfléchir les bots (depuis le lot 3, c'est l'appli du créateur de la table qui les fait jouer, avec seulement ce que le bot voit), ni couper une partie pour se mettre à jour (lot 6).

**Données** (dossier `/data`, à mettre sur un volume) : `central.sqlite` (avec ses fichiers `-wal` et `-shm`), `tables/<id>.json` (une table en cours, réécrite au plus toutes les 500 ms). Au redémarrage, les tables sont reprises et les joueurs se reconnectent à leur place. Une table sauvegardée par une autre version du moteur n'est jamais relue : elle part dans `tables/anciennes/`. Une table se ferme d'elle-même 1 minute après la fin de la partie quand tout le monde est parti, après 5 minutes de salon vide, ou après 30 minutes de partie sans personne de connecté (elle est alors perdue).

**Ressources** (lot 0) : 1 vCPU, limite mémoire 1 Go (≈ 60 Mo au repos, quelques Mo par table), quelques centaines de Mo de disque.

## Installation (pile Portainer)

1. **Application Discord** : celle du groupe existe déjà. Pour en créer une : <https://discord.com/developers/applications> → **New Application** (nom : Magic Trims), puis dans **OAuth2** noter le **Client ID** et cliquer **Reset Secret** pour le **Client Secret** (visible une seule fois). Dans **OAuth2 → Redirects**, déclarer `https://<ton-domaine>/api/auth/callback`, puis **Save Changes**.
2. **Clé d'administration** : `openssl rand -hex 32` (24 caractères au moins).
3. **Image** : `ghcr.io/rabhynoide/magic-trims-serveur:latest`, publiée par la CI à chaque fusion sur `main` (même numéro `0.1.<n>` que l'appli, aussi en étiquette). Le dépôt étant privé, l'image l'est aussi : dans Portainer, **Registries → Add registry → Custom**, adresse `ghcr.io`, nom d'utilisateur GitHub et un jeton GitHub (classic) avec le seul droit `read:packages`. Autre solution : rendre le paquet public dans GitHub (Packages → magic-trims-serveur → Package settings).
4. **Pile** (Portainer → Stacks → Add stack) :

```yaml
services:
  magic-trims:
    image: ghcr.io/rabhynoide/magic-trims-serveur:latest
    container_name: magic-trims
    restart: unless-stopped
    environment:
      DISCORD_CLIENT_ID: "123456789012345678"
      DISCORD_CLIENT_SECRET: "…"
      ADMIN_KEY: "…"                       # openssl rand -hex 32
      # Facultatifs : salons Discord prévenus (salles, résultats, decks partagés)
      # DISCORD_WEBHOOK_URL: "https://discord.com/api/webhooks/…"
      # DISCORD_RESULTS_WEBHOOK_URL: "https://discord.com/api/webhooks/…"
      # DISCORD_DECKS_WEBHOOK_URL: "https://discord.com/api/webhooks/…"
      # Bouton « Signaler un bug » de l'appli : webhook du forum des bugs (docs/discord-forum.md)
      # DISCORD_BUGS_WEBHOOK_URL: "https://discord.com/api/webhooks/…"
      # DISCORD_BUGS_TAG_IDS: "123456789012345678"   # étiquette(s) du forum, facultatif
      # MAGIC_TRIMS_MAX_TABLES: "2"
      # Mises à jour après les parties (lot 6) : le serveur appelle Watchtower, plus bas
      MAGIC_TRIMS_WATCHTOWER_URL: "http://watchtower:8080"
      MAGIC_TRIMS_WATCHTOWER_JETON: "…"    # openssl rand -hex 32, le même que WATCHTOWER_HTTP_API_TOKEN
      # MAGIC_TRIMS_REGISTRE_JETON: "ghp_…"  # seulement si le paquet de l'image est privé (jeton read:packages)
    labels:
      com.centurylinklabs.watchtower.enable: "true"   # seul conteneur que Watchtower a le droit de mettre à jour
    volumes:
      - magic-trims-data:/data
    ports:
      - "47475:47475"                      # seulement vers BunkerWeb : ne pas ouvrir ce port sur la box
    mem_limit: 1g
    cpus: 1

  # Watchtower (fork maintenu de containrrr/watchtower, archivé et incompatible avec Docker 29) :
  # il ne fait rien seul, il attend l'appel du serveur quand la dernière partie est finie.
  watchtower:
    image: nickfedor/watchtower:latest
    container_name: watchtower
    restart: unless-stopped
    command: --http-api-update --label-enable --cleanup
    environment:
      WATCHTOWER_HTTP_API_TOKEN: "…"       # le même que MAGIC_TRIMS_WATCHTOWER_JETON
      WATCHTOWER_TIMEOUT: "15s"            # temps laissé au serveur pour sauvegarder les tables à l'arrêt
      # Paquet de l'image privé : identifiants du registre (sinon inutile)
      # REPO_USER: "<utilisateur GitHub>"
      # REPO_PASS: "ghp_…"                 # jeton GitHub classic, droit read:packages
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
    # Pas de ports: : l'API de Watchtower ne doit jamais être joignable depuis internet.
    mem_limit: 128m

volumes:
  magic-trims-data:
```

Si BunkerWeb est sur le même hôte Docker, mieux vaut retirer `ports:` et mettre les deux conteneurs sur un même réseau Docker (BunkerWeb joint alors `http://magic-trims:47475`). Avec un dossier de l'hôte à la place du volume nommé, il doit appartenir à l'utilisateur 1000 (`chown 1000:1000 dossier`) : le serveur ne tourne pas en root.

5. **Vérifier** : `https://<ton-domaine>/sante` doit répondre `{"ok":true,…}` ; les journaux (Portainer → Containers → magic-trims → Logs) commencent par « Serveur Magic Trims démarré ». Un réglage manquant arrête le conteneur avec la liste de ce qui manque.
6. **Créer le groupe** (depuis le dépôt) : `npm run central -- nouveau-groupe "Les amis" --serveur-discord <ID> --distant https://<ton-domaine> --cle <ADMIN_KEY>`.

### Variables d'environnement

| Variable | Défaut | Rôle |
|---|---|---|
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | (obligatoires) | Application Discord. |
| `ADMIN_KEY` | (aucune : administration fermée) | Clé des commandes `npm run central -- … --cle`. 24 caractères au moins. |
| `DISCORD_WEBHOOK_URL`, `DISCORD_RESULTS_WEBHOOK_URL`, `DISCORD_DECKS_WEBHOOK_URL` | (aucun) | Annonces Discord (salles, résultats, decks partagés). |
| `DISCORD_BUGS_WEBHOOK_URL` | (aucun) | Webhook du forum Discord des bugs : le bouton « 🐞 Signaler un bug » de l'appli y ouvre un post (`docs/discord-forum.md`). Sans lui, le bouton répond que le serveur n'a pas de forum des bugs. |
| `DISCORD_BUGS_TAG_IDS` | (aucun) | Identifiants des étiquettes du forum à poser sur chaque post de bug, séparés par des virgules. |
| `MAGIC_TRIMS_MAX_TABLES` | `2` | Tables en même temps (1 à 10). |
| `MAGIC_TRIMS_LANGUES_CARTES` | `fr` | Langues dont le serveur cherche en tâche de fond les traductions de toutes les cartes (codes séparés par des virgules : `fr,de`). Les langues demandées par les applis du groupe s'y ajoutent d'elles-mêmes. |
| `MAGIC_TRIMS_TRADUCTIONS` | (actif) | `non` coupe la tâche de fond des traductions (le serveur garde alors seulement ce que les applis lui envoient). |
| `MAGIC_TRIMS_ADMIN_DISCORD_SERVEUR`, `MAGIC_TRIMS_ADMIN_DISCORD_ROLES` | (aucun) | Connexion à la page `/admin` par Discord : identifiant du serveur Discord et identifiants des rôles autorisés (séparés par des virgules). Voir « Page d'administration ». |
| `MAGIC_TRIMS_WATCHTOWER_URL`, `MAGIC_TRIMS_WATCHTOWER_JETON` | (aucun) | Watchtower (lot 6) : adresse dans le réseau Docker de la pile (`http://watchtower:8080`) et jeton de son API (`WATCHTOWER_HTTP_API_TOKEN`, 24 caractères au moins). Sans eux, le serveur signale seulement les nouvelles versions (page `/admin`). |
| `MAGIC_TRIMS_MAJ_AUTO` | `oui` | Une nouvelle version publiée met la mise à jour en attente toute seule (plus de nouvelle table, puis mise à jour après la dernière partie). `non` : seulement depuis la page `/admin`. |
| `MAGIC_TRIMS_MAJ_INTERVALLE` | `60` | Minutes entre deux recherches de version (première recherche 2 min après le démarrage). `0` : seulement depuis la page `/admin`. |
| `MAGIC_TRIMS_MAJ_RECHERCHE` | (active) | `non` coupe la recherche de version sur le registre. |
| `MAGIC_TRIMS_REGISTRE_JETON` | (aucun) | Jeton GitHub (classic, droit `read:packages`) pour lire les versions publiées si le paquet de l'image est privé. Inutile s'il est public (le 2026-12-10, il se lisait sans jeton). |
| `MAGIC_TRIMS_IMAGE` | `ghcr.io/rabhynoide/magic-trims-serveur` | Image surveillée, sans étiquette. |
| `MAGIC_TRIMS_PORT` | `47475` | Port HTTP et WebSocket dans le conteneur. |
| `MAGIC_TRIMS_DATA` | `/data` | Dossier des données. |
| `MAGIC_TRIMS_TRUST_PROXY` | `oui` dans l'image | Lit l'adresse du joueur (`X-Forwarded-For`) et le `https` (`X-Forwarded-Proto`, adresse de retour Discord) envoyés par BunkerWeb. Mettre `non` seulement si le port est ouvert directement sur internet, sans mandataire. |

## Réglages BunkerWeb

Réglages du service (interface web de BunkerWeb, ou variables préfixées par le nom du service en mode multisite, par exemple `magic.exemple.fr_REVERSE_PROXY_WS=yes`). Noms vérifiés sur la [documentation de BunkerWeb](https://docs.bunkerweb.io/latest/features/) le 2026-12-10.

| Réglage | Valeur | Pourquoi |
|---|---|---|
| `USE_REVERSE_PROXY` | `yes` | |
| `REVERSE_PROXY_URL` | `/` | Tout le domaine va au serveur (API et tables). |
| `REVERSE_PROXY_HOST` | `http://magic-trims:47475` (ou `http://<IP de la VM>:47475`) | |
| **`REVERSE_PROXY_WS`** | **`yes`** | Indispensable : sans lui, les tables (`wss://…/tables/…`) ne s'ouvrent pas. |
| **`REVERSE_PROXY_INTERCEPT_ERRORS`** | **`no`** | Indispensable : par défaut, BunkerWeb remplace les réponses d'erreur du serveur (401, 404, 409, 503…) par sa propre page HTML, et l'appli perd le message JSON (« connexion expirée », « tables occupées »). Les refus de BunkerWeb lui-même gardent sa page. |
| `REVERSE_PROXY_READ_TIMEOUT`, `REVERSE_PROXY_SEND_TIMEOUT` | `300s` | Valeur conseillée par BunkerWeb pour le WebSocket. Le serveur envoie un ping toutes les 15 s, donc une partie calme n'est pas coupée. |
| **`ALLOWED_METHODS`** | **`GET\|POST\|HEAD\|PUT\|DELETE`** | L'API des decks utilise `PUT` et `DELETE` ; le défaut de BunkerWeb les refuse (405). |
| `MAX_CLIENT_SIZE` | `10m` (défaut) ou plus | Le journal d'une partie envoyé à l'historique peut peser 8 Mo. |
| `USE_ANTIBOT` | `no` | L'appli ne peut pas résoudre un défi (captcha, cookie, JavaScript). |
| `LIMIT_REQ_URL` / `LIMIT_REQ_RATE` | `/` à `5r/s` au moins (défaut `2r/s`) | La synchronisation des decks au lancement de l'appli enchaîne plusieurs requêtes. Les messages d'une partie passent dans le WebSocket déjà ouvert : ils ne comptent pas (le serveur a sa propre limite par connexion : 60 messages/s, rafale de 200). |
| `LIMIT_CONN_MAX_HTTP1` | `20` (défaut `10`) | Une table garde une connexion ouverte par joueur ; des amis derrière la même box partagent une IP. |
| `BAD_BEHAVIOR_STATUS_CODES` | `400 405 444` (défaut `400 401 403 404 405 429 444`) | Une appli dont la connexion Discord a expiré reçoit des 401 à chaque synchronisation : avec le défaut, 10 réponses en une minute font bannir l'IP de toute la maison. Autre solution : garder la liste et monter `BAD_BEHAVIOR_THRESHOLD` (30 par exemple). |
| `USE_MODSECURITY` | `yes`, en surveillant les journaux | Les decks envoyés contiennent du texte de cartes (« destroy », « select », symboles…) : une règle OWASP peut répondre 403 à tort. En cas de refus inexpliqué d'un partage ou d'une synchronisation, chercher la règle dans les journaux de BunkerWeb et l'exclure pour ce service (ou passer à `no`). |
| `USE_GZIP` (ou `USE_BROTLI`) | `yes` (facultatif) | Compresse les réponses JSON de l'API (liste des decks, historique). |

**Compression des tables** : elle est négociée de bout en bout entre l'appli et le serveur (en-tête `Sec-WebSocket-Extensions: permessage-deflate`), que BunkerWeb laisse passer avec le WebSocket ; `USE_GZIP` ne la concerne pas. Pour vérifier : à chaque entrée à une table, le journal du serveur écrit « Connexion à une table … compression=true ».

## Sauvegardes et mises à jour

- **Sauvegarde** : le volume `/data` suffit (la sauvegarde de la VM ou du LXC par Proxmox le contient). Pour une copie à chaud cohérente de la base : `docker exec magic-trims node -e "new (require('node:sqlite').DatabaseSync)('/data/central.sqlite').exec(\"VACUUM INTO '/data/copie.sqlite'\")"`.
- **Mises à jour** : automatiques après les parties depuis le lot 6 (section suivante). Sans Watchtower, à la main : vérifier sur `/sante` que `"tables":0`, puis Portainer → la pile → **Update the stack** en cochant « Re-pull image and redeploy ». Un arrêt (`docker stop`) sauvegarde les tables en cours et ferme proprement la base ; elles reprennent au redémarrage si la version du moteur n'a pas changé.

## Mises à jour après les parties (lot 6)

**Mécanisme retenu : Watchtower, piloté par le serveur.** La CI publie l'image `0.1.<n>` (et `latest`) à chaque fusion. Le serveur lit toutes les heures la liste des versions sur GHCR. Quand une version plus récente que la sienne existe :

1. **« Mise à jour en attente »** : plus de nouvelle table (l'appli affiche « Le serveur se met à jour après les parties en cours »). Les parties en cours continuent, et un créateur retrouve sa table.
2. Dès qu'il n'y a **plus de partie en cours** (partie commencée et non finie, ou salon où des joueurs attendent ; un salon vide ne retient rien), le serveur appelle l'API de Watchtower (`POST /v1/update`). Plus personne n'entre à une table à partir de là.
3. Watchtower tire l'image, arrête le conteneur (`docker stop` : tables sauvegardées, base fermée) et le recrée avec les mêmes réglages. Le nouveau serveur démarre en moins d'une minute.

Si Watchtower échoue (injoignable, jeton faux, rien de nouveau à tirer), les tables se rouvrent et l'erreur s'affiche sur la page `/admin` ; la recherche suivante réessaie.

**Pourquoi Watchtower** plutôt que les autres solutions : le webhook de Portainer ne sert qu'aux services Swarm et aux piles déployées depuis un dépôt Git, et l'API de Portainer demanderait de donner au conteneur exposé sur internet une clé d'administration de tout Portainer. Monter `docker.sock` dans le serveur lui-même reviendrait à donner la machine à quiconque le pirate. Avec Watchtower, le serveur ne détient qu'un jeton qui sait faire une seule chose (mettre à jour les conteneurs étiquetés), et l'API de Watchtower reste dans le réseau Docker de la pile, sans port publié. En mode API, Watchtower ne fait rien de lui-même : c'est le serveur qui décide du moment. Le dépôt `containrrr/watchtower` est archivé et ne parle plus aux versions récentes de Docker (29 et plus) : on prend son fork maintenu `nickfedor/watchtower`, qui garde les mêmes réglages.

**À configurer dans Portainer** (une fois) :

1. Générer un jeton : `openssl rand -hex 32`.
2. Dans la pile, ajouter le service `watchtower` et, au service `magic-trims`, les variables `MAGIC_TRIMS_WATCHTOWER_URL`, `MAGIC_TRIMS_WATCHTOWER_JETON` et l'étiquette `com.centurylinklabs.watchtower.enable` (modèle complet dans « Installation » ci-dessus). Le même jeton va dans `WATCHTOWER_HTTP_API_TOKEN` et `MAGIC_TRIMS_WATCHTOWER_JETON`. Les deux services doivent être dans la même pile (même réseau Docker) pour que `http://watchtower:8080` réponde.
3. **Update the stack** en cochant « Re-pull image and redeploy » (dernière mise à jour faite à la main).
4. Paquet de l'image privé seulement : `REPO_USER` / `REPO_PASS` dans Watchtower et `MAGIC_TRIMS_REGISTRE_JETON` dans le serveur (jeton GitHub classic, droit `read:packages`). Le 2026-12-10, la liste des versions se lisait sans jeton.
5. Vérifier depuis un PC en France (ci-dessous).

**Page d'administration** : `https://<ton-domaine>/admin`, puis **Se connecter avec Discord** (comptes qui ont un rôle autorisé sur le serveur Discord choisi) ou la clé `ADMIN_KEY` (secours, et scripts).

Pour la connexion Discord (une fois) :
1. Dans Discord, **Paramètres utilisateur → Avancés → Mode développeur**. Puis clic droit sur l'icône du serveur Discord → **Copier l'identifiant du serveur**, et **Paramètres du serveur → Rôles** → clic droit sur le rôle (par exemple « Administrateur ») → **Copier l'identifiant du rôle**. Il faut les identifiants (des nombres), pas les noms.
2. Dans la pile, au service `magic-trims` : `MAGIC_TRIMS_ADMIN_DISCORD_SERVEUR: "<identifiant du serveur>"` et `MAGIC_TRIMS_ADMIN_DISCORD_ROLES: "<identifiant du rôle>"` (plusieurs rôles séparés par des virgules).
3. Dans l'application Discord (Developer Portal → OAuth2 → Redirects), **ajouter** `https://<ton-domaine>/admin/retour`, puis **Save Changes**.

Le rôle est vérifié à la connexion (même application Discord que l'appli, droits `identify` et `guilds.members.read`, aucun bot) ; la session dure 12 heures et se perd au redémarrage du serveur (se reconnecter : un clic). Le rôle est lu par son identifiant : la permission « Administrateur » d'un rôle n'est pas regardée (il faudrait un bot sur le serveur Discord). Un refus est écrit dans les journaux du serveur.

Elle montre la version en ligne, la dernière publiée, l'état de la mise à jour et les tables (groupe, créateur, joueurs, partie ou salon). Boutons : **Rechercher une mise à jour** ; **Mettre à jour après les parties** (sans attendre la recherche suivante, ou quand `MAGIC_TRIMS_MAJ_AUTO=non` ; si l'image est déjà la dernière, Watchtower ne fait rien et la page le signale au bout de 5 minutes) ; **Annuler l'attente** (rouvre les tables) ; **Mettre à jour maintenant** (coupe les parties en cours : elles sont sauvegardées et reprennent après le redémarrage, sauf si la nouvelle version change le moteur de règles, auquel cas elles sont perdues). La clé ne passe que dans un en-tête (jamais dans l'adresse) ; 10 essais faux depuis une adresse la bloquent 15 minutes. Avec BunkerWeb, on peut en plus réserver `/admin` à son réseau (liste blanche par adresse sur cette URL).

**Versions du moteur** : une appli dont la version des règles (`ENGINE_VERSION`) diffère de celle du serveur ne peut ni créer ni rejoindre de table. Le message dit qui doit se mettre à jour : l'appli (« mets l'appli à jour pour jouer en ligne ») ou le serveur (« il se met à jour après les parties en cours »). Comme la CI publie l'appli et l'image à la même fusion, l'écart dure le temps que la dernière partie se termine.

**Applis au niveau du serveur** : `GET /api/tables` donne aussi la version exacte du serveur (`0.1.<n>`, même numéro que l'appli). Une appli installée qui voit le serveur de son groupe propose cette release-là au lieu de la dernière publiée (bandeau « Le serveur du groupe est en version X : mets l'appli au même niveau pour jouer en ligne »), même si elle est plus ancienne que la sienne. Déjà au même niveau : aucun bandeau, même si une release plus récente existe ; elle sera proposée dès que le serveur l'aura installée. Rien ne se télécharge sans le clic du joueur. Sans serveur de tables (hors ligne) : dernière release, comme avant. Seule une différence de version des règles empêche de jouer ; une autre version de l'appli avec les mêmes règles peut toujours jouer.

**Vérifier** (Node 22 ou plus, sans `npm ci`) :

```bash
node scripts/serveur/verifier-mise-a-jour.mjs https://<ton-domaine> --cle <ADMIN_KEY>
# essai de bout en bout, quand le serveur a une version de retard : demande la mise à jour et attend le redémarrage
node scripts/serveur/verifier-mise-a-jour.mjs https://<ton-domaine> --cle <ADMIN_KEY> --mettre-a-jour
```

Le script vérifie la page `/admin` (servie par le serveur, pas une page de BunkerWeb), le refus d'une clé fausse, la configuration de Watchtower, la lecture du registre, puis (option) le redémarrage sur la nouvelle version. Essayé ici contre un serveur local avec un faux Watchtower qui arrête et relance le processus.

## Essai local sans Docker

```bash
DISCORD_CLIENT_ID=… DISCORD_CLIENT_SECRET=… MAGIC_TRIMS_DATA=./donnees-essai npm run serveur -w @magic-trims/serveur
# image : docker build -f packages/serveur/Dockerfile -t magic-trims-serveur .
```

## Vérifier l'entrée aux tables (lot 2)

Depuis un PC qui a accès au serveur (Node 22 ou plus), après une mise à jour de l'image :

```bash
node scripts/serveur/verifier-tables.mjs https://mtg.trimards-island.org
```

Le script se connecte avec Discord comme l'appli (il affiche un lien à ouvrir dans le navigateur), ouvre ta table (ou reprend celle déjà ouverte : un message part alors dans le salon des annonces), vérifie qu'une entrée sans jeton est refusée et qu'avec ton jeton tu es assis sous ton nom du groupe, puis retire du compte l'appareil « Vérification des tables » qu'il a créé. La table vide se ferme seule au bout de 5 minutes. Si l'entrée sans jeton n'est pas refusée, l'image n'est pas à jour.

## Vérifier la compression des tables (lot 4)

```bash
npm ci   # une fois, dans le dépôt
node scripts/serveur/verifier-compression.mjs https://mtg.trimards-island.org
```

Même connexion Discord que ci-dessus. Le script vérifie que `permessage-deflate` est négocié de bout en bout à travers BunkerWeb, qu'un client qui la refuse est accepté, et affiche les octets lus avec et sans compression au salon. Si l'extension n'est pas négociée, BunkerWeb retire sans doute `Sec-WebSocket-Extensions`.

## Vérifier les bots des tables (lot 3)

Le serveur ne fait pas réfléchir les bots : à chaque décision d'un bot, il envoie à l'appli du créateur de la table (ou, s'il est déconnecté, du premier joueur connecté) la partie telle que le bot la voit, sans les mains des autres joueurs ni l'ordre des bibliothèques, et applique le coup qu'elle renvoie (action par défaut du chrono si le coup est refusé ou n'arrive pas en 45 s). Depuis le dépôt, sur un PC qui a accès au serveur, après une mise à jour de l'image :

```bash
npx tsx scripts/serveur/verifier-bots.mts https://mtg.trimards-island.org
```

Le script se connecte avec Discord (lien à ouvrir dans le navigateur), ouvre ta table (ou reprend celle qui n'a pas commencé), s'y assied avec Blame Game, ajoute un bot « facile » avec Creative Energy (`--decks "Deck,Deck du bot"` pour en changer ; decks lus dans le bulk Oracle de Scryfall en cache, téléchargé au premier lancement), lance la partie, joue le rôle de ton appli pour 12 décisions du bot (`--coups`), vérifie que ce qui arrive pour le bot ne contient pas ta main et que ses coups sont acceptés, puis concède et retire l'appareil « Vérification des bots ». La partie n'entre pas dans l'historique (il y a un bot) et la table se ferme 1 minute plus tard. Si la santé annonce un protocole inférieur à 3, l'image n'est pas à jour.

## Traductions des cartes (lot 5)

Le serveur garde, dans `central.sqlite`, la traduction de chaque carte des decks préconstruits (liste livrée avec l'image), importés (comptes) et partagés (groupes). Une tâche de fond, active même sans partie, va chercher les manquantes chez Scryfall : une requête à la fois, au moins 600 ms entre deux (moins de 2 par seconde, comme l'exige `/cards/search`), `User-Agent: MagicTrimsServeur/<version>`, attente du `Retry-After` après un 429, attente croissante (30 s à 15 min) si Scryfall est injoignable. Elle reprend toute seule après un redémarrage. Première passe : quelques dizaines de minutes à une ou deux heures par langue (≈ 15 000 cartes pour tous les préconstruits). Avancement : lignes `Traductions en cours` dans `docker logs`, ou `GET /api/translations/etat?lang=fr` (jeton d'appareil). Une carte « sans version dans cette langue » est cherchée à nouveau après 30 jours.

Vérification depuis un PC avec accès (le serveur n'est joignable que depuis la France) : `curl -s -H "Authorization: Bearer <jeton>" "https://mtg.trimards-island.org/api/translations/etat?lang=fr"` renvoie `{ catalog, translated, none, pending }` ; `pending` doit descendre jusqu'à 0.

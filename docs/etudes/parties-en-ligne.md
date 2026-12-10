# Parties en ligne sur un serveur Magic Trims hébergé chez le user (étude, 2026-12-10)

Plan du chantier, décisions du user comprises. Lot 0 (mesure) fait le 2026-12-10 : voir « Mesure du lot 0 ». Lot 1 (serveur unique) fait le 2026-12-10 (PR 533) : voir « Lot 1 fait ». Lot 2 (tables et identité) fait le 2026-12-10 (PR 536) : voir « Lot 2 fait ». Lot 3 (bots pilotés par l'appli d'un joueur) fait le 2026-12-10 (PR 537) : voir « Lot 3 fait ». Le serveur central existant est décrit dans `docs/serveur-central.md`.

## Périmètre voulu par le user

| En ligne (serveur central) | État au 2026-12-10 |
|---|---|
| Connexion Discord | Fait (groupe = serveur Discord, rôle facultatif) |
| Import, stockage et partage des decks | Fait (`/api/my-decks`, `/api/decks`) |
| Hébergement des parties | Serveur et image Docker prêts (lot 1, `packages/serveur`), identité (lot 2), bots pilotés par l'appli du créateur (lot 3) ; écran de l'appli : lot 4 |
| Création de tables | Sur le serveur, réservée au groupe Discord (lot 2) ; écran dans l'appli au lot 4 |
| Webhooks Discord | Fait (salle, résultats, decks, mises à jour) |

| Hors ligne (appli) | État |
|---|---|
| Synchro des decks serveur ↔ client | Fait (la date la plus récente gagne, l'appli marche sans serveur) |
| Moteur en local : partie en réseau local, solo contre bots | Déjà le cas : le moteur est livré dans l'appli (`packages/host`). Rien à installer à part. |

| Développement | Décision |
|---|---|
| Campagnes de bots sur le PC du user | Inchangées (`scripts/bots/`, n'utilise que `core`) |
| Deux dépôts (client / serveur + moteur) ? | **Non, on garde le dépôt unique** : client, hôte local et serveur font tourner le même moteur et doivent avoir le même `ENGINE_VERSION`. Un seul dépôt = une PR change tout, une CI teste tout. Deux dépôts imposeraient de publier `core` en paquet et de synchroniser les versions à la main. Les paquets `core` / `host` / `app` / `central` séparent déjà le code. |

## Décisions du user (2026-12-10)

1. **Mises à jour pendant une partie** : ne jamais couper une partie en cours. Quand une nouvelle version est prête, le serveur **bloque la création de tables, attend la fin des parties en cours, puis se met à jour**. Une **petite page d'administration** permet aussi de lancer la mise à jour à la main. Voir lot 6.
2. **Offre d'hébergement** : comparer les offres gratuites et payantes (section suivante).
3. **Bots joués en local** : le serveur ne fait pas réfléchir les bots (trop de CPU). C'est l'appli d'un joueur qui les pilote.
4. **Joueur déconnecté** : les autres votent pour **attendre** ou **mettre fin à la partie**.
5. **Panne du serveur en pleine partie** : c'est une panne, la partie s'arrête. Pas de reprise en local.
6. **Tables réservées au groupe Discord** : pas d'invités extérieurs.
7. **Hébergement direct** : pas d'étape « relais » intermédiaire.
8. **Traductions centralisées** : le serveur garde les traductions de toutes les cartes des decks préconstruits, importés et partagés. Une tâche de fond va chercher les manquantes chez Scryfall en respectant ses quotas, même sans partie en cours. Au lancement d'une partie, un écran de chargement laisse les clients récupérer les traductions du serveur. Le serveur date chaque traduction pour que les clients ne récupèrent que les changements. Voir lot 5.

## Offres d’hébergement comparées

Chiffres relevés le 2026-12-10 sur la documentation de Cloudflare ([Workers](https://developers.cloudflare.com/workers/platform/limits/), [tarifs Workers](https://developers.cloudflare.com/workers/platform/pricing/), [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/limits/), [tarifs Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/)).

| | Cloudflare gratuit (actuel) | Cloudflare Workers Paid | Petit serveur loué (VPS) |
|---|---|---|---|
| Prix | 0 € | 5 $/mois (≈ 4,30 €), dépassements facturés, plafond de dépense réglable | ≈ 5 à 7 €/mois (ex. Hetzner CPX22 à 6,49 €) |
| Requêtes | 100 000/jour (20 messages WebSocket entrants = 1 requête) | 10 M/mois + 1 M/mois pour les Durable Objects | Illimitées |
| Temps actif des tables | 13 000 Go·s/jour ≈ 28 h de table en mémoire par jour | 400 000 Go·s/mois ≈ 870 h | Illimité |
| CPU par message | **Incertain : 10 ms** (limite des Workers gratuits, que la doc applique aussi aux Durable Objects) ou 30 s (tableau de la doc Durable Objects). **À mesurer au lot 0.** | 30 s, jusqu'à 5 min | Illimité |
| Tâches planifiées (Cron) | 5 par compte, 10 ms de CPU, 50 appels sortants par exécution | 1 000, 30 s, 10 000 appels sortants | Libre |
| Dépassement | La requête échoue jusqu’à minuit UTC (1 h ou 2 h à Paris) : la partie en cours se coupe | Facturé (ou refusé au plafond) | Sans objet |
| Code | Celui du serveur actuel | Identique, aucun changement | L'hôte Node actuel tourne tel quel, sans portage (le lot 1 devient inutile) |
| Entretien | Aucun | Aucun | Machine à tenir à jour (système, sécurité, sauvegardes), une deuxième infrastructure à côté de Cloudflare |

**Choix du user (2026-12-10) : tout sur son serveur, plus de Cloudflare.** Il a un serveur Proxmox (VM, LXC ou Docker via Portainer), déjà sauvegardé, un nom de domaine et BunkerWeb en frontal, qui gère les certificats. Il accepte que tout le jeu en ligne s'arrête si la maison est coupée. Architecture retenue :

- **Un seul serveur Magic Trims, dans un conteneur Docker chez le user** : le serveur central actuel (`packages/central`, déjà exécutable sous Node : `server.ts` + SQLite) et les tables (`packages/host` en mode serveur, **2 tables au plus**), dans le même processus et la même image. Il couvre les comptes Discord, les decks, l'historique, les annonces Discord, les traductions et leur tâche de fond, et les parties. Un seul sous-domaine derrière BunkerWeb (`https://` pour l'API, `wss://` pour les tables).
- **Cloudflare abandonné à la bascule** : les decks, groupes et historique y sont migrés (lot 7), puis le Worker est arrêté.
- **Ressources** (confirmées par la mesure du lot 0, section suivante) : **1 vCPU, 1 Go de mémoire** (limite Docker 1 Go, 512 Mo suffisent en pratique), 10 Go de disque. Le débit montant de la maison compte plus que le CPU : activer la compression WebSocket au lot 1.
- **BunkerWeb** : activer le WebSocket sur le service (`REVERSE_PROXY_WS=yes`) et vérifier que ses limites de débit (`limit_req`) et le blocage des comportements suspects ne coupent pas une partie (rafales de messages, reconnexions).
- **Panne** : si le serveur de la maison ou sa connexion tombe, tout le jeu en ligne s'arrête (tables, partage et synchro des decks, historique). Risque accepté par le user. Le hors ligne n'est pas touché, et les decks restent sur chaque PC.
- **Avantages** : gratuit, aucune limite de CPU ni de requêtes, une seule image et une seule mise à jour (versions jamais désalignées), identité Discord vérifiée sur place, données chez le user. **Inconvénients** : dépend du courant et de la connexion de la maison.

## Mesure du lot 0 (2026-12-10)

Script : `node --expose-gc --import tsx scripts/bots/mesure-serveur.mts [--decks "a,b,c,d"] [--parties 8] [--graine 1] [--bot simple] [--json fichier]`. Des bots jouent des parties (hors mesure : en ligne, ce sont les applis qui font réfléchir les bots), puis chaque partie est rejouée action par action en mesurant ce que fait le serveur pour une action reçue, comme `GameHost.action` : `applyAction`, une vue par joueur (`viewFor`, couches calculées une fois, cartes déjà envoyées retirées, journal limité à 150 lignes), mise en JSON des vues, et sauvegarde de l'état (`JSON.stringify` à chaque action, alors que l'hôte regroupe les sauvegardes toutes les 500 ms : majorant).

Machine de mesure : conteneur cloud, Intel Xeon 2,1 GHz, Node 22, moteur 24, bots « simple ». Decks Blame Game, Creative Energy, Timey, Landing (+ Federation à 5).

| Par action reçue (ms) | 4 joueurs, 8 parties, 5 741 actions | 5 joueurs, 4 parties, 4 421 actions |
|---|---|---|
| `applyAction` (moyenne / p99 / max) | 3,5 / 21 / 244 | 4,3 / 25 / 79 |
| Vues des joueurs | 4,0 / 9 / 19 | 6,7 / 14 / 35 |
| JSON des vues | 1,3 / 2,4 / 5,6 | 2,2 / 4,0 / 6,6 |
| Sauvegarde de l'état | 1,6 / 2,7 / 6,4 | 2,2 / 3,7 / 7,0 |
| **Total** (moyenne / médiane / p95 / p99 / max) | **10 / 9 / 19 / 31 / 254** | **15 / 14 / 28 / 42 / 100** |
| Par partie | 600 à 960 actions, **5 à 11 s de CPU** | 1 000 à 1 240 actions, **14 à 22 s de CPU** |
| Envoyé aux joueurs, sans compression | 180 à 320 Mo par partie (82 Ko par joueur et par action) | 490 à 630 Mo par partie (100 Ko) |
| Avec `permessage-deflate` | ≈ 9 % de la taille, + 2,3 ms de CPU par action | ≈ 8 %, + 3,7 ms |
| État sauvegardé | 480 Ko (max 610 Ko) | 600 Ko (max 720 Ko) |

Les plus lents sont des `nextStep` (combat, déclencheurs en série : jusqu'à 250 ms une fois sur 10 000), puis `castSpell`, `declareAttackers`, `declareBlockers` (15 à 24 ms en moyenne). Mémoire : socle du processus (Node + tsx + moteur chargé) ≈ 100 Mo de RSS dont 21 Mo de tas ; **une table en cours retient moins de 3 Mo de tas** (pic échantillonné), les decks résolus moins de 1 Mo.

**Dimensionnement retenu** :

- **CPU** : une partie de 4 joueurs coûte ≈ 10 s de CPU pour une à deux heures de jeu, soit moins de 1 % d'un cœur ; 2 tables à 5 joueurs restent sous 2 %. Node n'utilise qu'un fil pour le moteur : un 2ᵉ vCPU ne sert qu'au ramasse-miettes, au système et à SQLite. **1 vCPU suffit** ; le pire cas mesuré (une action de 250 ms) fige l'autre table un quart de seconde, sans gêne au tour par tour. Les bots (5 à 9 s par partie en plus, et beaucoup plus pour les bots « evalue » ou « recherche ») restent sur les applis, comme décidé.
- **Mémoire** : ≈ 100 Mo pour le processus, quelques Mo par table, plus le serveur central (SQLite, quelques dizaines de Mo). **Limite Docker de 1 Go**, avec beaucoup de marge (512 Mo suffiraient).
- **Réseau, le vrai point à traiter** : chaque action renvoie la vue complète à chaque joueur. Sans compression, une partie de 4 joueurs envoie 200 à 300 Mo, avec des rafales de plusieurs Mbit/s quand les priorités passent vite, ce qui pèse sur le débit montant d'une connexion domestique. Le serveur WebSocket de l'hôte (`packages/host/src/server.ts`) n'active pas `perMessageDeflate` : **au lot 1, l'activer** (≈ 9 % de la taille, ≈ 25 Mo par partie, pour 2 à 4 ms de CPU par action), et vérifier que BunkerWeb laisse passer l'extension `Sec-WebSocket-Extensions`. Plus tard, si besoin : n'envoyer que les changements de la vue (diff) plutôt que la vue entière.
- **Cloudflare gratuit** (pour mémoire) : la moyenne de 10 ms par action atteint déjà la limite de 10 ms de CPU, ce qui confirme l'abandon.

Limites de la mesure : bots « simple » (des humains font autant d'actions, mais les choix diffèrent), quatre decks seulement, CPU cloud partagé (un cœur de serveur maison récent est en général plus rapide), et `tsx` gonfle un peu le socle mémoire par rapport à du JavaScript compilé.

## Lot 1 fait (2026-12-10, PR 533)

- **`packages/serveur`** : un processus Node, un port (47475). `GET /sante`, `GET|POST /api/tables` (membre d'un groupe, jeton d'appareil ; 503 au-delà de `MAGIC_TRIMS_MAX_TABLES`, 2 par défaut ; la clé d'hôte n'est rendue qu'au créateur), le reste de `/api/…` au gestionnaire de `packages/central` (`serveCentral`, même code que Cloudflare), WebSocket `/tables/<id>` (16 caractères hexadécimaux) branché sur un `GameHost` par table (`TableManager`, `tables.ts`).
- **Partagé avec l'hôte de l'appli** (`packages/host/src/sockets.ts`) : `attachSocket` (limite de débit, envoi, déconnexion), `startHeartbeat`, `WS_SERVER_OPTIONS` avec `permessage-deflate` sans contexte gardé (comme la mesure du lot 0). L'hôte local compresse donc aussi. `GameHostOptions.allowBots = false` sur le serveur (« Les bots ne sont pas encore disponibles sur les tables en ligne »).
- **Volume `/data`** : `central.sqlite` (WAL, `synchronous = NORMAL`, `busy_timeout`), `tables/<id>.json` = `{ engineVersion, id, groupId, creatorId, createdAt, snapshot }` (sauvegarde regroupée toutes les 500 ms, `debouncedSaver` rendu générique). Au démarrage : tables reprises ; autre `ENGINE_VERSION` ou fichier illisible → `tables/anciennes/`. Nettoyage (à chaque minute et à chaque création) : partie finie + personne depuis 5 min, salon vide 30 min, partie sans personne 12 h.
- **Arrêt propre** (SIGTERM/SIGINT, 8 s au plus) : connexions fermées (1001), sauvegardes écrites, base fermée ; erreur imprévue → sauvegarde puis sortie, Docker relance. Journaux d'une ligne sur la sortie standard (sans jeton), lectures `GET` réussies non journalisées.
- **Derrière BunkerWeb** (`MAGIC_TRIMS_TRUST_PROXY=oui` dans l'image) : IP lue dans `X-Forwarded-For`, schéma dans `X-Forwarded-Proto` (sinon l'adresse de retour Discord était en `http://`).
- **Image** : `packages/serveur/Dockerfile` (node:24-alpine, un seul fichier `serveur.mjs` construit par esbuild, `build.mjs` ; utilisateur `node`, `HEALTHCHECK` sur `/sante`), ≈ 65 Mo, ≈ 60 Mo de mémoire au repos. CI : job `image-serveur` de `build.yml` (construit et essaie l'image sur une PR qui touche `packages/serveur/`, publie `0.1.<n>` et `latest` sur GHCR sur `main`). Node 24 : `node:sqlite` y est en « release candidate » (avertissement masqué).
- **Doc d'installation** : `docs/serveur-maison.md` (pile Portainer, variables, réglages BunkerWeb : `REVERSE_PROXY_WS`, `ALLOWED_METHODS` avec `PUT|DELETE`, `BAD_BEHAVIOR_STATUS_CODES` sans 401/403/404, `LIMIT_REQ_RATE`, `LIMIT_CONN_MAX_HTTP1`, `USE_ANTIBOT=no`, ModSecurity à surveiller).
- **Restes pour les lots suivants** : entrée à une table sans vérification d'identité (l'identifiant de 64 bits fait office de secret ; lot 2 : jeton Discord à l'entrée, `cardVerifier`, vote en cas de déconnexion, résultat dans l'historique via `onGameOver`) ; tables non listées dans l'appli (lot 4) ; une partie finie ne repart pas à la même table (la table se ferme).

## Lot 2 fait (2026-12-10, PR 536)

- **Entrée vérifiée** (`packages/serveur/src/serveur.ts`, `admit`) : le premier message WebSocket doit être le `hello` avec `auth` = jeton d'appareil du groupe (champ facultatif du protocole, ignoré par l'hôte de l'appli : pas de changement de `PROTOCOL_VERSION`). Jeton vérifié dans la base (même processus), groupe de la table exigé (4001 « reconnecte-toi avec Discord », 4003 « autre groupe », 10 s pour se présenter). Le jeton est retiré avant de passer le `hello` à la table. Pas de jeton dans l'URL (journaux de BunkerWeb).
- **Identité à la table** (`GameHost.connect(connId, send, identity)`, `HostedPlayer.account`) : la place suit le membre (nom du groupe imposé, reprise depuis tout appareil sans jeton de table ; le jeton d'un autre membre ne donne rien). `hostAccount` : le créateur est l'hôte (plus besoin de la clé d'hôte, qui n'est plus rendue par `POST /api/tables`). Un membre retiré du salon ne revient pas (en mémoire seulement). `verifyHostDeck` : sur le serveur, le deck de l'hôte est vérifié aussi.
- **Tables** : une par membre (`POST` rend celle en cours, `existing`), webhook `announceTable` à l'ouverture, `GET /api/tables` détaillé (`creatorName`, joueurs et connexions, mode, `mine`, `seated`), `creatorName` gardé dans la sauvegarde. Client : `CentralClient.listTables/createTable`, `tableSocketUrl`, `GameClient` option `auth`, `session.joinOnlineTable(id)` dans l'appli (sans écran : lot 4).
- **Vote** (`GameHostOptions.disconnectVote`, actif seulement sur le serveur) : un joueur encore en jeu déconnecté 30 s ouvre un vote parmi les joueurs connectés encore en jeu (ou tous les connectés s'il n'en reste pas). Majorité : « terminer » à plus de la moitié, « attendre » à la moitié (égalité = attendre) ; après « attendre », nouveau vote 5 min plus tard ; un retour annule le vote ; un joueur qui a perdu n'est pas attendu. « Terminer » : plus rien n'est accepté, chacun reçoit « Partie arrêtée par vote : X ne revenait pas. », la table est fermée (non enregistrée dans l'historique). Messages `vote` (client et serveur), bandeau `VoteBanner` en partie. Vote non sauvegardé : après un redémarrage, le délai de grâce repart.
- **Cartes et historique** : `createCardVerifier` (Scryfall, `main.ts`) sur chaque deck ; `onGameOver` → `store.saveGame` (au nom du créateur, journal `packGameLog`) + `announceGame`. La limite de débit (`RateLimiter`) était déjà branchée au lot 1.
- **Vérification chez le user** : `scripts/serveur/verifier-tables.mjs` (connexion Discord par lien, ouverture, refus sans jeton, entrée avec jeton, retrait de l'appareil de vérification ; essayé contre un serveur local).
- **Restes** : écran des tables dans l'appli (lot 4) ; partie arrêtée par vote non gardée dans l'historique (un résumé « interrompue » demanderait un champ de plus dans `GameSummary`) ; pas de choix « continuer sans lui » (faire concéder l'absent) : non demandé ; le message de `createCardVerifier` dit « chez l'hôte » quand Scryfall est injoignable depuis le serveur.

## Lot 3 fait (2026-12-10, PR 537)

- **État vu par le bot** (`packages/core/src/ia/etat-du-bot.ts`, `botStateFor(g, botId, seed)`) : un `GameState` sur lequel `chooseBotAction` / `chooseLevelAction` tournent tels quels, construit depuis l'état complet en retirant ce que `viewFor` cache au bot. Carte qu'il ne voit pas (`canSee`, plus le joueur dont il contrôle le tour, 722, et les cartes que son propre remplacement lui fait regarder) → « carte cachée » sans données (`HIDDEN_CARD_ID`, aucun type : injouable), avec seulement les champs publics (zone, engagée, marqueurs, blessures, face cachée, liens d'exil…). Dans les zones cachées ordonnées (bibliothèques, plans, machinations), nouvel identifiant tiré à chaque envoi et remplacé partout dans l'état (déclencheurs, choix, effets) ; la correspondance (`aliases`) reste sur le serveur et `restoreBotAction` traduit un coup qui en mentionnerait une. Données des cartes réduites à celles que l'état mentionne encore ; choix secrets d'un autre joueur retirés (comme `viewFor`) ; graine du hasard neuve ; journal raccourci à 20 lignes. ≈ 2 ms et ≈ 110 Ko de JSON par envoi au tour 21 à 3 joueurs (la vue d'un joueur : ≈ 2 ms, 130 Ko), ≈ 9 % après compression.
- **Serveur** (`GameHostOptions.remoteBots`, remplace `allowBots: false`) : chaque fois que la partie attend un bot (`timeoutAction` non nul, après le délai habituel de 800 ms), message `botTurn { botId, level, version, state }` au pilote = le créateur de la table s'il est connecté, sinon le premier joueur connecté (une déconnexion ou un retour du créateur renvoie la demande au nouveau pilote ; le vote du lot 2 reste pour le joueur absent). Réponse `botAction { botId, version, action | null }` acceptée seulement du pilote à qui la demande est partie et pour la version demandée (sinon ignorée sans message). Coup refusé, illisible, `null`, ou rien en 45 s (`replyMs`) → action par défaut du chrono (`timeoutAction`), avec une ligne au journal sauf pour `null` ; si même celle-ci est refusée, on attend que la partie change. Le serveur ne réfléchit jamais pour un bot. `pilotId` dans le salon pour chaque bot. Partie finie avec un bot : table finie (`onBotGame`), jamais dans l'historique. `PROTOCOL_VERSION` 3.
- **Appli** : `GameClient` émet `botTurn` et envoie `sendBotAction` ; `session.ts` fait réfléchir le bot sur les threads de l'appli (`bots:think` → `createBotPool().think`, comme une partie hébergée, niveaux compris) et n'envoie le coup que si aucune demande plus récente n'est arrivée pour ce bot. Badge « joué par ton appli » / « joué par l'appli de X » dans le salon.
- **Campagnes de bots** inchangées : `chooseBotAction`, la simulation et l'hôte de l'appli ne passent pas par `botStateFor` (le bot local garde l'état complet). `ENGINE_VERSION` inchangé (aucune règle ni aucun choix du bot local ne change).
- **Vérification** : tests `core/test/etat-du-bot.test.ts` (aucune carte cachée ni identifiant de bibliothèque dans l'état envoyé, à chaque décision d'une partie ; parties entières du bot simple et un bot « moyen » sur ce seul état, sans coup refusé là où l'état complet passe), `host/test/game-host.test.ts` (pilote, réponses ignorées, changement de pilote, repli, partie jouée par le pilote), `serveur/test/serveur.test.ts` (de bout en bout sur WebSocket). Chez le user : `npx tsx scripts/serveur/verifier-bots.mts https://…` (essayé contre un serveur local, vérification Scryfall réelle comprise). Outils communs des scripts de vérification : `scripts/serveur/commun.mjs`.
- **Restes** : le pilote voit la main du bot (accepté) ; les bots « moyen » et plus simulent avec des cartes cachées sans texte chez les adversaires (un peu moins forts en ligne qu'en local) ; les identifiants de cartes et la graine tiennent sur 32 bits et les identifiants visibles dérivent de la graine (vrai aussi pour `viewFor`) : un tricheur déterminé pourrait retrouver la graine de départ par force brute, à durcir à part (graine plus longue ou identifiants tirés hors du hasard de la partie) ; un choix « nomme une carte » (Demonic Consultation) liste les noms de toutes les cartes de la partie, cachées comprises (déjà le cas dans `viewFor`) ; bots hors du chrono de la table (le délai de 45 s le remplace) ; écran des tables dans l'appli : lot 4.

## Lot 5 fait (2026-12-10)

- **Base** (`packages/central/src/traductions.ts`, créée avec le reste du schéma, sans changer `SCHEMA_VERSION`) : `translations (lang, card_id, data, updated_at, checked_at)` et `card_catalog (card_id, oracle_id, set_code, collector_number, source, added_at)`. **Clé = identifiant d'impression Scryfall** (comme le cache des applis), pas l'`oracleId` prévu à l'étude : une traduction dépend de l'impression. `updated_at` ne change que si les données changent et est strictement croissant (curseur de pagination sûr) ; `checked_at` sert à revérifier les « aucune traduction » après 30 jours.
- **API** (`handler.ts`, groupe seulement) : `GET /api/translations?lang&depuis` (pages de 500, `since` / `more` / `remaining`), `GET /api/translations/etat`, `PUT /api/translations` (50 cartes ; `cleanTranslations` de `core`). Une traduction d'appli complète seulement ce qui manque ; la recherche du serveur auprès de Scryfall fait foi. Un `GET` retient la langue demandée (vraie langue de carte) pour la tâche de fond.
- **Tâche de fond** (`packages/serveur/src/traductions.ts`) : cartes des decks partagés et importés (modifiés depuis le dernier passage) → catalogue ; préconstruits (`precons.json` inclus dans l'image par esbuild, un deck par étape, position gardée dans `meta` : reprise après redémarrage, nouvelle liste = nouveau passage) → catalogue ; puis recherche des traductions manquantes par lots de 15 (`ScryfallClient.localize`), `fr` par défaut (`MAGIC_TRIMS_LANGUES_CARTES`). Quotas : 600 ms entre deux requêtes, `User-Agent`, `Retry-After` (déjà dans `ScryfallClient`), attente croissante après échec.
- **Appli** : `central:syncTranslations` (pages écrites dans le cache de traductions du PC, date gardée par serveur et par langue dans `traductions-serveur.json`) et `central:uploadTranslations`. Au lancement d'une partie (`session.join`) : récupération des changements, 10 s d'attente au plus (suite en arrière-plan), sautée si faite depuis moins de 10 min, sans serveur ou en anglais. « Traduire mes decks » récupère d'abord ce que le serveur a. Les traductions trouvées chez Scryfall sont envoyées au serveur. Le partage via l'hôte (PR 530) et le cache local restent : réseau local et hors ligne inchangés.
- **Restes** : écran de chargement dédié (barre de progression avec `/etat`) = lot 4 ; première synchronisation volumineuse (≈ 15 000 cartes, plusieurs Mo) ; si la base du serveur est recréée, une appli garde sa date et peut manquer des traductions anciennes (vider `traductions-serveur.json` ou « Traduire mes decks »).

## Lots proposés (une PR chacun)

| Lot | Contenu | Modèle conseillé |
|---|---|---|
| **0. Mesure** (fait, 2026-12-10) | Rejouer une partie enregistrée et mesurer le CPU et la mémoire de chaque action (`applyAction` + vues des joueurs) dans Node, pour confirmer le dimensionnement du conteneur. | Sonnet |
| **1. Serveur unique** (fait, 2026-12-10, PR 533) | Serveur Node regroupant `packages/central` (renforcé : il n'était qu'un serveur d'essai, avec le SQLite de Node marqué expérimental ; base sur un volume, journaux, arrêt propre) et le mode serveur de `packages/host` (sans Electron ni UPnP, plusieurs tables, 2 au plus, réglable). Image Docker (`Dockerfile`, image publiée par la CI sur GHCR), configuration par variables d'environnement (port, nombre de tables, identifiants Discord, clé d'administration, webhooks), état des tables sauvegardé sur le volume, reconnexion. L'hôte local de l'appli (réseau local, solo) reste identique. | Opus |
| **2. Tables et identité** (fait, 2026-12-10, PR 536) | Création de table et entrée réservées aux membres du groupe, vérifiées directement avec le jeton Discord de l'appli (même processus). Tables listées dans l'appli à la place de `/api/rooms`, webhook Discord à l'ouverture. Vote « attendre / mettre fin » quand un joueur se déconnecte. Vérification des cartes (`cardVerifier`) et limite de débit (`rate-limit.ts`) reprises de l'hôte. Résultat et journal enregistrés directement dans l'historique du groupe. | Opus |
| **3. Bots pilotés par un joueur** (fait, 2026-12-10, PR 537) | Les sièges de bots sont confiés à l'appli du créateur de la table. Elle reçoit **la vue du bot seulement** (jamais l'état complet : sinon elle verrait les mains de tout le monde), réfléchit en local et envoie les actions du bot. Le serveur vérifie que seul ce joueur joue pour ce bot. Si son appli se déconnecte, on passe au vote du lot 2. À vérifier : `chooseBotAction` (`core/src/bot.ts`) prend aujourd'hui un `GameState` complet. Il faut qu'il joue à partir de la vue du joueur (déjà exigé par `docs/etudes/bots.md`). | Opus |
| **4. Appli** | Jouer → « Créer une table en ligne » / liste des tables du groupe / Rejoindre (à la place du code de connexion pour le jeu en ligne). Le jeu par code et le réseau local restent pour le hors ligne. Écran de chargement des traductions au lancement. | Sonnet |
| **5. Traductions sur le serveur** (fait, 2026-12-10) | Table `translations (lang, oracleId, données, modifiéLe)`. `GET /api/translations?lang=fr&depuis=<date>` ne renvoie que les changements. Les applis envoient les traductions qu'elles trouvent (membres du groupe seulement). Une tâche de fond liste les cartes des decks importés, partagés et préconstruits (liste des préconstruits envoyée au déploiement) et va chercher les manquantes chez Scryfall en respectant ses quotas (`/cards/search` : 2 requêtes/s, en-têtes `User-Agent` et `Accept` obligatoires, voir [limites Scryfall](https://scryfall.com/docs/api/rate-limits)). Remplace, pour le jeu en ligne, le partage via l'hôte (PR #530), qui reste pour le réseau local. Peut être écrit dans `packages/central` avant la bascule (il marchera sur Cloudflare puis sous Node), mais la tâche de fond n'a de sens qu'une fois sous Node (sur Cloudflare gratuit, une exécution planifiée n'a que 10 ms de CPU) : **à faire après le lot 1**. | Sonnet |
| **6. Versions et mises à jour** | La CI publie l'image Docker de chaque version. Le serveur voit qu'une nouvelle version existe et passe en « mise à jour en attente » : plus de nouvelle table, puis redémarrage sur la nouvelle image quand la dernière partie se termine (par exemple Watchtower déclenché par le serveur, ou l'API de Portainer). Page d'administration servie par le serveur (accès réservé au user : compte Discord désigné ou clé d'administration) : version en ligne et version disponible, tables en cours, boutons « Mettre à jour maintenant » et « Attendre la fin des parties ». Les applis dont le `ENGINE_VERSION` diffère de celui du serveur ne peuvent ni créer ni rejoindre de table, avec un message clair (« le serveur se met à jour après les parties en cours »). Touche `.github/workflows/` : nécessaire ici. | Opus |
| **7. Bascule** | Export des données Cloudflare (groupes, joueurs, decks privés et partagés, historique) par la commande d'administration `npm run central`, import dans la base du serveur maison. Nouvelle adresse de retour dans l'application Discord, adresse du serveur changée dans l'appli. Les appareils devront se reconnecter (jetons à recréer). Arrêt du Worker. Mise à jour de `docs/serveur-central.md`. À faire une fois les lots 1, 2 et 6 en place. | Sonnet |

Ordre conseillé : **0** (fait), puis **1** (serveur unique) → **5** (traductions) → 2 → 3 → 4 → 6, et **7** (bascule) pour la mise en service.

## Points d'attention

- **Mise à jour du serveur = redémarrage des tables** : d'où l'attente de la fin des parties (lot 6). Un état de partie sauvegardé par une version du moteur ne doit pas être relu par une autre.
- **Anti-triche** : en ligne, plus personne n'a l'état complet de la partie (aujourd'hui l'appli de l'hôte l'a en mémoire). Le lot 3 doit préserver ce gain : pas d'état complet envoyé à l'appli qui pilote les bots.
- **Latence** : celle de la connexion de la maison, quelques dizaines de ms. Invisible pour un jeu au tour par tour.
- **Hors ligne** : rien ne change. Le jeu par code, le réseau local et le solo contre bots restent hébergés par l'appli.

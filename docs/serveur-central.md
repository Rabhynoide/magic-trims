# Serveur central (facultatif)

> **Hébergement** : depuis la bascule (lot 7, 2026-12-10), ce serveur central tourne dans le serveur maison en Docker (`docs/serveur-maison.md`), plus sur Cloudflare. Le texte ci-dessous garde certains choix de l'époque Cloudflare.

Le serveur central sert à **partager des decks entre amis d'un même groupe** et à garder l'**historique des parties** du groupe. Il est entièrement facultatif : sans lui (ou s'il est injoignable), l'appli fonctionne exactement comme avant. Les parties, elles, restent hébergées par un joueur depuis l'appli.

## Choix faits

| Sujet | Choix | Pourquoi |
|---|---|---|
| Hébergement | **Serveur maison en Docker** (avant le 2026-12-10 : Cloudflare Workers, abandonné) | Tables de jeu et centre dans un seul conteneur, sans limite de CPU ni de requêtes. |
| Données | SQLite (`node:sqlite`, volume `/data`) | Pas de base à créer ni à payer ; les données restent chez toi. |
| Comptes | **Connexion Discord seule** (OAuth2) ; le groupe est un **serveur Discord** (membre, ou rôle précis) ; une session par appareil | Rien à retenir, plusieurs PC, accès retiré en quittant le serveur Discord. Aucun code de groupe, aucun pseudo + mot de passe : le serveur refuse de fonctionner sans application Discord. |
| Code | `packages/central` : la logique (`handler.ts`, `store.ts`) n'utilise que des API web standard | Le même code tourne dans le serveur maison, l'essai local et les tests (il tournait aussi sur Cloudflare). |

**Limites de l'offre gratuite** : 100 000 requêtes par jour, très au-delà de l'usage d'un groupe d'amis (chaque ouverture de l'onglet Communauté ou partage = 1 requête). En cas de dépassement, les requêtes échouent jusqu'au lendemain ; rien n'est jamais facturé.

### Connexion Discord (compte, groupe, appareils)

- **Flux** : « Se connecter avec Discord » ouvre le navigateur sur la page d'autorisation Discord. Discord renvoie vers `/api/auth/callback` du serveur central, qui échange le code (le secret de l'application ne quitte jamais Cloudflare), lit l'identité et les serveurs du compte, puis l'appli récupère le résultat en interrogeant `/api/auth/poll` avec un secret qu'elle seule connaît. Aucun port local n'est ouvert.
- **Groupe = serveur Discord** : un groupe est relié à un serveur Discord (et, en option, à un rôle). Ses membres le rejoignent sans code ; le surnom du serveur est proposé comme nom de joueur la première fois. Quitter le serveur Discord (ou perdre le rôle) empêche de se reconnecter ; les jetons déjà en place restent valables jusqu'à ce que l'appareil soit déconnecté.
- **Joueur** : un compte Discord = un joueur par groupe (ses decks et parties lui restent rattachés). Le nom est choisi à la première connexion et doit être unique dans le groupe.
- **Appareils** : chaque connexion crée sa propre session ; se connecter depuis un autre PC ne déconnecte pas le premier. L'appli n'affiche plus la liste des appareils (choix du user, 2026-12-10) ; l'API `/api/devices` reste disponible.
- **Sans Discord configuré** : le serveur répond 503 à tout (variables `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` absentes). Il n'y a plus d'ancien mode.

### Sécurité

- Les jetons des appareils sont gardés par l'appli ; le serveur n'en stocke que l'empreinte (SHA-256).
- Seul le joueur qui a partagé un deck peut le modifier ou le retirer. Les groupes ne voient pas les decks des autres groupes.
- Les groupes se créent avec une **clé d'administration** que toi seul connais (variable `ADMIN_KEY` du conteneur).
- BunkerWeb (frontal du serveur maison) sert tout en HTTPS.

## Mise en ligne

Le serveur central tourne dans le **serveur maison** (conteneur Docker, `docs/serveur-maison.md`), qui porte aussi les tables de jeu. Création de l'application Discord, variables, adresse de retour et premier groupe : voir ce document. Les commandes `npm run central -- groupes`, `nouveau-groupe` et `lier-discord` s'utilisent avec `--distant https://mtg.trimards-island.org --cle <ADMIN_KEY>`. L'ancien hébergement Cloudflare Workers a été arrêté le 2026-12-10 (lot 7) ; son code a été retiré du dépôt (voir l'historique git avant la PR de nettoyage pour le retrouver).

## Dans l'appli

Accueil, onglet Jouer, **sous « Ton nom »** (plus de section « Groupe d'amis ») : adresse du serveur, puis **Se connecter avec Discord**. Le navigateur s'ouvre, tu autorises, et l'appli continue toute seule : un joueur déjà connu est connecté sans aucun clic ; la première fois, seul le nom de joueur est demandé (le surnom Discord est proposé). Le choix du groupe n'apparaît que si le serveur en héberge plusieurs pour ce compte Discord. L'adresse peut s'écrire sans `https://`. Sans serveur central ou s'il est injoignable, seul le solo hors ligne contre des bots reste disponible. Un joueur resté sur l'ancienne adresse (`*.workers.dev`) doit saisir la nouvelle et se reconnecter avec Discord (l'appli ne le propose plus d'elle-même).

- **Mes decks importés** → **Partager** envoie le deck au groupe ; **Ne plus partager** le retire. Modifier un deck partagé met aussi à jour la version du groupe.
- **Nom de joueur** : connecté au groupe, le champ « Ton nom » est figé sur le nom de ton compte (celui proposé par Discord à la première connexion) ; si le serveur ne répond pas, il redevient libre pour pouvoir jouer quand même.
- **Synchronisation des decks importés** : tes decks de « Mes decks » (importés et préconstruits ajoutés) se retrouvent sur tous les PC connectés au même compte Discord, en privé (le groupe ne les voit pas ; c'est distinct de **Partager**). La copie locale reste la référence : hors ligne ou serveur injoignable, rien ne change. La synchro se lance à l'ouverture, au retour sur la fenêtre, toutes les 5 minutes et quelques secondes après une modification. Si un deck est modifié sur deux PC, **la version la plus récente gagne** ; une suppression se propage aux autres PC, sauf si le deck a été modifié ailleurs après elle (il revient alors). Limite : 300 decks par compte. Les appels passent par le processus principal (`central:syncMyDecks`), la logique est dans `core/src/central-sync.ts`.
- **Communauté** liste les decks partagés par le groupe, avec qui les a partagés ; **Copier** l'ajoute à tes decks pour le choisir au salon.
- Si le serveur ne répond pas (5 secondes au plus), l'onglet Communauté l'indique ; rien d'autre ne change.

## Historique des parties

Onglet **Historique** de l'accueil : les parties terminées du groupe, avec date, durée, mode, nombre de tours, vainqueur, joueurs et commandants, et le décompte des victoires par joueur.

- **Qui enregistre** : le serveur maison, pour les parties jouées à ses tables en ligne, seulement si la partie se termine avec un vainqueur (ou une égalité) et que **tous les joueurs sont de vrais joueurs** (aucun bot). Une partie enregistrée deux fois ne crée pas de doublon.
- **Erreurs réseau** : l'appli appelle le serveur avec `net.fetch` d'Electron (proxy et certificats de Windows) ; délai 15 s. Le message d'échec nomme la cause (`describeNetworkError` dans `core/src/central.ts` : délai, DNS, certificat, refus).
- **Parties en attente d'une ancienne version** : du temps où l'appli hébergeait les parties entre amis, une partie qui n'avait pas pu être envoyée attendait dans `historique-en-attente.json` (dossier de données de l'appli) ; l'appli envoie encore ce reste à l'ouverture de l'onglet Historique.
- **Durée** : temps pendant lequel l'arbitre a fait tourner la partie (le temps d'arrêt entre deux reprises ne compte pas).
- **Journal de partie** : chaque partie garde un fichier de journal (bouton **Journal**, enregistré en `.json`) pour analyser un bug : version de l'appli, decks (listes de cartes), réglages et graine des mélanges, **toutes les actions reçues dans l'ordre (y compris les refusées, avec la raison)**, journal de partie complet et état final. Il est compressé (gzip) ; au-delà de 4 Mo compressés, l'état final puis les plus anciennes actions sont retirés (le fichier le dit dans `truncated`).
- **Parties contre des bots** : jamais comptées dans l'historique. En solo hors ligne, l'appli écrit quand même le même journal, en local, dans `logs-parties-bots/` du dossier de données de l'appli (lien « Ouvrir le dossier des journaux » dans l'onglet Jouer), à la fin de la partie ou à sa fermeture (`finished: false`). En plus du journal ci-dessus : `vsBots`, `isBot` par joueur, `timeline` (vie, main, bibliothèque, cimetière, champ de bataille de chaque joueur à chaque tour) et `unsupportedCards` (cartes des decks dont des phrases Oracle ne sont pas reconnues).
- **Stockage** : tables `games` et `game_logs` du SQLite du serveur, créées toutes seules au premier démarrage. Le journal est découpé en morceaux de 1 Mo (format hérité de l'ancien hébergement). Une partie pèse en général quelques centaines de Ko.

## Annonces Discord

**Ouverture d'une table (facultative)** : quand un membre ouvre une table en ligne, le serveur poste un message dans un salon via un *webhook* (« Rémi ouvre une table en ligne… »), sans pouvoir mentionner personne. Les « parties ouvertes » de l'ancien hébergement par l'appli (salle déclarée au serveur, code de connexion) n'existent plus depuis la bascule.

**Toutes les annonces (facultatives, un salon par type)** : chacune a son propre webhook ; sans lui, rien n'est envoyé et rien ne casse (un webhook refusé ou injoignable est seulement journalisé). Aucun message ne peut mentionner quelqu'un.

| Salon conseillé | Contenu | Où mettre l'URL du webhook |
|---|---|---|
| `#parties` | « Rémi ouvre une table en ligne… » | variable du conteneur `DISCORD_WEBHOOK_URL` |
| `#résultats` | vainqueur, joueurs et commandants, tours, durée, à chaque partie enregistrée dans l'historique (une seule fois par partie) | variable du conteneur `DISCORD_RESULTS_WEBHOOK_URL` |
| `#decks-partagés` | chaque nouveau deck partagé dans l'onglet Communauté (pas les mises à jour), avec l'image du commandant (Scryfall) | variable du conteneur `DISCORD_DECKS_WEBHOOK_URL` |
| forum `bug` | un post par clic sur « 🐞 Signaler un bug » dans l'appli (texte du joueur, contexte, capture, journal complet) ; voir `docs/discord-forum.md` | variable du conteneur `DISCORD_BUGS_WEBHOOK_URL` (webhook créé **sur le forum**), facultatif `DISCORD_BUGS_TAG_IDS` |
| `#annonces-mises-à-jour` | chaque nouvelle version (`0.1.<n>`) avec ses notes de release, envoyée par la CI | secret **GitHub** `DISCORD_RELEASES_WEBHOOK_URL` |

Pas-à-pas pour chacun : (1) créer le webhook dans le salon (**Paramètres du salon → Intégrations → Webhooks → Nouveau webhook → Copier l'URL**) ; (2) pour les trois premiers : mettre l'URL dans la variable du conteneur (`DISCORD_RESULTS_WEBHOOK_URL`, `DISCORD_DECKS_WEBHOOK_URL`) et redéployer la pile ; pour les mises à jour : sur GitHub, **Settings → Secrets and variables → Actions → New repository secret**, nom `DISCORD_RELEASES_WEBHOOK_URL`, valeur = l'URL (pas de redéploiement : la prochaine fusion sur `main` annonce la version). En essai local, les mêmes noms en variables d'environnement.

## Essai local

L'essai local exige aussi une application Discord (variables d'environnement, avec `http://localhost:47475/api/auth/callback` déclaré dans ses **Redirects**) :

```sh
$env:DISCORD_CLIENT_ID="…"; $env:DISCORD_CLIENT_SECRET="…"   # PowerShell
npm run central                         # serveur d'essai sur ce PC (port 47475)
npm run central -- nouveau-groupe "Test" --serveur-discord <ID serveur>
npm run central -- groupes              # groupes de la base locale (~/.magic-trims/central.sqlite)
npm run central -- reinitialiser --oui  # efface la base locale
```

Dans l'appli, l'adresse est alors `localhost`. Node affiche un avertissement « SQLite is an experimental feature » : il est sans conséquence. Pour essayer le vrai Worker sur ce PC : `npm run dev:worker -w @magic-trims/central`.

## API

Toutes les réponses sont en JSON. Les routes marquées 🔒 demandent l'en-tête `Authorization: Bearer <jeton>` ; 🔑 demande la clé d'administration.

| Méthode | Chemin | Rôle |
|---|---|---|
| GET | `/api` | Vérifie qu'il s'agit d'un serveur Magic Trims (`version` 3). |
| POST | `/api/auth/start` | Démarre une connexion Discord : `{ state, secret, url }`. |
| GET | `/api/auth/callback` | Retour de Discord (page affichée dans le navigateur). |
| POST | `/api/auth/poll` `{ state, secret }` | `pending`, ou `ready` avec les groupes ouverts à ce compte. |
| POST | `/api/join` `{ groupId, name, device?, authState, authSecret }` | Rejoint un groupe avec la connexion Discord terminée, renvoie `{ token, member, group, deviceId }`. |
| GET 🔒 | `/api/devices` | Appareils du compte (plus affichés dans l'appli ; servent aux scripts `scripts/serveur/`). |
| DELETE 🔒 | `/api/devices/:id` | Déconnecte un appareil. |
| GET 🔒 | `/api/me` | Joueur et groupe du jeton. |
| GET 🔒 | `/api/my-decks` | Decks importés privés du compte (id, nom, date, supprimé ?), sans contenu. |
| GET 🔒 | `/api/my-decks/:id` | Un deck privé complet. |
| PUT 🔒 | `/api/my-decks/:id` `{ name, text, deck, updatedAt }` | Envoie une version ; `{ applied: false }` si le serveur a plus récent. |
| DELETE 🔒 | `/api/my-decks/:id?updatedAt=…` | Propage une suppression (la plus récente date gagne). |
| GET 🔒 | `/api/decks` | Decks partagés du groupe. |
| PUT 🔒 | `/api/decks/:id` `{ name, text, deck }` | Partage ou met à jour un de ses decks. |
| DELETE 🔒 | `/api/decks/:id` | Retire un de ses decks. |
| GET 🔒 | `/api/translations?lang=fr&depuis=<ms>` | Traductions de cartes modifiées après `depuis` (0 = toutes), par page de 500 : `{ cards: { <idImpression>: LocalizedCard \| null }, since, more, remaining }`. Redemander avec `depuis = since` tant que `more`. `null` = jamais imprimée dans cette langue. |
| GET 🔒 | `/api/translations/etat?lang=fr` | Avancement de la recherche du serveur : `{ catalog, translated, none, pending }`. |
| PUT 🔒 | `/api/translations` `{ lang, cards }` | Un joueur envoie ce qu'il a trouvé (50 cartes au plus) ; le serveur ne garde que ce qui lui manque (jamais de remplacement). |
| GET 🔒 | `/api/games` | Historique du groupe (résumés, plus récentes d'abord). |
| PUT 🔒 | `/api/games/:id` `{ summary, log }` | Enregistre une partie terminée (`log` : JSON gzip en base64) ; sans effet si elle existe déjà. |
| GET 🔒 | `/api/games/:id/log` | Journal d'une partie : `{ log }`. |
| GET 🔑 | `/api/admin/groups` | Liste les groupes. |
| POST 🔑 | `/api/admin/groups` `{ name, guildId, roleId? }` | Crée un groupe relié à un serveur Discord. |
| PUT 🔑 | `/api/admin/groups` `{ group, guildId, roleId? }` | Change le serveur Discord (et le rôle) d'un groupe. |
| POST 🔑 | `/api/admin/reset` `{ confirm: "EFFACER TOUTES LES DONNEES" }` | Efface toutes les données et recrée un schéma neuf. |

## Plus tard

Les autres pistes de l'issue #23 s'ajouteront sur la même base : tournois, remontée des cartes non gérées par le moteur. Parties en ligne, traductions centralisées et serveur Docker : faits, historique des lots dans `docs/etudes/parties-en-ligne.md`.

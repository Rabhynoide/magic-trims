# Serveur central (facultatif)

> **Bascule en cours (lot 7)** : ce serveur central quitte Cloudflare pour le serveur maison en Docker (`docs/serveur-maison.md`), qui héberge aussi les tables de jeu. L'appli propose par défaut `https://mtg.trimards-island.org` et invite les joueurs encore sur un `workers.dev` à passer au nouveau serveur. Les données se copient avec `npm run central -- migrer` (section « Migrer vers le serveur maison »). Les sections « Mise en ligne » ci-dessous décrivent l'ancien hébergement Cloudflare, gardé pour mémoire jusqu'à son arrêt.

Le serveur central sert à **partager des decks entre amis d'un même groupe** et à garder l'**historique des parties** du groupe. Il est entièrement facultatif : sans lui (ou s'il est injoignable), l'appli fonctionne exactement comme avant. Les parties, elles, restent hébergées par un joueur depuis l'appli.

## Choix faits

| Sujet | Choix | Pourquoi |
|---|---|---|
| Hébergement | **Cloudflare Workers + Durable Objects**, offre gratuite | Gratuit, sans carte bancaire, toujours disponible, sans machine à entretenir. |
| Données | SQLite intégré au Durable Object | Pas de base à créer ni à payer ; les données restent chez Cloudflare. |
| Comptes | **Connexion Discord seule** (OAuth2) ; le groupe est un **serveur Discord** (membre, ou rôle précis) ; une session par appareil | Rien à retenir, plusieurs PC, accès retiré en quittant le serveur Discord. Aucun code de groupe, aucun pseudo + mot de passe : le serveur refuse de fonctionner sans application Discord. |
| Code | `packages/central` : la logique (`handler.ts`, `store.ts`) n'utilise que des API web standard | Le même code tourne sur Cloudflare et dans un petit serveur Node d'essai local (et les tests). |

**Limites de l'offre gratuite** : 100 000 requêtes par jour, très au-delà de l'usage d'un groupe d'amis (chaque ouverture de l'onglet Communauté ou partage = 1 requête). En cas de dépassement, les requêtes échouent jusqu'au lendemain ; rien n'est jamais facturé.

### Connexion Discord (compte, groupe, appareils)

- **Flux** : « Se connecter avec Discord » ouvre le navigateur sur la page d'autorisation Discord. Discord renvoie vers `/api/auth/callback` du serveur central, qui échange le code (le secret de l'application ne quitte jamais Cloudflare), lit l'identité et les serveurs du compte, puis l'appli récupère le résultat en interrogeant `/api/auth/poll` avec un secret qu'elle seule connaît. Aucun port local n'est ouvert.
- **Groupe = serveur Discord** : un groupe est relié à un serveur Discord (et, en option, à un rôle). Ses membres le rejoignent sans code ; le surnom du serveur est proposé comme nom de joueur la première fois. Quitter le serveur Discord (ou perdre le rôle) empêche de se reconnecter ; les jetons déjà en place restent valables jusqu'à ce que l'appareil soit déconnecté.
- **Joueur** : un compte Discord = un joueur par groupe (ses decks et parties lui restent rattachés). Le nom est choisi à la première connexion et doit être unique dans le groupe.
- **Appareils** : chaque connexion crée sa propre session ; se connecter depuis un autre PC ne déconnecte pas le premier. « Mes appareils » (Accueil, Groupe d'amis) permet d'en déconnecter un.
- **Sans Discord configuré** : le serveur répond 503 à tout (variables `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` absentes). Il n'y a plus d'ancien mode.

### Sécurité

- Les jetons des appareils sont gardés par l'appli ; le serveur n'en stocke que l'empreinte (SHA-256).
- Seul le joueur qui a partagé un deck peut le modifier ou le retirer. Les groupes ne voient pas les decks des autres groupes.
- Les groupes se créent avec une **clé d'administration** que toi seul connais (secret Cloudflare `ADMIN_KEY`).
- Cloudflare sert tout en HTTPS.

## Mise en ligne (une seule fois, environ 15 minutes)

Il faut Node 22 et le dépôt à jour (`git pull`, `npm install`). Les commandes se tapent à la racine du dépôt, dans PowerShell.

1. **Créer un compte Cloudflare** gratuit sur <https://dash.cloudflare.com/sign-up> (e-mail + mot de passe, pas de carte bancaire). Au premier passage dans **Workers & Pages**, Cloudflare demande de choisir un sous-domaine `xxx.workers.dev` : choisis-en un (par exemple ton pseudo).
2. **Se connecter depuis le PC** : `npx wrangler@4 login` (le navigateur s'ouvre ; accepte l'autorisation).
3. **Créer l'application Discord** sur <https://discord.com/developers/applications> → **New Application** (nom : Magic Trims). Dans **OAuth2**, note le **Client ID** et clique **Reset Secret** pour obtenir le **Client Secret** (visible une seule fois).
4. **Déclarer l'adresse de retour** : dans **OAuth2 → Redirects**, ajoute `https://magic-trims-central.xxx.workers.dev/api/auth/callback` (ton sous-domaine de l'étape 1 ; l'adresse exacte est affichée par `wrangler` à l'étape 6, tu peux la corriger ensuite) puis **Save Changes**.
5. **Configurer le serveur** :
   - Dans `packages/central/wrangler.toml`, sous `compatibility_date`, ajoute `[vars]` puis `DISCORD_CLIENT_ID = "<Client ID>"`.
   - Les deux secrets (wrangler demande la valeur) :
     ```sh
     cd packages/central
     npx wrangler@4 secret put DISCORD_CLIENT_SECRET
     npx wrangler@4 secret put ADMIN_KEY
     cd ../..
     ```
     `ADMIN_KEY` : une longue phrase que tu gardes pour toi.
6. **Déployer** : `npm run central:deploy`. À la fin, wrangler affiche l'adresse du serveur, du genre `https://magic-trims-central.xxx.workers.dev`.
7. **Repartir à zéro** (obligatoire la première fois après l'abandon de l'ancien système code + pseudo ; inutile sur un serveur neuf). Tant que la base est de l'ancien système, le serveur répond 503 « l'administrateur doit la réinitialiser » :
   ```sh
   npm run central -- reinitialiser --oui --distant https://magic-trims-central.xxx.workers.dev --cle TA_CLE
   ```
   **Attention : efface tout** (groupes, joueurs, appareils, decks partagés, historique des parties). Sans `--oui`, la commande refuse.
8. **Récupérer l'identifiant du serveur Discord** : Discord → Paramètres → Avancés → active le **mode développeur**, puis clic droit sur l'icône du serveur → **Copier l'identifiant du serveur**. (Pour exiger un rôle : Paramètres du serveur → Rôles → clic droit sur le rôle → **Copier l'identifiant du rôle**.)
9. **Créer le groupe, relié à ce serveur Discord** :
   ```sh
   npm run central -- nouveau-groupe "Magic at the beach" --serveur-discord <ID serveur> [--role-discord <ID rôle>] --distant https://magic-trims-central.xxx.workers.dev --cle TA_CLE
   ```
   `groupes` à la place de `nouveau-groupe "…"` liste les groupes ; `lier-discord "Nom" --serveur-discord … [--role-discord …]` change le serveur ou le rôle d'un groupe existant.
10. **Donner aux amis** l'adresse (`magic-trims-central.xxx.workers.dev`). Il leur suffit d'être membres du serveur Discord : ils cliquent sur « Se connecter avec Discord ».

Pour mettre à jour le serveur après une nouvelle version du jeu : `git pull` puis `npm run central:deploy`. Les données sont conservées (seule `reinitialiser` efface). La table `account_decks` (decks privés synchronisés) se crée toute seule au premier démarrage, sans réinitialiser.

## Migrer vers le serveur maison

Copie groupes, membres, decks partagés, decks privés synchronisés et historique des parties (avec leurs journaux) d'un serveur central vers un autre. Les **appareils (jetons) ne sont pas copiés** : chaque joueur se reconnecte une fois avec Discord sur le nouveau serveur (l'appli le lui propose). Les traductions ne sont pas copiées non plus : le serveur maison les retrouve seul.

1. **Mettre à jour l'ancien Worker** (il doit connaître les routes `/api/admin/export` et `/api/admin/import`) : `git pull`, `npm install`, `npm run central:deploy`.
2. **Essai à blanc** (lit tout, n'écrit rien) :
   ```sh
   npm run central -- migrer --depuis https://magic-trims-central.xxx.workers.dev --cle-depuis CLE_CLOUDFLARE --vers https://mtg.trimards-island.org --cle-vers ADMIN_KEY_MAISON --groupe "Nom du groupe Cloudflare=Magic Trims Group" --essai
   ```
3. **Migration** : la même commande sans `--essai`. Elle affiche le groupe d'arrivée, les membres renommés (le nom de membre « TON_NOM_DANS_LE_GROUPE » du nouveau serveur prend le nom qu'il avait sur Cloudflare, par identifiant Discord) et les lignes écrites ou ignorées par table. Elle se relance sans risque : rien n'est dupliqué et un deck plus récent n'est jamais écrasé.
4. Sans `--groupe`, un groupe de même nom est cherché sur le nouveau serveur, sinon il est créé tel quel (même serveur Discord). Plusieurs `--groupe` sont permis.
5. **Ignorés** : un membre dont le nom est déjà pris par un autre membre du groupe d'arrivée (et ses decks, parties) ; la commande le signale par un nombre de lignes ignorées.

## Dans l'appli

Accueil → **Groupe d'amis (facultatif)** : adresse du serveur, puis **Se connecter avec Discord**. Le navigateur s'ouvre, tu autorises, et l'appli continue toute seule : choix du groupe s'il y en a plusieurs, puis ton nom de joueur la première fois (le surnom Discord est proposé). L'adresse peut s'écrire sans `https://`. Sans serveur central ou s'il est injoignable, l'appli fonctionne hors ligne comme avant.

- **Mes decks importés** → **Partager** envoie le deck au groupe ; **Ne plus partager** le retire. Modifier un deck partagé met aussi à jour la version du groupe.
- **Nom de joueur** : connecté au groupe, le champ « Ton nom » est figé sur le nom de ton compte (celui proposé par Discord à la première connexion) ; si le serveur ne répond pas, il redevient libre pour pouvoir jouer quand même.
- **Synchronisation des decks importés** : tes decks de « Mes decks » (importés et préconstruits ajoutés) se retrouvent sur tous les PC connectés au même compte Discord, en privé (le groupe ne les voit pas ; c'est distinct de **Partager**). La copie locale reste la référence : hors ligne ou serveur injoignable, rien ne change. La synchro se lance à l'ouverture, au retour sur la fenêtre, toutes les 5 minutes et quelques secondes après une modification. Si un deck est modifié sur deux PC, **la version la plus récente gagne** ; une suppression se propage aux autres PC, sauf si le deck a été modifié ailleurs après elle (il revient alors). Limite : 300 decks par compte. Les appels passent par le processus principal (`central:syncMyDecks`), la logique est dans `core/src/central-sync.ts`.
- **Communauté** liste les decks partagés par le groupe, avec qui les a partagés ; **Copier** l'ajoute à tes decks pour le choisir au salon.
- Si le serveur ne répond pas (5 secondes au plus), l'onglet Communauté l'indique ; rien d'autre ne change.

## Historique des parties

Onglet **Historique** de l'accueil : les parties terminées du groupe, avec date, durée, mode, nombre de tours, vainqueur, joueurs et commandants, et le décompte des victoires par joueur.

- **Qui enregistre** : l'appli de l'hôte, quand elle est connectée au groupe au moment de lancer la partie, et seulement si la partie se termine avec un vainqueur (ou une égalité) et que **tous les joueurs sont de vrais joueurs** (aucun bot). Une partie envoyée deux fois ne crée pas de doublon.
- **Erreurs réseau** : l'appli appelle le serveur avec `net.fetch` d'Electron (proxy et certificats de Windows) ; délai 15 s. Le message d'échec nomme la cause (`describeNetworkError` dans `core/src/central.ts` : délai, DNS, certificat, refus).
- **Serveur injoignable en fin de partie** : la partie attend dans `historique-en-attente.json` (dossier de données de l'appli) et repart à la prochaine ouverture de l'onglet Historique.
- **Durée** : temps pendant lequel l'appli de l'hôte a fait tourner la partie (le temps où l'appli était fermée, entre deux reprises, ne compte pas).
- **Journal de partie** : chaque partie garde un fichier de journal (bouton **Journal**, enregistré en `.json`) pour analyser un bug : version de l'appli, decks (listes de cartes), réglages et graine des mélanges, **toutes les actions reçues dans l'ordre (y compris les refusées, avec la raison)**, journal de partie complet et état final. Il est compressé (gzip) ; au-delà de 4 Mo compressés, l'état final puis les plus anciennes actions sont retirés (le fichier le dit dans `truncated`).
- **Parties contre des bots** : jamais envoyées au serveur central ni comptées dans l'historique. L'hôte écrit quand même le même journal, en local, dans `logs-parties-bots/` du dossier de données de l'appli (lien « Ouvrir le dossier des journaux » dans l'onglet Jouer), à la fin de la partie ou à la fermeture de l'hôte (`finished: false`). En plus du journal ci-dessus : `vsBots`, `isBot` par joueur, `timeline` (vie, main, bibliothèque, cimetière, champ de bataille de chaque joueur à chaque tour) et `unsupportedCards` (cartes des decks dont des phrases Oracle ne sont pas reconnues).
- **Stockage** : tables `games` et `game_logs` du SQLite du Durable Object, créées toutes seules au premier démarrage après la mise à jour (aucun binding à ajouter). Le journal est découpé en morceaux de 1 Mo (une ligne SQLite de Cloudflare est limitée à 2 Mo). Une partie pèse en général quelques centaines de Ko.

## Parties ouvertes et notification Discord

Dans le salon d'attente, l'hôte connecté au groupe peut cocher **« Ouvrir cette salle aux membres du groupe »** (décoché par défaut : une partie solo contre des bots n'est jamais annoncée, ni le jeu par code ou en réseau local). Tant que la case est cochée et que la partie n'a pas commencé, l'appli déclare la salle au serveur central (code de connexion, mode, joueurs humains / places) et la renouvelle toutes les 20 s. Les membres la voient dans **Jouer → Parties ouvertes du groupe** avec un bouton **Rejoindre** (le code est utilisé à leur place). La salle disparaît au lancement de la partie, quand l'hôte quitte ou décoche, ou 60 s après sa dernière nouvelle (appli fermée). Les salles ne sont gardées qu'en mémoire du serveur : un redémarrage les efface, le battement suivant les remet. Si le serveur est injoignable, rien ne change pour jouer : le code marche toujours.

**Notification Discord (facultative)** : à l'ouverture d'une salle, le serveur central poste un message dans un salon via un *webhook* (« Rémi ouvre une partie (Mêlée générale, 1/4 joueurs)… »), une seule fois par ouverture, sans pouvoir mentionner personne. Pour l'activer, une seule fois :

1. Dans Discord : **Paramètres du salon → Intégrations → Webhooks → Nouveau webhook**, choisis le salon, puis **Copier l'URL du webhook**.
2. `cd packages/central` puis `npx wrangler@4 secret put DISCORD_WEBHOOK_URL` (colle l'URL ; elle est secrète : quiconque la connaît peut écrire dans le salon).
3. `npm run central:deploy`. Sans ce secret, la liste des parties marche quand même et aucun message n'est envoyé (en essai local : variable d'environnement `DISCORD_WEBHOOK_URL`).

**Autres annonces Discord (facultatives, un salon par type)** : chacune a son propre webhook ; sans lui, rien n'est envoyé et rien ne casse (un webhook refusé ou injoignable est seulement journalisé). Aucun message ne peut mentionner quelqu'un.

| Salon conseillé | Contenu | Où mettre l'URL du webhook |
|---|---|---|
| `#parties-ouvertes` | « Rémi ouvre une partie… » | secret Cloudflare `DISCORD_WEBHOOK_URL` |
| `#résultats` | vainqueur, joueurs et commandants, tours, durée, à chaque partie enregistrée dans l'historique (une seule fois par partie) | secret Cloudflare `DISCORD_RESULTS_WEBHOOK_URL` |
| `#decks-partagés` | chaque nouveau deck partagé dans l'onglet Communauté (pas les mises à jour), avec l'image du commandant (Scryfall) | secret Cloudflare `DISCORD_DECKS_WEBHOOK_URL` |
| `#annonces-mises-à-jour` | chaque nouvelle version (`0.1.<n>`) avec ses notes de release, envoyée par la CI | secret **GitHub** `DISCORD_RELEASES_WEBHOOK_URL` |

Pas-à-pas pour chacun : (1) créer le webhook dans le salon (**Paramètres du salon → Intégrations → Webhooks → Nouveau webhook → Copier l'URL**) ; (2) pour les trois premiers : `cd packages/central`, `npx wrangler@4 secret put DISCORD_RESULTS_WEBHOOK_URL` (ou `DISCORD_DECKS_WEBHOOK_URL`), coller l'URL, puis `npm run central:deploy` ; pour les mises à jour : sur GitHub, **Settings → Secrets and variables → Actions → New repository secret**, nom `DISCORD_RELEASES_WEBHOOK_URL`, valeur = l'URL (pas de redéploiement : la prochaine fusion sur `main` annonce la version). En essai local, les mêmes noms en variables d'environnement.

## Essai local, sans Cloudflare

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
| GET 🔒 | `/api/devices` | Appareils du compte. |
| DELETE 🔒 | `/api/devices/:id` | Déconnecte un appareil. |
| GET 🔒 | `/api/me` | Joueur et groupe du jeton. |
| GET 🔒 | `/api/my-decks` | Decks importés privés du compte (id, nom, date, supprimé ?), sans contenu. |
| GET 🔒 | `/api/my-decks/:id` | Un deck privé complet. |
| PUT 🔒 | `/api/my-decks/:id` `{ name, text, deck, updatedAt }` | Envoie une version ; `{ applied: false }` si le serveur a plus récent. |
| DELETE 🔒 | `/api/my-decks/:id?updatedAt=…` | Propage une suppression (la plus récente date gagne). |
| GET 🔒 | `/api/decks` | Decks partagés du groupe. |
| PUT 🔒 | `/api/decks/:id` `{ name, text, deck }` | Partage ou met à jour un de ses decks. |
| DELETE 🔒 | `/api/decks/:id` | Retire un de ses decks. |
| GET 🔒 | `/api/rooms` | Salles d'attente ouvertes du groupe : `{ rooms: [{ hostId, hostName, code, kind, mode, players, maxPlayers, openedAt }] }`. |
| PUT 🔒 | `/api/rooms` `{ code, kind, mode, players, maxPlayers }` | Déclare ou renouvelle la salle de l'hôte (toutes les ~20 s) ; `{ announced: true }` à l'ouverture (message Discord envoyé si le webhook est configuré). |
| DELETE 🔒 | `/api/rooms` | Retire la salle de l'hôte. |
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

Les autres pistes de l'issue #23 s'ajouteront sur la même base : tournois, remontée des cartes non gérées par le moteur. Hébergement des parties en ligne, traductions centralisées et passage de Cloudflare à un serveur Docker du user : plan en lots dans `docs/etudes/parties-en-ligne.md`.

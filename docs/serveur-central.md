# Serveur central (facultatif)

Le serveur central sert à **partager des decks entre amis d'un même groupe** et à garder l'**historique des parties** du groupe. Il est entièrement facultatif : sans lui (ou s'il est injoignable), l'appli fonctionne exactement comme avant. Les parties, elles, restent hébergées par un joueur depuis l'appli.

## Choix faits

| Sujet | Choix | Pourquoi |
|---|---|---|
| Hébergement | **Cloudflare Workers + Durable Objects**, offre gratuite | Gratuit, sans carte bancaire, toujours disponible, sans machine à entretenir. |
| Données | SQLite intégré au Durable Object | Pas de base à créer ni à payer ; les données restent chez Cloudflare. |
| Comptes | **Connexion Discord** (OAuth2) ; le groupe est un **serveur Discord** (membre, ou rôle précis) ; une session par appareil | Rien à retenir, plusieurs PC, accès retiré en quittant le serveur Discord. Ancien mode (code du groupe + pseudo) gardé tant que Discord n'est pas configuré sur le serveur. |
| Code | `packages/central` : la logique (`handler.ts`, `store.ts`) n'utilise que des API web standard | Le même code tourne sur Cloudflare et dans un petit serveur Node d'essai local (et les tests). |

**Limites de l'offre gratuite** : 100 000 requêtes par jour, très au-delà de l'usage d'un groupe d'amis (chaque ouverture de l'onglet Communauté ou partage = 1 requête). En cas de dépassement, les requêtes échouent jusqu'au lendemain ; rien n'est jamais facturé.

### Connexion Discord (compte, groupe, appareils)

- **Flux** : « Se connecter avec Discord » ouvre le navigateur sur la page d'autorisation Discord. Discord renvoie vers `/api/auth/callback` du serveur central, qui échange le code (le secret de l'application ne quitte jamais Cloudflare), lit l'identité et les serveurs du compte, puis l'appli récupère le résultat en interrogeant `/api/auth/poll` avec un secret qu'elle seule connaît. Aucun port local n'est ouvert.
- **Groupe = serveur Discord** : un groupe relié à un serveur Discord est ouvert à ses membres (et au rôle demandé, s'il y en a un), sans code. Le surnom du serveur est proposé comme nom de joueur. Un groupe relié refuse aussi le code pour les non-membres.
- **Appareils** : chaque connexion crée sa propre session ; se connecter depuis un autre PC ne déconnecte pas le premier. « Mes appareils » (Accueil, Groupe d'amis) permet d'en déconnecter un.
- **Migration** : à la première connexion Discord, un ancien joueur (pseudo créé avant Discord) choisit « Reprendre un ancien joueur » : ses decks et parties restent les siens, l'ancien jeton est invalidé. Un pseudo lié à un compte Discord ne peut plus être pris par un autre compte.
- **Obligatoire** : dès que `DISCORD_CLIENT_ID` et `DISCORD_CLIENT_SECRET` sont définis, rejoindre sans Discord est refusé (403). Les jetons déjà en place continuent de marcher jusqu'à la reconnexion.

#### Mise en place de Discord (une fois)

1. Sur <https://discord.com/developers/applications> → **New Application** (nom : Magic Trims). Dans **OAuth2**, note le **Client ID** et **Reset Secret** pour obtenir le **Client Secret**.
2. Dans **OAuth2 → Redirects**, ajoute `https://magic-trims-central.xxx.workers.dev/api/auth/callback` (ton adresse du serveur central).
3. Récupère l'**identifiant de ton serveur Discord** : Discord → Paramètres → Avancés → active le **mode développeur**, puis clic droit sur l'icône du serveur → **Copier l'identifiant du serveur**. (Pour exiger un rôle : Paramètres du serveur → Rôles → clic droit sur le rôle → Copier l'identifiant.)
4. Dans `packages/central/wrangler.toml`, ajoute sous `compatibility_date` : `[vars]` puis `DISCORD_CLIENT_ID = "<Client ID>"`. Le secret : `cd packages/central && npx wrangler@4 secret put DISCORD_CLIENT_SECRET`.
5. `npm run central:deploy`.
6. Relie le groupe existant : `npm run central -- lier-discord "Magic at the beach" --serveur-discord <ID serveur> [--role-discord <ID rôle>] --distant https://… --cle TA_CLE`. Un nouveau groupe : `nouveau-groupe "Nom" --serveur-discord …`.

### Comptes et sécurité (ancien mode, tant que Discord n'est pas configuré)

- Le code du groupe (ex. `K7Q2M-9XRTA`) est à donner aux amis. Casse, espaces et tirets sont ignorés à la saisie.
- En rejoignant, chaque joueur reçoit un jeton que l'appli garde ; le serveur n'en stocke que l'empreinte (SHA-256).
- Rejoindre avec un pseudo déjà pris dans le groupe reprend ce compte (réinstallation, autre PC) et invalide l'ancien jeton. Entre amis, le code du groupe sert de preuve : ne le diffuse pas en dehors du groupe.
- Après 10 codes faux en 10 minutes, une adresse IP est bloquée temporairement.
- Seul le joueur qui a partagé un deck peut le modifier ou le retirer. Les groupes ne voient pas les decks des autres groupes.
- Les groupes se créent avec une **clé d'administration** que toi seul connais (secret Cloudflare `ADMIN_KEY`).
- Cloudflare sert tout en HTTPS.

## Mise en ligne (une seule fois, environ 10 minutes)

Il faut Node 22 et le dépôt à jour (`git pull`, `npm install`). Les commandes se tapent à la racine du dépôt, dans PowerShell.

1. **Créer un compte Cloudflare** gratuit sur <https://dash.cloudflare.com/sign-up> (e-mail + mot de passe, pas de carte bancaire). Au premier passage dans **Workers & Pages**, Cloudflare demande de choisir un sous-domaine `xxx.workers.dev` : choisis-en un (par exemple ton pseudo).
2. **Se connecter depuis le PC** :
   ```sh
   npx wrangler@4 login
   ```
   Le navigateur s'ouvre ; accepte l'autorisation.
3. **Déployer** :
   ```sh
   npm run central:deploy
   ```
   À la fin, wrangler affiche l'adresse du serveur, du genre `https://magic-trims-central.xxx.workers.dev`. Note-la.
4. **Choisir la clé d'administration** (une longue phrase ou suite de caractères que tu gardes pour toi) :
   ```sh
   cd packages/central
   npx wrangler@4 secret put ADMIN_KEY
   cd ../..
   ```
   wrangler demande la valeur : colle ta clé.
5. **Créer le groupe d'amis** :
   ```sh
   npm run central -- nouveau-groupe "Les amis" --distant https://magic-trims-central.xxx.workers.dev --cle TA_CLE
   ```
   La commande affiche le **code du groupe**. `groupes` à la place de `nouveau-groupe "…"` réaffiche les groupes et leurs codes.
6. **Donner aux amis** l'adresse (`magic-trims-central.xxx.workers.dev`) et le code du groupe.

Pour mettre à jour le serveur après une nouvelle version du jeu : `git pull` puis `npm run central:deploy`. Les données sont conservées.

## Dans l'appli

Accueil → **Groupe d'amis (facultatif)** : adresse du serveur et code du groupe, puis **Rejoindre le groupe**. L'adresse peut s'écrire sans `https://`.

- **Mes decks importés** → **Partager** envoie le deck au groupe ; **Ne plus partager** le retire. Modifier un deck partagé met aussi à jour la version du groupe.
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

## Essai local, sans Cloudflare

```sh
npm run central                         # serveur d'essai sur ce PC (port 47475), crée le groupe « Mes amis »
npm run central -- groupes              # groupes de la base locale (~/.magic-trims/central.sqlite)
```

Dans l'appli, l'adresse est alors `localhost`. Node affiche un avertissement « SQLite is an experimental feature » : il est sans conséquence. Pour essayer le vrai Worker sur ce PC : `npm run dev:worker -w @magic-trims/central`.

## API

Toutes les réponses sont en JSON. Les routes marquées 🔒 demandent l'en-tête `Authorization: Bearer <jeton>` ; 🔑 demande la clé d'administration.

| Méthode | Chemin | Rôle |
|---|---|---|
| GET | `/api` | Vérifie qu'il s'agit d'un serveur Magic Trims ; `discord` : connexion Discord configurée. |
| POST | `/api/join` `{ code ou groupId, name, device?, authState?, authSecret? }` | Rejoint un groupe (avec Discord : `authState`/`authSecret` ; `groupId` pour un groupe relié à un serveur Discord), renvoie `{ token, member, group, deviceId }`. |
| POST | `/api/auth/start` | Démarre une connexion Discord : `{ state, secret, url }`. |
| GET | `/api/auth/callback` | Retour de Discord (page affichée dans le navigateur). |
| POST | `/api/auth/poll` `{ state, secret }` | `pending`, ou `ready` avec les groupes ouverts à ce compte. |
| GET 🔒 | `/api/devices` | Appareils du compte. |
| DELETE 🔒 | `/api/devices/:id` | Déconnecte un appareil. |
| PUT 🔑 | `/api/admin/groups` `{ group, guildId, roleId? }` | Relie un groupe à un serveur Discord (`guildId` vide : le délie). |
| GET 🔒 | `/api/me` | Joueur et groupe du jeton. |
| GET 🔒 | `/api/decks` | Decks partagés du groupe. |
| PUT 🔒 | `/api/decks/:id` `{ name, text, deck }` | Partage ou met à jour un de ses decks. |
| DELETE 🔒 | `/api/decks/:id` | Retire un de ses decks. |
| GET 🔒 | `/api/games` | Historique du groupe (résumés, plus récentes d'abord). |
| PUT 🔒 | `/api/games/:id` `{ summary, log }` | Enregistre une partie terminée (`log` : JSON gzip en base64) ; sans effet si elle existe déjà. |
| GET 🔒 | `/api/games/:id/log` | Journal d'une partie : `{ log }`. |
| GET 🔑 | `/api/admin/groups` | Liste les groupes et leurs codes. |
| POST 🔑 | `/api/admin/groups` `{ name }` | Crée un groupe. |

## Plus tard

Les autres pistes de l'issue #23 s'ajouteront sur la même base : tournois, remontée des cartes non gérées par le moteur.

# Magic Trims

Une table de jeu **Magic: The Gathering Commander** pour jouer entre amis à distance, jusqu'à 5 joueurs, sous Windows (un installateur Mac non signé existe aussi : [docs/mac.md](docs/mac.md)).

Projet privé, entre amis. Les données et images des cartes viennent de [Scryfall](https://scryfall.com) ; les decks s'importent depuis [Moxfield](https://moxfield.com), [deckstats.net](https://deckstats.net) ou [Archidekt](https://archidekt.com).

## Ce que fait l'appli

- **Moteur de règles** : tours, priorité et pile, mana, combat, actions d'état, effets des cartes. Aucune carte n'est codée à la main : le moteur lit le texte officiel (Oracle). Les actions hors timing sont bloquées et il n'y a pas de jeu manuel : seuls les decks entièrement gérés (100 %) se jouent. La priorité n'est jamais passée automatiquement d'après la main d'un joueur.
- **Jeu en ligne** sur le serveur maison du groupe (connexion Discord), et **solo hors ligne** contre des bots, à plusieurs niveaux.
- **Decks** : préconstruits, decks du groupe, import, éditeur, statistiques.
- **Campagne** : progression avec pièces, boutique, boosters, collection et classement.
- **Historique** des parties et relecture, signalement de bugs depuis l'appli.
- **Langue des cartes** au choix de chaque joueur (français par défaut, anglais en repli).

## Modes de jeu

| Mode | Joueurs | Particularités |
|---|---|---|
| Chacun pour soi | 1 à 5 | Le dernier joueur en lice gagne. |
| Duel | 2 | 20 points de vie par défaut, comme en Duel Commander (réglable). |
| Équipes | 4 ou 5 | 2 contre 2 ou 2 contre 3. Points de vie et tours séparés ; les équipes alternent autour de la table. |
| Géant à deux têtes | 4 | Deux équipes de deux : tour commun, 60 PV, poison (15) et blessures de commandant partagés, mains visibles entre coéquipiers. |
| Étoile (Pentacle) | 5 | Tes ennemis sont les deux joueurs non adjacents ; tu gagnes quand ils sont éliminés. |
| Archenemy | 3 à 5 | Un joueur seul contre une équipe qui joue en même temps ; pioche de machinations. |
| Supervillain Rumble | 3 à 5 | Chaque joueur a sa pioche de machinations. |

**Planechase** (pioche de plans partagée, dé planaire) se combine avec n'importe quel mode. L'hôte peut régler les points de vie et le partage entre coéquipiers.

## Lancer l'appli

```sh
npm install
npm run app     # lance l'appli en mode développement
npm run dist    # fabrique l'installateur Windows dans packages/app/release/
```

Si `npm run app` affiche « Electron uninstall », lance `node scripts/install-electron.mjs` (téléchargement du binaire d'Electron, normalement fait par `npm install`).

L'installateur est aussi fabriqué par GitHub Actions à chaque modification de `main`, et publié comme **release** (version `0.1.<numéro du passage>`) : https://github.com/Rabhynoide/magic-trims/releases/latest → `MagicTrims-Setup-….exe`.

L'appli installée avec le `.exe` cherche une nouvelle release au démarrage (puis toutes les deux heures) et propose **Mettre à jour**. L'appli lancée avec `npm run app` ne se met pas à jour toute seule : `git pull` puis `npm install`. Windows peut afficher un avertissement SmartScreen à la première installation (l'installateur n'est pas signé) : **Informations complémentaires → Exécuter quand même**.

## Jouer en ligne

Les parties entre amis se jouent aux **tables en ligne** du serveur maison du groupe (un conteneur Docker) : connexion Discord une fois, on ouvre sa table ou on rejoint celle d'un ami, et on reprend sa place même depuis un autre PC. Le même serveur partage les decks du groupe, synchronise tes decks entre tes PC, garde l'historique des parties et reçoit les signalements de bugs. Rien à ouvrir sur la box.

Installation et réglages du serveur : [docs/serveur-maison.md](docs/serveur-maison.md) ; signalement des bugs : [docs/discord-forum.md](docs/discord-forum.md).

## Importer un deck

- **Moxfield** : sur la page du deck, **Export** → **Copy for Moxfield** (ou « Copy for MTGO / Arena »).
- **deckstats.net** : **Exporter** → **Texte**. Le commandant est repéré par la mention `# !Commander`.
- **Archidekt** : colle le lien du deck (`https://archidekt.com/decks/…`, le deck doit être public), ou son export texte. Le commandant est la carte de la catégorie « Commander » ; Maybeboard et Sideboard sont ignorés.

Moxfield et deckstats n'ont pas d'API publique, d'où le copier-coller.

## Organisation du code

```
packages/
  core/     Moteur de règles, types, protocole, import des decks (sans React ni Node)
  host/     Arbitre des parties : tables du serveur maison et solo de l'appli
  app/      Appli (Electron + React)
  central/  Comptes Discord, decks partagés, historique, annonces
  serveur/  Serveur maison (Docker) : central + tables de jeu
```

Guide pour travailler sur le code : [CLAUDE.md](CLAUDE.md) ; règles officielles en local : `docs/cr/` ; état des règles gérées : [docs/regles.md](docs/regles.md) ; état des chantiers : [docs/connaissances/](docs/connaissances/README.md) ; benchmarks de bots : [docs/benchmark-bots.md](docs/benchmark-bots.md).

## Développement

Il faut [Node.js](https://nodejs.org) 20 ou plus récent.

```sh
npm install
npm test           # tests
npm run typecheck  # vérification des types
```

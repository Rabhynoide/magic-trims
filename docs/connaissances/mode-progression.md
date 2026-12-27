# Mode Progression (nom de code ; le produit s'appellera « Campagne »)

Dans le code, « campagne » désigne encore les tests bot contre bot (`scripts/bots/campagne.mts`, `mesure-campagne.ts`) : le nouveau mode s'appelle **progression** (`packages/core/src/progression/`) jusqu'au renommage des campagnes de bots en « benchmark ».

## Décisions du user (cadrage du 2026-12-26)
En ligne obligatoire ; préconstruit de départ au choix (ses cartes entrent dans la collection) ; pièces à chaque partie (plus pour une victoire), abandon = 0, 3 joueurs ou plus : 300 au vainqueur et 100 aux autres ; boutique = boosters réels, cartes précises, préconstruits ; collection sans limite par deck, terrains de base gratuits ; decks de campagne = collection seulement ; partie campagne = type à part au salon ; exclusives de préconstruits : échange à 1 000 pièces ET petite chance en booster ; pas d'échange entre joueurs en v1 ; doublons convertis en pièces à l'ouverture ; cartes bannies gardées en collection (non jouables). Barème (100/200/300, doublons 2/5/20/40, booster 100, préco 1 000, exclusive 1 sur 6) = valeurs de départ de Claude, à régler dans un seul fichier.

## Étapes (cadrage) et état
| Étape | État |
|---|---|
| Données et tirage des boosters (`core/src/progression/`) | **Faite** (voir `docs/progression-boosters.md`) |
| Serveur central : collection, pièces, boutique, tirage côté serveur | **Faite** (`docs/progression-serveur.md`) |
| Parties campagne au salon, résultat déclaré (bots, égalité, abandon) | **Faite** côté hôte/serveur (`docs/progression-parties.md`) ; section « Parties » de l'appli branchée (PR 985) |
| Interface : deux espaces Campagne / Partie libre | **Faite** (PR 982) |
| Interface : Départ, Boutique, ouverture de booster, Collection | **Faite** (PR 986) |
| Éditeur de deck limité à la collection | **Fait** (section « Decks », salon Campagne : decks de Campagne seulement) ; import d'une liste avec cartes manquantes **fait** |
| Elo et classement | **Faite** (`docs/progression-elo.md`) : Elo serveur, bonus 300/400/500, bot conseillé, section Classement, écran de fin ; Elo des niveaux de bot provisoires en attendant la série de mesure |
| Renommage « campagne » → « benchmark » (bots) ; classement des préconstruits ; bot amélioré | À faire |

## À retenir pour la suite
- Les données (`editions.json`, ~1,6 Mo, ~0,5 Mo compressé) ne sont pas importées par `core` : le serveur et l'appli les importent eux-mêmes et les passent à `indexerBoosters`.
- Le tirage est à graine : le serveur choisit la graine et la garde avec le booster ouvert.
- La rareté d'une carte est celle de MTGJSON **dans l'édition** : une même carte peut changer de rareté d'une édition à l'autre (à décider pour le prix des doublons : rareté la plus haute ou celle de l'édition).
- Terrains de base : rareté `b`, à ne jamais payer ni compter comme doublon.

## Deux espaces dans l'appli (étape « deux espaces »)

- **Ouverte à tous les joueurs** depuis le 2026-12-26 (décision du user ; remise à zéro de la Campagne prévue si un problème trop gênant apparaît, `docs/progression-essai.md`). Plus d'interrupteur ni de raccourci.
- `screens/Accueil.tsx` : coquille des menus hors partie (refonte « façon Arena », maquette validée par le user) : interrupteur « Partie libre » / « Campagne » dans le bandeau noir (`accueil/Bandeau.tsx`, dernier espace mémorisé), pages de chaque mode, amis en ligne en menu déroulant (`components/OnlineMembers.tsx`), « Compte et réglages » (`accueil/PanneauReglages.tsx`), panneau « Jouer ». Ce qui tourne sur toutes les pages (tables, synchro, connexion) vit dans cette coquille. Refaits au style de la maquette : Decks, Boutique (`campagne/Boutique.tsx`), Collection (`campagne/Collection.tsx` + `collection.css` : éditions à gauche, « Mes éditions » par défaut ou « Toutes », classeur à droite). Restent : Classement, Historique (celui de Campagne demande un ajout au serveur).
- `screens/Campagne.tsx` : accueil de la Campagne et pages Départ, Collection, Boutique, Decks, Classement, « Connexion requise » sans serveur central. Les decks de la Campagne ne passent pas par `storage.getDecks()` (Partie libre).

## Écrans Départ, Boutique, Ouverture, Collection (`app/src/renderer/src/campagne/`)

- **Appels au serveur** : `CentralClient.campagne*` (core), route IPC unique `central:campagne` (main, paramètres vérifiés), méthodes `campagne*` de `window.magic.central`. Le client n'envoie jamais de prix ni de tirage.
- **Achat sans double débit** (`operations.ts`) : la demande reçoit un `opId` et est gardée dans le `localStorage` (clé par compte) avant l'envoi ; oubliée seulement quand le serveur répond pour de bon (réponse ou 4xx). Sans réponse (coupure, délai, 5xx), un bandeau propose « Renvoyer l'achat » avec le MÊME `opId` (le serveur rend `rejoue: true` sans débiter) ; une seule demande à la fois.
- **Données** : `editions.json` (2 Mo) est chargé à la première ouverture de la Collection (`donnees.ts`, import dynamique, fichier à part) ; les images, noms traduits, types, « commandant possible » et « géré par le moteur » viennent de Scryfall **par édition** (`cards:edition`, IPC main, 8 pages de 175 au plus, en cache) et du moteur (`supportOf`). Filtres de couleur, rareté, possession et nom : sans Scryfall (`logique.ts`, testé). Les filtres de type, commandant et moteur n'affichent rien tant que l'édition n'est pas chargée.
- **Zoom à l'ouverture** : les cartes de `Ouverture` (booster, préconstruit, carte à l'unité) s'agrandissent au survol (`Tuile` avec `zoomable`, `useHoverZoom`), une fois les images de l'édition chargées.
- **Voir un préconstruit avant de le prendre** (Départ et Boutique, `FichePrecon`) : « Voir les cartes » ouvre `DeckCardsModal` (`loadPreconCards`, `precons.ts`), commandant agrandi au survol. `cards:resolve` passe par `resolveEntries` (requêtes groupées) : ne jamais relire ligne par ligne, les numéros inconnus de Scryfall déclenchaient la limite de débit.
- **Pièges** : Scryfall est interrogé à petit débit (≈ 2 requêtes/s, une file) : une seule demande groupée pour tous les commandants d'un écran (`useCommandants`), préconstruits de la boutique affichés par 12, cartes de la collection par 60 (la suite arrive au défilement), éditions par 30. Les terrains de base n'entrent jamais en collection ni dans les totaux. « Nouveau » dans le classeur = carte entrée depuis la dernière fermeture de l'écran Collection (mémorisé par compte).
- **Test** : `app/e2e/campagne.spec.ts` (vrai serveur local, faux Discord) : `npm run build -w @magic-trims/app` puis `xvfb-run -a npx playwright test -c e2e/playwright.config.ts campagne` ; `CAPTURES_DIR=…` écrit les captures, `IMAGES_VIA_CURL=1` fait passer les images par curl quand Chromium n'a pas d'accès direct (proxy de l'environnement cloud).

## Decks de Campagne (interface)
- `core/src/progression/collection.ts` : `clesPossedees`, `estPossedee`, `cartesAbsentes` (même règle que le serveur : nom de face avant en minuscules, n'importe quelle impression, terrains de base gratuits).
- `app/renderer/src/campagne-decks.ts` (`useCampagneDecks`) charge collection et decks par IPC (`central:campagne*`, `CentralClient.*CampagneDeck`) ; rien n'est gardé dans les decks de la Partie libre.
- `components/CampagneDecks.tsx` : liste (`DeckBrowser` avec `single`, hauteur des lignes inchangée) + `DeckBuilder` avec la prop `campagne` : la recherche masque les cartes hors collection (case « Ma collection seulement » ; jusqu'à 8 pages Scryfall enchaînées d'office), l'ajout d'une carte absente est refusé, « À corriger » les liste, l'enregistrement passe par `PUT /api/campagne/decks/:id` (pas de brouillon local).
- `Lobby.tsx` : à une table `config.campagne`, seuls les decks de Campagne se choisissent (pas d'import ni de communauté, pas de mémorisation du dernier deck).
- **Deck de départ** : `useCampagneDecks` enregistre le préconstruit de départ comme deck de Campagne (`depart-<id>`) s'il n'y a jamais été (supprimé : pas recréé). **Bots** : au salon Campagne, « Ajouter un bot » tire un préconstruit au hasard (`drawBotDeck` : géré à 100 %, légal, sous la tranche de la table) ; pas de lancement seul à table. Test : `e2e/campagne-partie.spec.ts` (compte neuf → partie contre un bot, réseau nécessaire).
- **Import d'une liste** (`components/CampagneImport.tsx`, bouton « Importer une liste ») : lecture par `window.magic.importDeck` (Moxfield, Archidekt, deckstats, texte), puis `analyserImport` (`core/src/progression/collection.ts`, testé) : possédées / manquantes, pour chaque manquante éditions à boosters et préconstruits (`RechercheCartes.ouTrouver`), classés par nombre de cartes manquantes. Le deck créé garde **toute** la liste (décision du user). Les cartes à l'unité s'achètent depuis la Collection (pas d'achat direct depuis l'import, choix du user).
- **Deck incomplet** : le serveur central l'accepte à l'enregistrement ; il ne se joue pas (`DeckBrowser` prop `owned` : ligne grisée, cartes manquantes grisées dans `DeckCardsModal` et l'éditeur ; refus au salon, et par l'hôte `assertCampaignDeck`). Il devient jouable tout seul quand la collection a tout. La recherche de l'éditeur refuse toujours d'ajouter une carte absente. Un serveur maison pas à jour refuse encore l'enregistrement (message dédié).
- Test : `packages/app/e2e/campagne-decks.spec.ts` (faux serveur par IPC).

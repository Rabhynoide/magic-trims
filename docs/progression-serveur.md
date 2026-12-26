# Mode Campagne côté serveur : collection, pièces, boutique

Étape « serveur central » du mode Progression (`docs/connaissances/mode-progression.md`). Code : `packages/central/src/progression.ts` (logique et SQL), `progression-reglages.ts` (**tous les prix et gains**), routes `/api/campagne/…` dans `handler.ts`, formes partagées dans `core/src/progression/compte.ts`. Données chargées par `packages/serveur/src/progression.ts` (boosters + préconstruits embarqués dans l'image). Rien de visible pour les joueurs : aucune interface ne les appelle encore. Aucun changement de règles, `ENGINE_VERSION` inchangée.

## Stockage (SQLite, par compte Discord, comme les decks privés)
`prog_joueurs` (solde, préconstruit de départ), `prog_collection` (une ligne par carte, une ligne par carte ET par édition (clé = face avant en minuscules + code d'édition) ; terrains de base jamais stockés), `prog_mouvements` (journal des pièces), `prog_operations` (demandes déjà traitées), `prog_paiements` (gains de partie déjà versés), `campagne_decks` (decks de campagne, séparés de `account_decks`, même synchro entre appareils). **Migration** : tables ajoutées par `CREATE TABLE IF NOT EXISTS` au démarrage, rien n'est modifié ni supprimé ; le serveur maison (Watchtower) se met à jour sans action. Seul `reinitialiser` efface aussi ces tables.

## Opérations (toutes en transaction : tout ou rien)
- Départ : `POST /api/campagne/depart {opId, preconId}` (une fois ; liste = `PRECONS_DE_DEPART`, provisoire : les 16 préconstruits 100 % gérés).
- Boutique : `GET /api/campagne/boutique` ; `POST …/boutique/booster {opId, edition?}` (sans édition : tirée au hasard par le serveur, 100 ; avec : 150), `…/carte {opId, nom}`, `…/precon {opId, preconId}`. Le serveur choisit la graine et tire (`tirerBooster`).
- **Collection par édition** : la même carte d'une autre édition est une nouvelle entrée, jamais un doublon ; seul un second exemplaire de la même carte dans la même édition est un doublon. Pour construire un deck, une édition quelconque suffit ; les cartes d'un préconstruit entrent avec l'édition du préconstruit ; les variantes d'illustration d'une même édition comptent pour une.
- Doublon (même carte, même édition) : converti en pièces selon la rareté de l'exemplaire (2 / 5 / 20 / 40). Carte à l'unité (`{opId, nom, edition}`) : prix de sa rareté dans l'édition choisie (50 / 100 / 500 / 1 000) ; carte d'un préconstruit sans rareté connue : `RARETE_SANS_EDITION` (rare). Rareté « spéciale » = rare.
- Lecture : `GET /api/campagne` (état, pièces, préconstruits de départ, tarifs), `…/collection`, `…/mouvements`.
- Decks de campagne : `GET/PUT/DELETE /api/campagne/decks[/id]` ; un `PUT` est refusé (422, liste des cartes manquantes) si une carte n'est pas en collection (terrains de base exceptés).
- **Sans solde négatif ni double achat** : contrôle du solde + `CHECK (pieces >= 0)` ; chaque achat porte un `opId` choisi par l'appli : le renvoyer rend le même résultat (`rejoue: true`) sans rien débiter ; le réutiliser pour une autre demande est refusé (409).
- Gains : `ProgressionStore.verserGains({ id, joueurs, bots })`, **appelé par le serveur** (le salon, étape suivante), jamais par l'appli. Au plus une fois par (partie, joueur). Barème dans `GAINS` : entre joueurs 300 / 400 / 500 selon l'écart d'Elo moyen des adversaires (moins de 100 : 300 ; de 100 à 200 : 400 ; plus de 200 : 500) et 100 en défaite ; un seul humain contre bots : 100 à 250 selon le niveau le plus fort, 50 en défaite ; abandon 0.

## Approximations et choix à revoir
0 pièce au départ, rareté des cartes sans édition à boosters, tirage uniforme de l'édition d'un booster « au hasard », terrains de base absents de la collection (comptés gratuits partout).

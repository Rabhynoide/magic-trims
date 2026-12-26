# Mode Progression (nom de code ; le produit s'appellera « Campagne »)

Dans le code, « campagne » désigne encore les tests bot contre bot (`scripts/bots/campagne.mts`, `mesure-campagne.ts`) : le nouveau mode s'appelle **progression** (`packages/core/src/progression/`) jusqu'au renommage des campagnes de bots en « benchmark ».

## Décisions du user (cadrage du 2026-12-26)
En ligne obligatoire ; préconstruit de départ au choix (ses cartes entrent dans la collection) ; pièces à chaque partie (plus pour une victoire), abandon = 0, 3 joueurs ou plus : 300 au vainqueur et 100 aux autres ; boutique = boosters réels, cartes précises, préconstruits ; collection sans limite par deck, terrains de base gratuits ; decks de campagne = collection seulement ; partie campagne = type à part au salon ; exclusives de préconstruits : échange à 1 000 pièces ET petite chance en booster ; pas d'échange entre joueurs en v1 ; doublons convertis en pièces à l'ouverture ; cartes bannies gardées en collection (non jouables). Barème (100/200/300, doublons 2/5/20/40, booster 100, préco 1 000, exclusive 1 sur 6) = valeurs de départ de Claude, à régler dans un seul fichier.

## Étapes (cadrage) et état
| Étape | État |
|---|---|
| Données et tirage des boosters (`core/src/progression/`) | **Faite** (voir `docs/progression-boosters.md`) |
| Serveur central : collection, pièces, boutique, tirage côté serveur | **Faite** (`docs/progression-serveur.md`) |
| Parties campagne au salon, résultat déclaré (bots, égalité, abandon) | **Faite** côté hôte/serveur (`docs/progression-parties.md`) ; interface : à brancher (section « Parties » de l'appli) |
| Interface : deux espaces Campagne / Partie libre, boutique, collection | À faire |
| Éditeur de deck limité à la collection | À faire |
| Elo et classement | À faire |
| Renommage « campagne » → « benchmark » (bots) ; classement des préconstruits ; bot amélioré | À faire |

## À retenir pour la suite
- Les données (`editions.json`, ~1,6 Mo, ~0,5 Mo compressé) ne sont pas importées par `core` : le serveur et l'appli les importent eux-mêmes et les passent à `indexerBoosters`.
- Le tirage est à graine : le serveur choisit la graine et la garde avec le booster ouvert.
- La rareté d'une carte est celle de MTGJSON **dans l'édition** : une même carte peut changer de rareté d'une édition à l'autre (à décider pour le prix des doublons : rareté la plus haute ou celle de l'édition).
- Terrains de base : rareté `b`, à ne jamais payer ni compter comme doublon.

## Deux espaces dans l'appli (étape « deux espaces »)

- `packages/app/src/renderer/src/espaces.ts` : interrupteur unique `CAMPAGNE_OUVERTE_A_TOUS` (false tant que la Campagne n'est pas jouable). Pour tester en local : `localStorage.setItem("magic-trims.campagne", "1")` puis relancer.
- `screens/Accueil.tsx` : si l'interrupteur est éteint, rend l'ancien `Home` sans aucun sélecteur ; sinon onglets « Partie libre » / « Campagne » (dernier espace mémorisé).
- `screens/Campagne.tsx` : structure d'accueil (Départ, Collection, Boutique, Decks, Parties, Classement), écrans vides à remplir ; « Connexion requise » sans serveur central. Les decks de la Campagne ne passent pas par `storage.getDecks()` (Partie libre).

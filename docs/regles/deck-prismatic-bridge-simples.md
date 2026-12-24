# Deck The Prismatic Bridge : cartes simples

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Quinze cartes simples (fil Sonnet) ; les délicates sont dans `deck-prismatic-bridge-delicates.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 727 « Restart the game, leaving in exile all non-Aura permanent cards exiled with Karn Liberated. Then put those cards onto the battlefield under your control » (Karn Liberated −14) | P | `restartGame` (`spell-exec/lancer-jouer.ts`) pose `g.restartPending`, exécuté en fin de résolution par `performRestart` (`reducer-restart.ts`) : nouvelles instances, PV et mains refaits, mulligan, le contrôleur joue en premier ; les cartes laissées en exil arrivent une fois les mains gardées (`finishRestart`, 727.4), sans mal d'invocation ; chaque carte revient telle qu'imprimée (copie, niveau de Classe et Salle défaits, 400.7) | sous-parties, plan de jeu, initiative et monarque non traités | #231 |
| 606.3 / 117.1 « You may activate loyalty abilities of … any time you could cast an instant » (The Wandering Emperor ; emblème de Teferi, Temporal Archmage) | R | statique `loyaltyAtInstant` (`statics-divers.ts`), lu par `reducer-activation.ts` ; l'emblème est maintenant appliqué (avant : texte ignoré) | | |
| 606.3 « You may activate … two more times this turn » (Comet, Stellar Pup) | R | `extraLoyaltySelf` (`card.extraLoyalty`) | | |
| 608.2d / 120.3 dégâts de Comet : la cible est choisie à la résolution | R | `selfCounterDamageChoice` (`askReplacementChoice`) | le bot prend le premier adversaire | |
| 613.1f « has all loyalty abilities of all other planeswalkers on the battlefield » (Nicol Bolas, Dragon-God) | R | `imprintAbilities.loyaltyOfOthers` (`layers.ts`) | | |
| 701.20 / 400.7 « Exile target player's library … shuffle their hand into their library » (Jace −12), « put it third from the top » (Teferi −3), « the exiled card back in hand » (Ugin the Ineffable) | R | `exileLibraryShuffleHand`, `permanentToLibrary.position`, `TokenSpec.linkExiledCard` | | |
| 701.9 / 608.2d « each opponent … discards / exiles a card from hand or a permanent » (Liliana of the Veil −2 ; −6 en deux tas), Vraska +2, Atraxa +1 | R | `discardPlayers.exile/orPermanent`, `separatePermanentsSacrifice`, `revealPerType.allTypes` | | |
| 107.3 « X » d'une capacité de loyauté : « exile each permanent with mana value X or less that's one or more colors » (Ugin, the Spirit Dragon −X) | R | `withX` (`spell-exec/context.ts`), filtre `colored` | | |
| 608.2c « draw seven cards, then put up to seven permanent cards from your hand onto the battlefield » (Ugin, the Spirit Dragon −10) | R | `putFromHand.drawFirst` (pioche avant le choix) |  | |

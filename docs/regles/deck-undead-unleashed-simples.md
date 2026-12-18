# Deck Undead Unleashed (cartes simples)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Les cartes délicates sont dans `deck-undead-unleashed-delicates.md`. Tests : `packages/core/test/undead-unleashed-simples.test.ts`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 107.1 / 608.2h « where X is the number of … cards in target player's graveyard », « for each … that player controls », « half the number of …, rounded down/up » : Corpse Augur, Dark Salvation, Endless Ranks of the Dead | R | `parseFactoredQuantity` (`effects-quantities.ts`), `quantityOf` (`effects-variable.ts`), `resolveAmount` (`effects-match.ts`) | | #70 |
| 401.4 / 608.2 « put all … into their owners' libraries, each on top or bottom in any order » : Aetherspouts | R | `groupToLibraryChoice` (`spell-exec/bibliotheque.ts`) | les ordres sont demandés carte par carte, l'un après l'autre | #70 |
| 701.19 « return a creature card at random from your graveyard » : Tomb Tyrant | R | `returnRandomFromGraveyard` (`lecteurs/cimetiere-bibliotheque.ts`) | | #70 |
| 702.0 / 118.8 coût additionnel « exile any number of creature cards from your graveyard » (réduction du coût) : Gorex, the Tombshell | R | `exileCostReduction` (`reducer-marqueurs.ts`), `reducer-actions-lancer.ts`, `menus/jouer.ts` | lien « exilée avec » par instance (400.7 non réinitialisé) | #70 |
| 601.2 / 604.2 « you may cast Zombie creature spells from your graveyard » : Gisa and Geralf | R | `playFromGraveyard.spellSubtype` (`statics-zones-de-jeu.ts`) | | #61 |
| 608.2c « exile N cards … the total power of the cards exiled this way » : Stitcher Geralf. « return the exiled cards to the battlefield » : Prowling Geistcatcher | R | `exileFromThisWay`, `returnExiledToBattlefield`, `exiledPower` | puissance imprimée de la carte exilée | #70 |
| 701.20 / 608.2 « you may discard your hand. If you do, draw that many cards » ; « if that creature was a token » : Forgotten Creation, Prowling Geistcatcher | R | `discardHandDraw.optional`, `ifEventToken` | | #70 |
| 701.20 / 108.4 « reveal cards until … gain control … put the rest into your graveyard » : Curse of Unbinding | R | `revealUntil.takeControl` / `restGraveyard` (`spell-exec/bibliotheque.ts`) | | #70 |
| 608.2 / 613 « each player returns a creature card from their graveyard … it's a black Zombie in addition » : Ghouls' Night Out | R | `reanimateEachPlayer` (`spell-exec/bibliotheque.ts`) | | #70 |

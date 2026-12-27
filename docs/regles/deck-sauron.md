# Deck Sauron, the Dark Lord

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 702.21 « Ward—Sacrifice a legendary artifact or legendary creature » (Sauron) | R | `parseWard` |  | #70 |
| 701.54 « Whenever the Ring tempts you, you may discard your hand. If you do, draw four cards » (main vide comprise) | R | `discardHandDraw.pioche` |  |  |
| 611.2c « Permanents your opponents control lose hexproof and indestructible » (Shadowspear) | R | `grantAll.lose` (`effects-pump.ts`) |  |  |
| 101.2 « You may cast this card from your graveyard, but not from anywhere else » ; « you may cast Knight spells from your graveyard » (Haakon) | R | `castOnlyFromGraveyard`, `playFromGraveyard.once:"always"` |  | #52 |
| 608.2d « Choose up to two creatures, then destroy the rest » (Mount Doom) : sans ciblage, au choix à la résolution | R | `choisirPermanents.tous`, `destroyAll.exceptChosen` |  |  |
| 608.2d / 509.1b « can't be blocked by creatures that player controls » (The Black Gate) | R | `unblockableByMostLife`, `CANT_BE_BLOCKED_BY_PLAYER_PREFIX` |  |  |
| 700.3 deux tas, un face cachée (Riddles in the Dark) | R | `facePiles.rest` |  | #51 |
| 601.2c une carte de créature par cimetière, arrivées en Zombies (Afterlife from the Loam) | P | `reanimateTargets.creatureTypes` | les cartes arrivent l'une après l'autre et non en même temps (603.6a), comme les autres réanimations multiples | #52 |

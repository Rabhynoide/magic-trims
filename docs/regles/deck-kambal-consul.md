# Deck Kambal, Consul of Allocation

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 614.12 « Permanents enter tapped » (Orb of Dreams, s'applique à elle-même) | R | `entersTappedByOthers` (`statics-couts-alternatifs.ts`) | | #52 |
| 101.2 « can't … after doing / while most permanents » (Angelic Arbiter, Damping Engine) | P | `cantAfterDoing`, `mostPermanentsBan` (`statics-restrictions.ts`), `offerIgnoreMostPermanents` (`reducer-permanents.ts`) | le bot ne sacrifie jamais | #52 |
| 701.16 / 117 nom de carte choisi (Nevermore, Phyrexian Revoker) | P | `cantCastChosenName`, `cantActivateChosenName`, `nomParDefaut` (`reducer-zones.ts`) | choix du bot par défaut | #52 |
| 103.5 révélation en main de départ (Chancellor of the Annex) | P | `openingHandReveal` (`reducer-actions-partie.ts`) | acceptée par défaut en simulation | #52 |
| 614.10 / 500.8 « skips their next turn » (Lethal Vapors) | R | `skipNextTurn`, `skipTurns` (`reducer-tour.ts`) | | #52 |
| 701.17 sacrifice d'un type choisi (World Queller), moitié arrondie (Curse of the Cabal), « sacrifices the rest » détruit (Divine Reckoning) | P | `sacrificeChosenType` (`spell-exec/retrait.ts`), `sacrificeMany.roundDown`, `sacrificeKeep.destroy` | types de permanent seulement | #70 |
| 702.62 capacité imprimée d'une carte suspendue (Curse of the Cabal) | R | `selfSuspended`, `exiledOnly` (`triggers-permanents.ts`), `reducer-declencheurs.ts` | | #52 |
| 700.4 « destroyed by a spell or ability » (Karmic Justice) | P | `destroyedBy` (`spell-exec/context.ts`, `triggers-evenements.ts`) | destructions par `destroy()` seulement | #82 |

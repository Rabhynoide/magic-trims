# Deck Kaalia of the Vast (cartes simples)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Isshin, Two Heavens as One (délicate) est traitée dans un autre fil.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 508.1c « This creature can only attack alone » : Master of Cruelties | R | statique `onlyAttackAlone` (`statics-lecture.ts`), `canOnlyAttackAlone` (`combat.ts`), refus dans `declareAttackers` (`reducer-actions-combat.ts`) | | #76 |
| 603.2 « Whenever this creature attacks a player and isn't blocked, that player's life total becomes 1. This creature assigns no combat damage this combat. » : Master of Cruelties | P | condition `unblocked` + `playerOnly` (`trigger-pieces.ts`), `setLife` (« that player's »), pseudo-mot-clé `ASSIGNS_NO_DAMAGE` (`effects-pump.ts`, `combatDamagePower`) | « this combat » est lu « jusqu'à la fin du tour » : une seconde phase de combat du même tour n'assigne rien non plus | #76 |
| 119.5 / 510.1a total de vie fixé à 1, blessures non assignées (pas une prévention) | R | `setLife`, `combatDamagePower` | | #76 |
| 701.18 « Exile all opponents' graveyards » : Kaya's Guile | R | `effects-trigger.ts` (`exileGraveyard` pour `opponents`) | | #52 |
| 702.42 Intrication avec « Choose two » : le nombre habituel de modes, ou tous en payant le coût d'intrication : Kaya's Guile | R | `checkModes` (`reducer-sorts.ts`), `modesCost` (`effects-match.ts`) | | #52 |
| 701.6 « Counter target spell that targets you » : Dawn Charm | R | `targetsYouPlayer` (`TargetSpec`, `effects-match.ts`), `lecteurs/contresorts-dernier-recours.ts` | | #60 |
| 701.21 « Each opponent sacrifices a creature with the greatest power among creatures that player controls » : Crackling Doom | R | `sacrificeMany.greatestPower` (`effects-subject.ts`, `reducer-choix-chacun.ts`) : l'adversaire choisit parmi les créatures de plus grande force | | #60 |
| 113.6 / 603.4 « At the beginning of your upkeep, if ~ is in your graveyard or on the battlefield, you may gain 1 life » : Firemane Angel | P | `fromGraveyard` + `alsoOnBattlefield` (`triggers-permanents.ts`, `reducer-declencheurs.ts`) | la condition d'intervention (603.4) n'est pas revérifiée à la résolution : la carte a pu changer de zone entre-temps | #52 |
| 107.4 / 702.? « Converge » : X = nombre de couleurs de mana dépensées pour lancer ~ : Painful Truths | R | quantité `colorsSpent` (`effects-variable.ts`, `spell-exec/context.ts`) | | #50 |
| 706.2 « Roll a d20. You create a number of … tokens equal to the result » : Ancient Gold Dragon | R | quantité `dieRoll` (`effects-variable.ts`, `spell-exec/context.ts`) | | #54 |
| 603.2 « For each creature card in your graveyard, create a 2/2 … token with menace » : Bladewing, Deathless Tyrant | R | `effects-quantities.ts` (quantité en facteur, phrase inversée) | | #50 |
| 508.4 « put … onto the battlefield tapped and attacking that opponent » : Kaalia of the Vast | R | `putFromHand.sameDefender` (`lecteurs/couts-cibles.ts`, `spell-exec/bibliotheque.ts`), déclencheur `attacks an opponent` (`trigger-pieces.ts`, `playerOnly`) | | #57 |
| 701.20 / 401.4 « look at the top six cards … reveal an Angel card, a Demon card, and/or a Dragon card … the rest on the bottom in a random order » : Kaalia, Zenith Seeker | R | `parseDigPicks` (`effects-filters.ts`) : une prise facultative par sous-type | | #51 |
| 118.9 / 903.8 « cast your commander from the command zone without paying its mana cost » : Geode Golem | R | `castCommanderFree` (`spell-exec/lancer-jouer.ts`), `castPermission.fromCommand` ; la taxe de commandant reste due (118.8) | | #57 |
| 118.9 « You may pay {W} and tap four untapped creatures you control with flying rather than pay this spell's mana cost » : Sephara, Sky's Blade | R | `alternativeTap` (`lecteurs/conditions.ts`), action `altTap` (`reducer-actions-lancer.ts`, menu `jouer.ts`, bot `ia/coups.ts`), `printedAlternativeLine` (coût alternatif imprimé d'un permanent) | | #60 |

# Deck Wilhelt, the Rotcleaver (cartes délicates)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Fil Opus ; les cartes simples sont traitées dans un autre fil.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 707.9b / 205.1a « copy of it, except it's a 4/4 black Zombie » : force et endurance de base, couleur noire et type de créature Zombie remplacent les anciens (les sous-types d'artefact, d'enchantement et de terrain restent) ; 707.9d les capacités caractéristiques (Changeling, Devoid, */*) ne sont pas copiées : The Scarab God, God-Pharaoh's Gift, Croaking Counterpart | R | `parseCopyExcept` (`effects-helpers.ts`, `setCreatureTypes`), `copyDataWith` (`reducer-marqueurs.ts`) | | #66 |
| 608.2c « Exile target creature card … Create a token that's a copy of it » : la copie est celle de la carte ciblée exilée (pas la carte d'un événement) : The Scarab God, Lazotep Quarry, Blastoneuron, Soul Separator, Restore Relic | R | `lecteurs/copies.ts` (`copyEventCard.target`), `spell-exec/copies.ts` | | #66 |
| 707.2 « copies of the sacrificed creature » : valeurs copiables de la créature sacrifiée pour le coût (une copie sacrifiée donne ce qu'elle copiait, exceptions comprises ; face cachée, la 2/2 sans nom) : Cleaver Skaab | R | `reducer-activation.ts` (`eventDataId` = `copiable`), `copyEventCard.count` | | #66 |
| 608.2h « each opponent loses X life and you scry X, where X is the number of Zombies you control » : un seul X compté à la résolution, perte de vie puis regard : The Scarab God | R | `lecteurs/regard-melange.ts`, regard tardif `startLateSurveil` (`spell-exec/bibliotheque.ts`) | | #50 |
| 115.3 / 608.2b « Choose two target creature cards in your graveyard. Sacrifice a creature. If you do, return the chosen cards to the battlefield tapped » : deux cibles exactement ; une cible illégale n'empêche pas l'autre ; rien ne revient sans sacrifice : Victimize | R | `lecteurs/conditions.ts` (`chosenGroup`, `ifPaid`), sacrifice → `optionalDone` (`spell-exec/retrait.ts`) | | #84 |

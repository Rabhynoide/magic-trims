# Deck Kaalia of the Vast V2

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 702.48 Offrande (« Artifact offering », Blast-Furnace Hellkite) : sacrifier un permanent de la qualité voulue en coût supplémentaire facultatif, le coût total baisse de son coût de mana (générique pour générique, coloré pour le même mana puis générique, 118.7), le sort se lance à vitesse d'éphémère | P | `castSpell.offering` (`reducer-actions-lancer.ts`), mot-clé lu par `effects-support.ts` / `HARMLESS`, menu « avec offrande » (`menus/jouer.ts`) | symbole hybride ou phyrexien du permanent sacrifié compté pour {1} générique ; le bot ne l'utilise pas | #231 |
| 506.3 / 604.1 « Creatures attacking your opponents have double strike » | R | `PermFilter.attackingOpponents` (`statics-filtres.ts`, `statics-comptage.ts`) : un joueur adverse attaqué, pas un planeswalker | | #60 |
| 601.2f / 118.8 « Spells your opponents cast that target this creature cost an additional 3 life to cast » (Terror of the Peaks) | R | `costReduction.extraLife` (`statics-lecture.ts`, `costReductions`), payé avec le coût dans `castSpell` | | #70 |
| 115.1 / 601.2c « exile up to three other target creatures from the battlefield and/or creature cards from graveyards » (Angel of Serenity), « return the exiled cards to their owners' hands » | R | `lecteurs/combat-controle.ts` (cibles avec `permanent` et `graveyard`), `returnExiledToHand` (cartes liées par `exiledWith`, 607.2a) | | #52, #67 |
| 115.3 « 4 damage to any target and 3 damage to each of up to two other targets » (Drakuseth) | R | `lecteurs/degats.ts` (`otherThanPrevious`, `distinct`, `upTo`) | | #70 |
| 608.2c / 701.17 « exile cards from the top of your library until you exile a nonland card, then put that card into your hand. If its mana value is 4 or greater, repeat this process. … 1 damage to you for each card put into your hand this way » (Demonlord Belzenlok) | R | `repeatProcess.ifThisWay` (`ThisWay.minManaValue`), `ThisWay.cumul` (`EffectState.repetees`) | | #51 |
| 608.2c / 101.4 « target opponent may sacrifice two nonland, nontoken permanents of their choice. If they don't, you draw two cards » (Rakdos) | R | `playersMaySacrifice` sur une cible, suite `ifPaid: false` (`lecteurs/combat-controle.ts`, `triggers-corps.ts`) | | #70 |
| 702.16e / 608.2e « Fateful hour — If you have 5 or less life, instead you and each permanent you control gain protection from the color of your choice » (Faith's Shield) | P | `ifCond` niée (`lecteurs/conditions.ts`), `grantAll.andYou`, `PlayerState.protectionFrom` (`combat.ts` `playerProtectedFrom`, `effects-match.ts`, `statics-degats.ts`) | protection du joueur : ciblage et blessures seulement | #60 |
| 608.2c « If X is 4 or more, destroy all artifacts » (Subterranean Tremors) | R | `lecteurs/compteurs-reflexes.ts` (`ifXAtLeast`) | | #70 |

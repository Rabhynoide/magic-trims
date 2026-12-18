# Deck Rakdos, the Showstopper (cartes simples)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Les cartes délicates (Abyssal Harvester, Ardyn, Captive Audience, Impulsive Maneuvers, Krark, Krark's Thumb, Mirror March, The Darkness Crystal, Valgavoth) sont traitées dans un autre fil. Tests : `packages/core/test/rakdos-simples.test.ts`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 603.4 « At the beginning of your upkeep, if you control four or more Demons with different names, you win the game » : Liliana's Contract | R | compte `namedPermanents` (`statics-comptage.ts`, `statics-conditions.ts`), `winIf.always` (`effects-trigger.ts`) | | #70 |
| 603.4 « if this enchantment has ten or more luck counters on it, you win the game » : Chance Encounter | R | `ifState.selfCounters` accepte « this enchantment / creature… » (`triggers-permanents.ts`) | | |
| 608.2c « Then if you have 10 or less life, put a +1/+1 counter on this creature » (condition vérifiée à la résolution, après la blessure) : Spawn of Mayhem | R | `ifCond` (`lecteurs/conditions.ts`) | | #76 |

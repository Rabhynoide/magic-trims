# Deck Hail, Caesar (Caesar, Legion's Emperor, PR 461, 473, 478 et suivantes)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Escouade (702.157) et enrôlement (702.154) : `docs/regles/priorite-et-pile.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 701.21a sacrifier « a tenth of the creatures they control …, rounded up » (Legate Lanius) | R | `sacrificeMany.fraction` (`effects-subject.ts`), choix du joueur sur ceil(n / fraction) (`reducer.ts`) | | |
| 702.33 multikicker : « up to X target …, where X is the number of times ~ was kicked » (Marshal's Anthem) | R | `TargetSpec.maxKicks`, `kickedTargetSpecs` (`assignAbilityTargets`, `chooseTargets`) | | |
| 700.2 « choose one that hasn't been chosen » sur une capacité activée (Survivor's Med Kit) ; 122.8 « loses all rad counters » | P | `modes.exclusive`, `playerCounters.loseAll` (`bibliotheque.ts`) | le mode d'une capacité activée est choisi à la résolution et non à l'activation (602.2b), comportement existant du moteur | |
| « Remove N counters from among permanents you control. When you do, … » (Overseer of Vault 76, 603.12) | R | `removeCountersAmong` (`jetons-marqueurs.ts`, choix des permanents par le joueur), réflexe `afterCost` | | |
| « Sacrifices a creature … You create X tokens, where X is that creature's toughness » (Entrapment Maneuver, 608.2h) | R | `state.sacrificedStats` (`retrait.ts`), quantité `sacrificed` | | |
| « another Human died under your control this turn » (White Glove Gourmand) | R | compte `diedThisTurn` (`statics.ts`), condition d'intervention 603.4 | | |
| « its owner » (Yes Man) | R | `Who` « owner » (`effects-subject.ts`, `context.ts`) | | |

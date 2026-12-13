# Deck Tyranid Swarm (The Swarmlord : cartes simples)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 702.156 Ravenous (X marqueurs à l'arrivée, pioche si X ≥ 5) | R | `statics-lecture.ts` (`entersWithCounters` X), `triggers-permanents.ts` | | |
| 508.1d « target creature attacks target opponent this turn if able » (Ravener) | R | `forceAttackPlayer`, `forcedPlayerAttackFor`, `bot.ts` | | |
| 601.2b coût additionnel facultatif « retire n marqueurs +1/+1 de tes créatures », {2} de moins par marqueur (Hierophant Bio-Titan) | R | `castSpell` `counterCost`, `counterCostReduction` | pas encore proposé dans l'interface (action seule, le bot ne l'utilise pas) | |
| 613.1f Toxicrene : perd ses capacités, puis reçoit les siennes | R | `layered.grantText`, `layers.ts` | | |
| 603.4 « if a creature entered under your / an opponent's control this turn » ; 700.4 marqueurs dans la dernière information connue | R | `statics-conditions.ts`, `trigger-pieces.ts` | | |
| 106.12 mana « seulement pour les coûts contenant {X} » (Nexos) et marqueur sur la créature (Biophagus) | P | `ManaRestriction.xCost`, `manaRider creatureCounter` | le moteur ne laisse pas choisir quel mana est dépensé | |

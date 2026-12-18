# Deck Baldin, Century Herdmaster (cartes délicates)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Fil Opus ; les cartes simples sont traitées dans un autre fil.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 603.4 « When ~ enters, if he/she was cast, … » : Anti-Venom, Horrifying Healer (pronoms du personnage, comme « if it was cast ») | R | condition `ifCast` (`triggers-permanents.ts`) | | #52 |
| 615.1a / 615.5 / 615.12 « If damage would be dealt to ~, prevent that damage and put that many +1/+1 counters on him » : Anti-Venom (aussi Panther Habit sur la créature équipée) | R | statique `damageToCounters` (`self`), `modifyDamage` (`statics-degats.ts`) | « that many » = blessures prévenues : aucune quand elles ne peuvent pas être prévenues (615.12) ; corrigé aussi pour Panther Habit | #65 |
| 115.1 / 608.2b « Choose up to four target creature cards in your graveyard that were put there from the battlefield this turn. Return them to the battlefield. » : Continue? | R | `graveyardCards` vers le champ (`lecteurs/cimetiere-bibliotheque.ts`), filtre `fromBattlefieldThisTurn` | les cartes arrivent l'une après l'autre (pas d'effet visible tant qu'aucun déclencheur ne compte les arrivées simultanées) | #84 |
| 702.3b « Wall creatures can attack as though they didn't have defender » : Rolling Stones (aussi « Creatures you control can attack as though they didn't have defender ») | R | seigneur `anthem` avec `CAN_ATTACK_DESPITE_DEFENDER` (`statics-filtres.ts`), `defenderBlocksAttack` (`combat.ts`) | | #60 |

# Deck Creative Energy (Satya, Aetherflux Genius, PR 372)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 107.14 / 122.1b énergie : « you get N {E} », « that many {E} », « an amount of {E} equal to », coûts « Pay N {E} » / « Pay X {E} » | R | `gainEnergy`, `spendEnergy` (`reducer.ts`), `playerCounters` énergie, `ActivationCost.energy` / `energyX` | | |
| 614.1a / 616.1 remplacements d'énergie (Aether Refinery : « twice that many », Izzet Generatorium : « that many plus one ») ; le joueur qui reçoit choisit l'ordre | R | statique `energyModify`, `gainEnergy` → `resolveReplacements` | | |
| « you may pay N {E}. If you do / When you do » (choix au moment où l'effet s'applique, 608.2c) | R | effet `payEnergy` (`askReplacementChoice` dans `bibliotheque.ts`), `Effect.ifPaid` / `ifNotPaid`, réflexe `afterCost` | les {E} reçus plus tôt dans la résolution comptent, quelle que soit leur quantité (PR 393) | #231 |
| « {E} you've paid or lost this turn » (Blaster Hulk, Izzet Generatorium) | P | `PlayerState.energySpent`, `energySpentThisTurn` | seule l'énergie payée compte (aucun effet du moteur ne fait perdre de l'énergie sans la payer) | #231 |
| 608.2g lancer un sort parmi les cartes regardées, depuis la bibliothèque (Aetherworks Marvel) | R | `DigPick.to: "cast"`, `castPermission.fromLibrary`, `pendingCast` (`randomBottom`) | la carte refusée est mêlée au hasard aux autres cartes du dessous (aussi pour la cascade, 702.85a, PR 386) | #231 |
| 118.9 coût alternatif en {E} égal à la valeur de mana (Amped Raptor) | R | `castThatExiledFree.energyForMv`, `castPermission.energyForMv` | | |
| « target opponent may have you A. If the player doesn't, B » (Combustible Gearhulk) | R | `villainousChoice.notVillainous` (pas de 701.55c), quantité `milledMv` | | |
| 707.2 / 707.10 copies : « each other token you control becomes a copy of that token » (choisi à la résolution, après le jeton créé), jeton copie « tapped and attacking », « except it has this ability and "…" » | P | `othersBecomeCopy.chosen` / `others` / `forever`, `copyTarget.attacking`, `parseCopyExcept` | jeton « tapped and attacking » : joueur attaqué choisi par son contrôleur (508.4, PR 385) | #231 |
| 702.144 démonstration (conférée : Silverquill Lecturer) | R | `grantSpellKeyword`, déclencheur de démonstration (`copySpell.chooseOpponent`) | l'adversaire qui copie est choisi à la résolution, après la première copie (PR 391) ; le mot-clé imprimé sur un sort n'est pas lu seul | #231 |
| 702.133 jump-start conféré jusqu'à la fin du tour (Filigree Racer) | R | `grantJumpStart`, `card.jumpStartTurn` | | |
| 120.4a surplus de blessures (« excess damage », Overclocked Electromancer) | R | `applyRoutedCombatHit` (`excess` de l'événement `damageDealt`), condition `dealsDamage.excess` | | |
| 701.23 « You may search your library … then shuffle » (Demolition Field), « Its controller may search … » (Path to Exile) | R | `search.may`, `searchMayKey` / `searchDeclined` (`reducer-choix-recherche.ts`, mélange sauté dans `spell-exec/bibliotheque.ts`) | la question « chercher ou non » n'est posée que si une carte de la bibliothèque est connue (révélée, dessus révélé ou regardable) : sinon chercher sans rien prendre puis mélanger revient au même (PR 810) | |
| « Then if you cast it from your hand, … » (Amped Raptor) | P | `Effect.ifCastFromHand` (historique des sorts lancés ce tour) | lu dans l'historique du tour : un permanent arrivé d'un sort lancé un tour plus tôt ne compte pas | #231 |


# Deck Delina, Wild Mage (cartes simples, PR 409)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 603.2d doubleurs de déclencheurs d'arrivée (Panharmonicon : artefact ou créature ; Harmonic Prodigy : Mage / Shaman, une fois de plus) | R | `triggerDoubler.enteringTypes` / `subtypes`, `extraTriggers` (reducer.ts) | | |
| 119.7 « Players can't gain life » (Sunspine Lynx) ; « Damage can't be prevented » | R | statiques `playersCantGainLife`, `allDamageUnpreventable` | | |
| 702.75 hideaway : regarder les N cartes du dessus, en cacher une face cachée, le reste dessous | R | `hideaway` / `playHideaway` (bibliotheque.ts, lancer-jouer.ts), déclencheur de mot-clé (triggers.ts) | jouer le terrain caché exige d'être le joueur actif avec une action de terrain libre (305.2) | |
| 702.185 distorsion (warp) : lancer pour le coût de distorsion, exil à la fin du tour, relançable ensuite | R | `castAlt "warp"`, `entered.warped`, exil retardé (retrait.ts), `castPermission.warped` | | |
| 701.20 « reveal cards until … that shares a type » (Wild Magic Surge), jetons, blessures aux adversaires selon la carte (Aspiring Champion) | R | `revealUntil.sharesTypeWith`, `revealedDamagesOpponents` | l'auto-sacrifice « If you do » est approché si la créature a déjà quitté le champ | |
| 601.2 « cast … from among those cards » (Mindclaw), Imperial Recruiter (cherche une créature de force ≤ 2) | R | `castFromHandFree.revealedOf`, `search.stat` | | |
| 107.1b blessures réparties « twice X » (Shatterskull Smashing) | P | `damageDivided.doubleIfXAtLeast` | les blessures doublées sont réparties par paquets de 2 | |
| 122.5 déplacer un marqueur de la source vers une cible (Diamond City) ; condition « two or more creatures entered this turn » | R | `moveCounterSelfToTarget`, `creaturesEnteredThisTurn` | | |
| 701.43 épuiser comme coût d'une capacité de mana (Arena of Glory), mana qui donne la célérité à la créature lancée | R | `ActivationCost.exert`, `manaRider "creatureHaste"`, `enterHaste` | le joueur ne choisit pas quel mana il dépense : celui qui donne la célérité sert d'abord pour un sort de créature | |
| 700.2 « choose one that hasn't been chosen this turn » (Parapet Thrasher) | R | `modes.exclusiveThisTurn`, `modesChosenTurn` | | |
| 508.1b / 508.4 Port Razer : « can't attack the same player again this turn » ; Star Athlete : le contrôleur de la cible choisit (sacrifice ou blessures) | R | `cantAttackAgain`, `attackedPlayers` ; `sacrificeOrDamage` (`askReplacementChoice`) | Port Razer : repose sur l'identifiant du défenseur | |


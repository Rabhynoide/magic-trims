# Cartes qui manquaient seules à un préconstruit (lot « simples »)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 201.5a / 701.14 capacité donnée qui nomme celui qui la donne (Grothama) ; 608.2h blessures reçues ce tour, dernière information connue | P | `donneur.ts` (marque « ‹› »), `layers.ts` (groupes), `fightGiver`, `drawPerDamage`, `CardInstance.blessuresRecues` | le combat désigne le donneur par son identifiant d'exemplaire | |
| 603.12 « Whenever a card is drawn this way » (Explosion of Riches) ; cible tirée au hasard | R | `reflexive.parCartePiochee`, `TargetSpec.random` | | |
| 601.2b / 603.12 coût supplémentaire « sacrifice one or more creatures. When you do, copy … » (Plumb the Forbidden) | R | `additionalCosts` `sacrificeMany.copies`, déclencheur `paid: "replicate"` | | |
| 509.1c « must be blocked by exactly one creature if able » (Nacatl War-Pride) | R | `MUST_BE_BLOCKED_BY_ONE`, `BlockRequirement.exactlyOne` | | |
| 601.2f taxe « spells your opponents cast that target this creature cost {N} more » donnée à un groupe (Jubilant Skybonder) | R | `costReduction.parCible` | | |
| 106.6 / 602.5 mana « monocolored spells of that color » et « Spend only mana of the chosen color to activate » (Throne of Eldraine) | R | `mana-regle.ts`, `reducer-pile.ts` (`coutAPayer`) | | |
| 702.125 (undaunted) donné au sort lancé depuis l'exil (Durnan) | R | `castPermission.undaunted` | | |
| 704.5j règle « légende » levée pour un sous-type ; 702.141 encore donné aux cartes du cimetière (Sliver Gravemother) | R | `noLegendRule.subtype`, `graveyardEncore` | | |
| « Note the mana value of each card as it's put into exile » (Bell Borca) | R | `noterExil` (`reducer-zones.ts`), décompte `notedExileMv` | | |
| 701.20 « a spell or ability causes its controller to shuffle » (Widespread Panic) | R | événement `shuffle.cause`, `parSoiMeme` | | |

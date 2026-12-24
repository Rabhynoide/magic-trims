# Deck Hail, Caesar (Caesar, Legion's Emperor, PR 461, 473, 478 et 480)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Escouade (702.157) et enrôlement (702.154) : `docs/regles/priorite-et-pile.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 701.21a sacrifier « a tenth of the creatures they control …, rounded up » (Legate Lanius) | R | `sacrificeMany.fraction` (`effects-subject.ts`), choix du joueur sur ceil(n / fraction) (`reducer.ts`) | | |
| 702.33 multikicker : « up to X target …, where X is the number of times ~ was kicked » (Marshal's Anthem) | R | `TargetSpec.maxKicks`, `kickedTargetSpecs` (`assignAbilityTargets`, `chooseTargets`) | | |
| 700.2 « choose one that hasn't been chosen » sur une capacité activée (Survivor's Med Kit) ; 122.8 « loses all rad counters » | P | `modes.exclusive`, `playerCounters.loseAll` (`bibliotheque.ts`) | modes d'une capacité activée choisis en l'activant, avant ses cibles (602.2b, `modalAtStack`, PR 589) ; « put a counter on ~ or remove one from it » (Jinxed Choker) reste un choix de résolution (608.2d) | |
| « Remove N counters from among permanents you control. When you do, … » (Overseer of Vault 76, 603.12) | R | `removeCountersAmong` (`jetons-marqueurs.ts`, choix des permanents par le joueur), réflexe `afterCost` | | |
| « Sacrifices a creature … You create X tokens, where X is that creature's toughness » (Entrapment Maneuver, 608.2h) | R | `state.sacrificedStats` (`retrait.ts`), quantité `sacrificed` | | |
| « another Human died under your control this turn » (White Glove Gourmand) | R | compte `diedThisTurn` (`statics.ts`), condition d'intervention 603.4 | | |
| « its owner » (Yes Man) | R | `Who` « owner » (`effects-subject.ts`, `context.ts`) | | |
| 611.2b « for as long as you control ~ » (Kellogg) : sans effet si la source a changé de contrôleur ou quitté le champ de bataille avant la résolution ; prend fin quand c'est le cas ensuite | R | durée `sourceControlled` (`layers.ts`), `takeControl.whileControlSource`, `syncControl` (plusieurs passes) | | |
| 603.12 « Target opponent gains control of ~. When they do, … » (Yes Man) | R | réflexe `afterCost` après `gainControl` (`state.paid` si le contrôle a changé) | | |
| 702.61a seconde scindée (V.A.T.S.) : ni sort, ni capacité activée autre que de mana tant que le sort est sur la pile | R | `splitSecondSpell` (`castSpell`, `activateAbility`) | les capacités déclenchées et actions spéciales restent permises (702.61b) | |
| « any number of target creatures with equal toughness » (V.A.T.S.) | P | `TargetSpec.sameToughness` (`targetSetError`), `destroy.fromIndex` | l'égalité n'est vérifiée qu'au choix des cibles, pas de nouveau à la résolution | #231 |
| 701.50c-e, 701.44d plusieurs permanents connivent ou explorent, conniver N, explorer X fois (Lethal Scheme, Raffine, Hakbal) | R | `connive.on` / `.n`, `explore.on` / `.times`, `chacunSonTour` (`spell-exec/jetons-marqueurs.ts`), `convokedBy[].id` | l'une après l'autre ; le premier joueur APNAP qui en contrôle choisit laquelle (701.50c, PR 590) | |
| 702.138 échappée donnée (Desdemona : « gains escape until end of turn. The escape cost is equal to its mana cost plus exile two other cards ») | R | `grantEscape`, `CardInstance.escapeGrant`, `graveyardCastOption` | | |
| 701.38 vote secret pour une créature, « up to one » (Vault 11) | R | vote `objets`, `voteCreatureOutcome` | | |
| 706.2 plusieurs dés, « whenever you roll a 4 or higher », « for each even result », « rolled 6 exactly seven times » (Luck Bobblehead, Mr. House) | P | `rollDie.count` / `plusTreasureMana`, événement `diceRolled.amount`, `ifDiceFace`, `ifEventAmount`, quantité `evenDice` | Mr. House : seul le mana des Trésors engagés pendant le paiement compte (un mana de Trésor déjà en réserve ne compte pas) | #231 |
| 707.12 lancer une copie (Mysterious Stranger : copie tirée au hasard parmi les cartes exilées) | R | `exileGraveyardTargetsCopyRandom`, `freshTargets` (cibles choisies comme pour un sort lancé, 601.2c) ; une copie sans cible légale obligatoire n'est pas lancée | | |
| 700.3 « Choose a creature at random » (The Nipton Lottery) | R | `chooseRandomPermanent`, `takeControl.chosen`, `destroyAll.exceptChosen` | | |

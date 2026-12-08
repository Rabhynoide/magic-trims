# Deck From Cute to Brute (Esika, God of the Tree, PR 400)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 701.27 / 712.14a « exile ~, then return it to the battlefield transformed » : la carte revient face de dos (nouvel objet) | R | `blinkSelf.transformed`, `returnSelfToBattlefield.transformed` (`retrait.ts`), « If you do » (`ifPaid`) | | |
| 701.27 transformer (« transform ~ », « you may transform ~ », retardé « at the beginning of the next upkeep ») ; Olag : « As this creature transforms into … it becomes a copy of a creature card exiled with it » | P | `transformSelf` (`optional` par `askReplacementChoice`), statique `transformCopyExiled` dans `transformPermanent` | 701.27f (déjà transformé depuis la mise sur la pile) non vérifié | #231 |
| 500.8 phase de début supplémentaire (dégagement, entretien, pioche) ; déclencheur « each of your postcombat main phases » | R | `extraPhases` « beginning », `turn.extraBeginning` (pas de jour / nuit ni de fin des effets « until your next turn »), étape `main2` des déclencheurs | | |
| 614.1a + 603.12 « would die, exile it instead. When you do, … » (Valentin) | R | statique `graveyardReplace` + déclencheur `replacedExile` (événement émis par le remplacement appliqué) | | |
| 115.4 « Cards in graveyards can't be the targets of spells or abilities » (Dennick) | R | statique `graveyardUntargetable`, `isLegalTarget` | | |
| 104.3a « Whenever a player loses the game » (concéder compris) | R | événement `playerLost` émis par `leaveGame` | | |
| 508.1d « target creature … attacks ~ during its controller's next turn if able » (Gideon, Battle-Forged) | R | `forceAttackSelf.creature`, `forcedAttacks[].creatureId` | | |
| 611.2a effets statiques « until your next turn » d'une capacité (Arlinn : flash et marqueur en plus) | R | emblème temporaire (`untilYourNextTurn`), statiques d'emblème lus par `flashAllowed` / `extraEnterCounters` | | |
| 107.3m X d'une capacité de loyauté « −X » et cible « with mana value X » | R | `GraveyardFilter.manaValueX`, `isLegalTarget(…, xValue)` | | |
| Shaile : « each creature that entered the battlefield under your control this turn » | P | filtre `enteredThisTurn` + contrôlée par toi | une créature arrivée sous le contrôle d'un autre joueur puis volée compte | #231 |
| Augusta : « untap each creature you control, then tap any number of creatures you control » | P | `tapUntappedX` (options après le dégagement qui précède) | le choix est demandé au début de la résolution (même résultat) | #231 |


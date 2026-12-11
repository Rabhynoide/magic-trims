# Deck Quandrix Unlimited (Zimone, Infinite Analyst, PR 377)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 722.3 préparé : copie du sort en exil, lançable tant que le permanent reste préparé ; la lancer le « dé-prépare » | P | `prepare` / `unprepare` / `prepareSpellFace` (`reducer.ts`), effet `becomePrepared`, statique `entersPrepared` (« This creature enters prepared », appliqué dans `moveCardTo` avant le déclenchement d'arrivée, PR 610), `castPermission.whileOnBattlefield` | la copie réutilise l'identifiant de la carte avec la face 1 | #231 |
| 701.10e doubler les marqueurs = en mettre autant (remplacements compris) ; 701.34 proliférer X fois | P | `doubleCounters`, `proliferate.times` (`jetons-marqueurs.ts`, via `addCounters`) | choix des X proliférations faits avant leurs effets (les options ne voient pas les marqueurs ajoutés entre-temps) | #231 |
| 601.2b/c X des sorts : « up to X targets », « X target », « with mana value X », « X can't be greater than the number of players » ; 107.3m X repris par la capacité d'arrivée | R | `TargetSpec.maxX` / `exactX`, `PermanentFilter.manaValueX`, `SpellEffects.maxXPlayers`, `card.xValue` | | |
| 601.2d répartir N ou X marqueurs entre des cibles au lancement | R | `countersDivided` (emplacements de cible répétés) | | |
| 613.4b force et endurance de base (« have base power and toughness X/X », Tanazir) | R | mod `basePT` (couche 7b), `basePT(g, card)` (`layers.ts`) | | |
| Unbound Flourishing : X doublé (sort de permanent), copie des éphémères / rituels et capacités dont le coût contient {X} | R | `doubleEventX`, déclencheur `activated.hasX`, synonymes `sort-ou-capacite-avec-x` / `cout-de-mana-contient-x` | | |
| 106.6 mana réservé aux coûts qui contiennent {X} (Elementalist's Palette) | R | `ManaRestriction.xCost`, `restrictionFits(…, xCost)` | | |
| 903.4 mana de l'identité du commandant ; « If/When you spend this mana to cast your commander » (Opal Palace, Study Hall) | P | `manaAny.identity`, `manaRider`, `PlayerState.manaRiders`, `applyCommanderManaRiders` | le mana porteur est suivi par couleur : dépensé d'abord pour le commandant, gardé sinon tant qu'il reste du mana de cette couleur (sans demander au joueur) ; la capacité « scry X » de Study Hall va directement sur la pile | #231 |
| 605.1b Channel : payer 1 PV pour {C} à tout moment où une capacité de mana peut être activée | P | effet `lifeForMana`, action `payLifeForMana`, bouton de la réserve de mana | jamais utilisé par le paiement automatique : le joueur appuie sur le bouton avant de payer | #231 |
| Zimone's Hypothesis : impair ou pair choisi après le marqueur | P | `counterChosen`, `chooseParity`, `bounceAll.parityOf` | les deux choix sont faits avant la résolution des effets (même résultat) | #231 |


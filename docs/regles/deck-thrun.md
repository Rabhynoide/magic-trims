# Deck Thrun, Breaker of Silence

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Douze cartes (fil Sonnet), deck à 100 %.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 701.10b « double a creature's power and toughness » = +X/+Y lus à la résolution (Unnatural Growth, Zopandrel, Nylea's Colossus) | R | effet `doublePt` (`lecteurs/animation.ts`, `spell-exec/modifications.ts`), groupe fixé à la résolution (611.2c) | | #56 |
| 115.7 / 702.11 « can't be the target of nongreen spells … or abilities from nongreen sources your opponents control » (Thrun) | R | static `targetOnlyByColor` (`statics-lecture.ts`), `isLegalTargetIn` (`effects-match.ts`) : un objet incolore n'est pas vert | | |
| 701.21 « Spells and abilities your opponents control can't cause you to sacrifice permanents » (Tajuru Preserver) | R | static `noOpponentSacrifice` ; `sacrifiables` et `opponentSacrificeBlocked` (`statics-divers.ts`) retirent le choix, l'option « may sacrifice » et le paiement « unless … sacrifices » ; `sacrificePermanent` rend faux si le sacrifice est empêché ; un coût payé par le joueur lui-même reste permis | | #70, #1150 |
| 603.10a « When you sacrifice this Aura » regarde en arrière (Ordeal of Nylea) | R | condition `sacrificed.self`, source ajoutée dans `reducer-declencheurs.ts` | | #70 |
| 611 / 305.6 « create a 1/1 green Forest Dryad land creature token » (Staff of Titania) | R | `TokenSpec.land` : type « Land Creature », ses sous-types lui donnent le mana | | |
| 106.4 / 500.5 « you don't lose this mana as steps and phases end » avec une quantité (Tanuki Transplanter) | R | `manaPer.persist` (`spell-exec/mana.ts`) | | |
| 603.7c « Whenever that creature deals combat damage to a player or planeswalker this turn, draw that many cards » (Hunter's Insight) | R | `delayedTrigger` lié à la cible, condition `dealsDamage.to = playerOrPlaneswalker` | | |
| 107.1 / 701.23 « up to X basic land cards, where X is the greatest power among creatures you control. Put those cards onto the battlefield tapped » (Traverse the Outlands) | R | `lecteurs/recherche.ts` (suite sans « reveal ») | | #64 |

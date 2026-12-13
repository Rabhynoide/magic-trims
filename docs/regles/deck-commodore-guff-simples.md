# Deck Commodore Guff : cartes simples

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Huit cartes simples (fil Sonnet) ; Dovin, Hand of Control est dans un autre fil. Tests : `packages/core/test/commodore-guff.test.ts` (Oracle exact dans `commodore-guff-oracle.json`).

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 106.6 / 106.12 « Add {R}{R}{R}. Spend this mana only to cast instant or sorcery spells » (Jaya Ballard +1) | R | `mana.restrict` lu par `lecteurs/mana-suites.ts` (sous-type « Instant or Sorcery »), `restrictionFits` (`reducer-mana.ts`) | | |
| 701.9 / 121.1 « Discard up to three cards, then draw that many cards » (Jaya Ballard +1) | R | `discardChoose.optional` + `thenDrawThatMany` (`lecteurs/defausse-divers.ts`) | | |
| 701.8 / 614 « Destroy all lands target player controls » (Ajani Vengeant −7) | R | `destroyAll.player` (`lecteurs/combat-controle.ts`, `spell-exec/retrait.ts`) : cible joueur obligatoire, sort sans effet si elle est illégale | | |
| 601.2f / 118.7 « Spells your opponents cast that target a creature or planeswalker you control cost {2} more » (Kasmina, Enigmatic Mentor) | P | `costReduction.targetsYours` (`statics-couts.ts`) ; les cibles choisies passent à `costReductions` au lancement | taxe lue seulement quand les cibles sont connues au lancement (601.2c avant 601.2f : exact) ; la taxe ne s'applique pas à une capacité, ni au prix affiché avant le choix des cibles | #231 |
| 606.3 / 117.1 « You may activate loyalty abilities of ~ on any player's turn any time you could cast an instant » (Teferi, Master of Time) | R | statique `loyaltyAtInstant.self` (`statics-divers.ts`) ; la limite d'une capacité de loyauté par tour et par planeswalker reste comptée tour par tour | | |
| 122.1 / 702.9 « Put a +1/+1 counter and a counter from among flying, first strike, lifelink, or vigilance on it » (Elspeth Resplendent +1) | R | `counterTarget` (+1/+1) et `counterTarget.choiceKinds` (choix à la résolution), cible facultative (`lecteurs/compteurs-reflexes.ts`) | | |
| 701.21 / 701.26 « Untap the chosen permanents you control. Tap the chosen permanents you don't control » (Teferi, Who Slows the Sunset +1) | R | `untapTapChosen` (trois cibles facultatives artefact / créature / terrain) | | |
| 701.16 / 400.7 « An opponent chooses one of them … exile the other with a silver counter » puis « Put a card you own with a silver counter on it from exile into your hand » (Karn, Scion of Urza ±) | R | `revealOpponentPicks`, `exileCounterToHand` (`reducer-choix-cartes.ts`) ; plusieurs adversaires : le contrôleur désigne celui qui choisit | | |
| 613.1f / 606 « Planeswalkers you control have "[0]: Proliferate" and "[−12]: Take an extra turn after this one" » (Ichormoon Gauntlet) | R | `anthem.grantText` (crochets de loyauté normalisés dans `quotedGrants`, texte lu comme planeswalker dans `grantedTextsRead` et `stackAbilityEffects`) | | |
| 122.6 / 701.34 « Choose a counter on target permanent. Put an additional counter of that kind » (Ichormoon Gauntlet) | R | `extraCounterKindTarget` (`spell-exec/jetons-marqueurs.ts`) : le joueur choisit la sorte s'il y en a plusieurs | | |

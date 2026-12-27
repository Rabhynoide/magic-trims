# Deck Witherbloom, the Balancer

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 614.1a / 616.1 « those tokens plus that many … tokens are created instead » (Chatterfang) | R | `StaticAbility.tokenExtra` (`perToken`, `of: "any"`), `tokenCount` (`reducer-marqueurs.ts`) | un seul passage par remplacement (614.5), ordre choisi par le joueur si plusieurs | #65 |
| 107.3 / 602.2 « Sacrifice X Squirrels : +X/-X » (Chatterfang) | R | `x.toughnessOpposite` (`effects-pump.ts`, `spell-exec/modifications.ts`) | | #64 |
| 119.5 « Each player's life total becomes the number of creatures they control » (Biorhythm) | R | `setLife` + `Amount.perPlayer` (`effects-trigger.ts`, `spell-exec/blessures-vie.ts`) | | #50 |
| 701.19 « Regenerate each creature you control » (Wrap in Vigor) | R | `regenerate.filter` (`spell-exec/retrait.ts`) | | |
| « Destroy all A you don't control and all B you don't control » (In Garruk's Wake) | P | `splitPropositions` (`effects-clauses.ts`) | les deux groupes sont détruits l'un après l'autre dans la même résolution, pas strictement ensemble (sans effet visible : un permanent ne change pas de groupe entre les deux) | |
| 613.1 « All lands you control become 1/1 creatures until end of turn. They're still lands » (Life // Death) | R | `lecteurs/animation.ts` (`animate.filter`) | | #69 |
| 700.2 / 608.2 « For each player, choose a creature or planeswalker card in that player's graveyard » (Breach the Multiverse) | R | `reanimateEachPlayer.types` (`lecteurs/cimetiere-bibliotheque.ts`) | choix du bot : première carte | |
| 702.41a « Instant and sorcery spells you cast have affinity for creatures » (Witherbloom) | R | `costReduction.per` (`statics-lecture.ts`) | | |
| 701.5 / 602.2 « Counter target loyalty ability of a planeswalker » (Verdant Command) | R | `StackAbility.loyalty`, `stackAbility.loyalty` (`effects-match.ts`, `reducer-activation.ts`) | | |
| 605 / 207.2c « Ferocious — {T}: Add {G}{G}{G}{G}. Activate only if … » (Fanatic of Rhonas) | R | `manaOptionsDetailed` (`mana.ts`) | | |
| 701.63 « you lose 1 life and this creature endures 1 » (Sinkhole Surveyor) | R | `splitPropositions` (`effects-clauses.ts`), `endure` | | |

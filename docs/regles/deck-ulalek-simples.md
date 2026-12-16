# Deck Ulalek, Fused Atrocity : cartes simples

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Vingt-deux cartes simples (fil Sonnet) ; les délicates (Ulalek, Eldrazi Mimic, Hideous Taskmaster, Benthic Anomaly, Echoes of Eternity, Scorched Ruins) sont traitées à part.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 702.85 / 601.2 « Whenever you cast a spell with mana value 4, 5, or 6 » (Kozilek's Unsealing) | R | `CastFilter.manaValues` (`triggers-types.ts`, `triggers-lancer.ts`) | | |
| 702.86 annihilator X, où X = marqueurs (Ulamog, the Defiler) ; « has annihilator N » accordé (Eldrazi Conscription) | R | `triggers-permanents.ts` (`defenderSacrifices.countOf`), `grant()` dans `statics-filtres.ts` | | |
| 702.21 « Ward—Sacrifice two permanents » (Ulamog) | R | `parseWard` (`triggers-corps.ts`), `decideOptional` (`reducer-actions-divers.ts`) : une question par permanent | | |
| 701.22 « Target player scries X, then draws a card » (Kozilek's Command) | R | `scryPlayer` (`spell-exec/bibliotheque.ts`), questions secrètes via `askReplacementChoice` | | |
| 601.2b / 118.9 « cast it by paying life equal to its mana value » (Bismuth Mindrender) | R | `castThatExiledFree.lifeForMv` (`spell-exec/lancer-jouer.ts`) | | |
| 605.1 / 106.12 « add an additional {C} » (Forsaken Monument), Food Chain (mana d'une couleur, créatures seulement) | R | `ManaTapEffect.produces` (`mana.ts`), `manaCombo.restrict` | | |
| 701.17 « sacrifices all colored permanents » (All Is Dust), 700.2 « chooses a color … exile the rest » (Selective Obliteration) | P | `sacrificeAll`, `chooseColorExileOthers` (`spell-exec/retrait.ts`) | séquentiel, choix dans l'ordre du tour | |

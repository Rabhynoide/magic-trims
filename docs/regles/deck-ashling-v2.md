# Deck Ashling, the Limitless V2

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 608.2c / 608.2d « look at the top seven cards … Then you may sacrifice a creature. If you do, you may put a creature card with mana value X or less » (Birthing Ritual) : regard, puis sacrifice choisi, puis carte choisie | R | `digPicks.sacrifice` (`reducer-choix-bibliotheque.ts`, `spell-exec/bibliotheque.ts`) | | |
| 101.4 « each player chooses a creature type and returns any number of cards of that type » (Grave Sifter) : type puis cartes dans l'ordre APNAP, retours en même temps | R | `eachChooseTypeReturn` (`reducer-choix-chacun.ts`) | | |
| 601.2f / 205.2 « spells you cast that share a card type with the exiled card cost {N} less » (Semblance Anvil) | R | `costReduction.sharesTypeWithImprint` (`statics-couts.ts`) | | |
| 608.2h « for each blight counter on it » (Rottenmouth Viper) : nombre lu au début de la boucle, dernière information connue si la source est partie | R | `lifeUnlessSacrificeOrDiscard.repeatCounters` (`reducer-choix-sanctions.ts`) | | |

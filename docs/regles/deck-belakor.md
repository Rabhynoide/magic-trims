# Deck Be'lakor, the Dark Master

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 700.2 / 115.3 « Each mode must target a different player » (Balor, Vindictive Lich) : pas plus de modes que de joueurs à viser, jamais deux fois le même | R | `TargetSpec.differentPlayers`, `modesVisentJoueursDifferents` (`reducer-cibles.ts`) |  | #59 |
| 107.1a moitié d'une main ou d'une bibliothèque, arrondie comme le texte le dit (Lord Xander, Terisian Mindbreaker, Pox Plague) | R | `discardPlayers.moitie`, `mill.moitie`, `halve` (`effects-match.ts`) |  | #57 |
| 101.4 / 608.2 « Each player chooses a creature type » puis « of a type chosen this way » (Patriarch's Bidding, Harsh Mercy) : dans l'ordre du tour, tous les types choisis comptent pour tous | R | `choixType.chacun`, `CardInstance.chosenTypes` (`spell-exec/types-creature.ts`) |  | #52 |
| 202.3 « with an even / odd mana value » (Gyruda) | R | `BrancheCarte.mvParite` (`lecteurs/dessus.ts`) |  | #52 |
| 704.5j « The "legend rule" doesn't apply to permanents you control this turn » (Hall of Echoes) | R | `sansRegleLegendesTour`, `legendRuleApplies` (`statics-mots-cles.ts`) |  |  |
| 603.10a / 118.12 « Whenever a permanent an opponent controls is put into a graveyard, … unless that opponent pays 3 life » (Prince of Thralls) : le dernier contrôleur décide et paie | R | `triggers-lecture-conditions.ts`, `triggers-corps.ts`, `reducer-declencheurs.ts` |  | #52 |
| 119.4 / 608.2 « you may pay life equal to its power. If you do, put that many … counters » (Madame Null) : question posée à la résolution | R | `ResolutionCost.lifeOf` (`spell-exec/cout-resolution.ts`) | le bot ne paie que s'il lui reste au moins 10 PV |  |

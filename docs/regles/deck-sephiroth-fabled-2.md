# Deck Sephiroth, Fabled SOLDIER (2e liste)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 603.8 « When you control seven or more Thrulls, sacrifice ~ » (Endrek Sahr, déclencheur d'état) | R | `on: "stateHolds"` (`triggers-lecture-conditions.ts`), condition lue par `parseStaticCondition` | | #70 |
| 702.21 / 118.12 « Ward—{2}, Pay 2 life » (Gisa, the Hellraiser ; Captain Howler) : coûts composés payés ensemble | R | `parseWard` (`triggers-corps.ts`), paiement de `Unless` (`mana` + `life`, `reducer-actions-divers.ts`) | | #78 |
| 119.4 / 119.8 / 101.4 « Starting with you, each player may pay any amount of life. Repeat … Each player creates a Rat token for each 1 life they paid this way » (Plague of Vermin) | R | `Effect payLifeRounds` (`lecteurs/prevention-fin-tour.ts`, `spell-exec/bibliotheque.ts`) | le bot ne paie jamais de PV ; 40 PV au plus par choix | #78 |

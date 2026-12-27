# Deck Atraxa, Planeswalker (Atraxa, Praetors' Voice)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 702.150 Compléaté (Tamiyo, Nissa, Vraska) : PV payés pour un symbole phyrexien = deux marqueurs de loyauté de moins | R | `reducer-actions-lancer.ts` (`startingLoyalty` de la carte lancée), `{G/U/P}` lu par `parseManaCost` (`phyrexian.options`) | le paiement phyrexien reste automatique (PV seulement faute de mana de la couleur, 107.4f) : le joueur ne choisit pas de payer des PV en ayant le mana | #78 |
| 205.1a / 613.1d « becomes a Treasure artifact with "…" and loses all other card types and abilities » (Vraska −2) | R | `lecteurs/en-plus.ts` (`forme.remplace`), `spell-exec/en-plus.ts` (`setCardTypes`, `loseAllAbilities`) | les sous-types non créature du permanent sont gardés (205.3d) | #69 |
| 104.3d / 122.1 « they get a number of poison counters equal to the difference » (Vraska −9) | R | `Effect poison.jusqua` (`lecteurs/jetons-marqueurs.ts`) | | #72 |
| 111.10 jeton nommé légendaire avec capacités (« Tamiyo's Notebook », « Spells you cast cost {2} less ») | R | `customArtifactToken.legendary/subtype` | | #53 |
| 606.4 / 118.8 « Planeswalkers' loyalty abilities you activate cost an additional [+1] » (Carth the Lion) | R | `loyaltyExtraCost` (`statics-divers.ts`, `reducer-activation.ts`) | le marqueur en plus se met après le coût normal (ordre libre, 601.2h) | #70 |
| 702.88 / 603.7 « When you next cast an instant or sorcery spell from your hand this turn, it gains rebound » (Narset Transcendent) | R | `castTriggerThisTurn.fromHand` (`lecteurs/retardes-lancer.ts`, `reducer-declencheurs.ts`) | | #71 |
| 101.4 / 701.8 « Each player chooses six lands they control. Destroy all other permanents » (Urza's Sylex) | R | `sacrificeKeep.destroy` (`lecteurs/prevention-fin-tour.ts`, `spell-exec/retrait.ts`) | les choix se font à tour de rôle (APNAP), pas en secret simultané | #70 |
| 700.4 « When ~ is put into exile from the battlefield » (Urza's Sylex), « dies or is put into exile » (Kaya) | R | `triggers-lecture-conditions.ts` (`leaves` vers l'exil) | | #70 |
| 611.2a « It gains "When ~ dies or is put into exile, …" » sans durée (Kaya the Inexorable) | R | `grantTrigger.forever` (`lecteurs/retardes-lancer.ts`) | | #70 |
| 105.4 « that shares a color with this planeswalker » (Kasmina −8) | R | `BrancheCarte.couleurCommune` (`lecteurs/dessus.ts`, `spell-exec/dessus.ts`) | | #87 |
| 613.1f « Each other planeswalker you control has the loyalty abilities of ~ » (Kasmina) | R | `anthem.loyautesDeSource` (`statics-filtres.ts`, `layers.ts`) | seules les lignes de loyauté imprimées de Kasmina sont données | #55 |
| 701.23 / 614 « Spells and abilities your opponents control can't cause their controller to search their library » (Ashiok) | R | `cantSearchCaused` (`statics-restrictions.ts`, paramètre `causedBy` de `fouillable`) | | #87 |
| 107.3 « where X is ~'s loyalty », « for each Forest you control and gain trample » (Nissa) | R | `quantityDeBase` (`effects-variable.ts`), `effects-quantities.ts` | | #50 |

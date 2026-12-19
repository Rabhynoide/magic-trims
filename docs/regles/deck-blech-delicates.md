# Deck Blech, Loafing Pest (cartes délicates)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Fil Opus (Pest Infestation) ; les cartes simples du deck sont traitées dans un autre fil.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 601.2b / 601.2c / 608.2b « Destroy up to X target artifacts and/or enchantments » (Pest Infestation, Klauth's Will) et « Destroy X target … » (Immoral Bargain, Release the Gremlins, Dregs of Sorrow) : X choisi au lancement, puis de 0 à X cibles (« up to ») ou exactement X ; chaque cible encore légale est détruite | R | motif `destroy (up to )?X target` (`lecteurs/couts-cibles.ts`, cible `anyNumber` + `maxX`, `exactX` sans « up to »), contrôle au lancement (`reducer-actions-lancer.ts`) | | #64 |
| 602.2b (→ 601.2b-c) « {X}…: Destroy X target lands » (Orcish Settlers, Candelabra of Tawnos) : le nombre de cibles d'une capacité activée dépend du X choisi à l'activation | R | contrôle `maxX` / `exactX` dans `reducer-activation.ts` (n'était pas borné avant) | | #64 |
| 107.3 « Create twice X 1/1 … Pest creature tokens with … » : deux fois le X payé | R | `lecteurs/jetons-marqueurs.ts` (phrase « create X … » relue, quantité `{ q: { xPaid }, times: 2 }`) | | #64 |
| « When you cycle this card, destroy up to X target artifacts » (Rampaging War Mammoth) : X du coût de recyclage | A | `triggers-permanents.ts` la laisse non gérée | le X du recyclage n'est pas transmis à la capacité déclenchée | |

# Deck Blech, Loafing Pest (cartes simples)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Fil Sonnet ; les cartes délicates (Pest Infestation, « destroy X target ») sont dans `deck-blech-delicates.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 702.175a Rejeton (« Offspring {2}{B} ») : coût supplémentaire facultatif payé une fois ; à l'arrivée, un jeton copie 1/1 (Darkstar Augur, Starscape Cleric) | R | `offspringCost` (`statics-couts-alternatifs.ts`, branché sur le kicker : `kicked`), déclencheur `copySelf` avec exception 1/1 (`triggers-permanents.ts`) | | |
| 702.82a Dévorer (« Devour 1 ») : en arrivant, sacrifier autant de créatures voulu, N marqueurs +1/+1 par créature ; le permanent ne voit pas les sacrifiées quitter le champ de bataille (Ribtruss Roaster) | R | sort de permanent : choix `DEVOUR_CHOICE` puis sacrifices avant l'arrivée (`reducer-pile.ts`) ; arrivée sans lancer : une question par créature (`reducer-zones.ts`) ; `devourCount` | | |
| 107.3a X dans un coût supplémentaire (« sacrifice X creatures », Immoral Bargain) : X annoncé en lançant le sort, ce n'est pas du mana | R | `AdditionalCost.sacrificeMany` à `count: "X"` ; `payFromPool` ne compte plus X comme générique sans symbole {X} | le bot ne lance pas ce sort (il ne choisit pas X pour un coût supplémentaire) | |
| 603.4 / 608.2c « If you don't control a Pest creature token, create … » (Pest Rescuer) : condition « sinon-contrôle » | P | `ifControls` avec `not` (`lecteurs/conditions.ts`) | vérifiée à la résolution seulement, pas aussi au déclenchement (même résultat visible) | |
| 111.1 / 603.2 « Whenever you create or sacrifice a token » (Mirkwood Bats) | P | conditions `enters` (jeton) et `sacrificed` (`token`) (`triggers-lecture-conditions.ts`) | « créer » = un jeton arrive sous ton contrôle (un jeton créé par toi mais contrôlé par un autre ne compte pas) | |
| 614.1c « Nontoken creatures you control enter with an additional +1/+1 counter for each creature that died under your control this turn » (Gorma) | R | `othersEnterWithCounters` avec `per` (`statics-couts-alternatifs.ts`) | | |
| 400.7 « If you do, exile this card from your graveyard » après « when this creature dies » (Skyfisher Spider) | R | effet `exileSelfGraveyard` (`spell-exec/retrait.ts`), la carte doit être l'objet arrivé au cimetière | | |
| 701.23 / 701.20a « Search … reveal it, put it into your hand or graveyard » (Dina's Guidance) : la zone est choisie après la révélation | R | `search.orGraveyard` (`spell-exec/bibliotheque.ts`) | | |
| 608.2h « X where X is … » commun à plusieurs propositions (Dina, Essence Brewer : « gain X life and put X counters …, where X is the sacrificed creature's power ») | R | `splitPropositions` redonne la définition de X à chaque proposition | | |
| 611.2a Bonus, mot-clé et capacité citée d'un même groupe (Root Manipulation) | R | `splitPropositions` : bonus puis capacité citée, même durée | | |
| « For each opponent, you create a 1/1 … token with "…" » (Eccentric Pestfinder // Turn Stones) ; « becomes prepared » à l'étape de fin | R | synonyme `pour-chaque-adversaire-creez` (jeton avec capacité citée), `parseToken` refuse un « for each » devant la quantité | | |

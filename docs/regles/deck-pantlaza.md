# Deck Pantlaza, Sun-Favored (cartes simples)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Cartes simples (fil Sonnet) ; les cartes délicates sont dans `remplacement-prevention-couches.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 702.42 Intrication (Tooth and Nail) + « put up to two creature cards from your hand onto the battlefield » | R | voir `mots-cles.md` ; effet `putFromHand.upTo` | | |
| 701.57 Découvrir X, X = l'endurance de la créature arrivée (Pantlaza) ; « Do this only once each turn » | R | `parseTriggerSentence` accepte `discover X` ; `quantityOf` « that creature's toughness » (sans cible : la créature de l'événement) ; `onceIfDone` | | |
| 611.2c / 608.2h « base power become equal to that creature's power until end of turn » (Belligerent Yearling) | R | `setBasePT.selfPowerOnly` (couche 7b, `basePT` sans endurance), valeur fixée à la résolution | la force est lue à la résolution, sans dernière information si le Dinosaure a quitté le champ | |
| 603.2 « Whenever a Dinosaur you control is dealt damage, it deals that much damage to any target that isn't a Dinosaur » (Wrathful Raptors) | R | condition `damaged.permanent` (même mort des blessures, 603.10a), `damage.fromEvent` (la créature blessée est la source : contact mortel, lien de vie, protection) | | |
| 605.1b « Whenever you tap a land for mana while you're the monarch, add an additional one mana of any color » (Regal Behemoth) | R | `ManaTapEffect.add.anyColor` + `monarch` ; la couleur est choisie par le joueur (`askReplacementChoice`, rejeu de l'action) | le choix se pose à chaque engagement, y compris pendant un paiement automatique | |
| 614.6 / 702.xx marqueur de finalité, « creature card of the chosen type from your graveyard » (From the Rubble) | R | `GraveyardFilter.ofChosenType` (type choisi par la source), `fromGraveyard.finality` | | |
| 701.20 / 603 « Whenever Gishath deals combat damage to a player, reveal that many cards … any number of Dinosaur creature cards onto the battlefield, the rest on the bottom in a random order » | R | `digPicks.countEvent`, `DigPick.any` + `subtype` | | |
| 508.1 / 111 « Whenever you attack, choose one » : jeton X/X engagé et attaquant (X = plus grande force des autres attaquants) ou X jetons 1/1 (X = autres attaquants) (Ghalta and Mavren) | R | `token.sizeX` + `attacking`, `CountSpec` « other attacking creatures » (`others`) | | |
| 607.2a « put target card with mana value X exiled with this creature into its owner's graveyard. You gain X life » (Bronzebeak Foragers) | R | `TargetSpec.exiledWithSource.manaValueX`, effet `exiledToGraveyard` (`exiledWith`) | | |
| 608.2g « reveal the top card …, you may cast it without paying its mana cost. If you don't cast it, put it on the bottom » (Descendants' Path) | P | effet `revealTopCastSharingType` (`pendingCast`, `declined: "bottom"`) | une carte qui ne remplit pas la condition va aussi dessous (lecture littérale « if you don't cast it ») | |

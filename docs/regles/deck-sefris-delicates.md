# Deck Sefris of the Hidden Ways : cartes délicates

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Cartes délicates (fil Opus) ; les cartes simples sont dans un autre fil.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 614.1a / 616.1 « If a card would be put into an opponent's graveyard from anywhere, instead exile it with a void counter on it » (Dauthi Voidwalker) | R | `parseGraveyardReplace` (`GraveyardReplace.counter`), file 616.1 de `moveCardTo` : le marqueur est posé sur la carte une fois exilée | | #62 |
| 608.2d « Choose an exiled card an opponent owns with a void counter on it. You may play it this turn without paying its mana cost » (Dauthi Voidwalker) | R | effet `playChosenExiledFree` (choix à la résolution, `askReplacementChoice`) → `castPermission { free, lands }` : un terrain utilise le jeu de terrain du tour, un sort garde son rythme | | #62 |
| 608.2d « Untap a creature you control. If you've completed a dungeon, untap all creatures you control instead » (White Plume Adventurer) | R | effet `untapChosen` (choisi à la résolution, sans ciblage) ; `ifDesignation` vérifié aussi avant de demander un choix (`startCardChoice`) | | #94 |
| 602.5b « Activate only if ~'s power is 3 or greater » (Kitsa, Otterball Elite) | R | condition `selfPower` (lue seulement pour une capacité activée), `activateIf` | | |
| 707.2 / 707.9a « This creature becomes a copy of target creature card in your graveyard with mana value X, except it has flying and this ability » (Likeness Looter) | R | cible de cimetière `manaValueX`, `becomeCopy.forever` avec une carte de cimetière (valeurs imprimées, face avant), `parseCopyExcept` (« flying and this ability ») ; 113.7a / 400.7 : une capacité activée d'une copie sacrifiée pour son coût (Likeness Looter devenu Selfless Savior) se relit depuis les données de la copie à l'activation (`activateAbility`, #719) | | |

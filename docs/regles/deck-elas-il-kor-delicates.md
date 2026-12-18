# Deck Elas il-Kor, Sadistic Pilgrim : cartes délicates

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Cartes délicates (fil Opus) ; les 10 cartes simples du deck sont dans un autre fil. Tests `packages/core/test/elas-il-kor-delicates.test.ts` (Oracle exact recopié de Scryfall).

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 603.2d / 700.4 « If a creature dying causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time » (Teysa Karlov) | R | `triggerDoubler.dying` (`statics-lecture.ts`), `dyingExtraTriggers` (`reducer-instances.ts`) : événements `dies`, départ vers le cimetière d'une créature (`leaves`), « put into a graveyard from the battlefield » ; seulement les capacités d'un permanent de son contrôleur (pas emblème, cimetière ni retardée) ; la créature qui meurt et les permanents partis en même temps regardent en arrière ; Teysa morte en même temps garde son effet (`leaves.dyingDoublers`, dernière information connue, 603.10a) ; deux Teysa = deux fois de plus | | |
| 702.131b « Then if you have the city's blessing, for each token you control that entered this turn, create a token that's a copy of it » (Ocelot Pride) | R | condition `ifDesignation: citysBlessing` (`lecteurs/conditions.ts`, `hasDesignation`) ; l'ascension est un statique : le dixième permanent (le Chat créé juste avant) donne la bénédiction aussitôt (`ascendCheckFor`) ; `copyEach` avec « copy of it », jetons arrivés ce tour comptés à la résolution (Chat compris) | | |

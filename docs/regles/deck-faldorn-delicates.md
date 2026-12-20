# Deck Faldorn, Dread Wolf Herald (cartes délicates)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Fil Opus ; les cartes simples sont traitées dans un fil séparé.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 608.2e « If this spell was cast from exile, it deals 5 damage … instead » : la phrase d'avant n'a lieu que si le sort n'a pas été lancé depuis l'exil ; une copie n'est jamais « lancée » (707.10) : Delayed Blast Fireball | R | `lecteurs/conditions.ts` (`pendingFromExile`), condition `Effect.ifCastFromExile` (niée : `false`), `reducer-effets.ts` (`castFromExile`) | | #65 |
| 707.10, 707.10f, 400.7a « Whenever you cast a spell from exile, copy it … If it's a permanent spell, the copy gains haste and "At the beginning of the end step, sacrifice this permanent." » : le jeton garde ce que la copie a reçu sur la pile : Nalfeshnee | R | `lecteurs/copies.ts` (`copySpell.permanentGains`), `CardInstance.enterGains` appliqué à l'arrivée (`reducer-pile.ts`) | | #85 |
| 614.1a, 607.2a, 616.1 « exile it instead of putting it into a graveyard as it resolves » (sort lancé depuis la main par n'importe quel joueur, exilé avec la source ; avec l'aventure ou le rebond, le contrôleur du sort choisit) ; « if there are four or more cards exiled with this artifact, choose one of them at random. You may cast it without paying its mana cost » (706.2, 608.2g) : River Song's Diary | R | `exileEventSpellOnResolve`, `CardInstance.exileOnResolveWith` (`finishSpell`), condition `count exiledWith`, `castFree.random` | | #65 |

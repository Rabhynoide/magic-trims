# Zones (400 à 404, 110, 111, 400.7)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

| Règle | St. | Où | Écart |
|---|---|---|---|
| 400.7 nouvel objet à chaque changement de zone | R | `moveCardTo`, `renameInstance` (zones cachées) | |
| 401 bibliothèque cachée, 402 main, 403 champ | R | `view.ts`, `canSee` | |
| 111 jetons | R | `createNamedTokens`, `tokenReplacement`, `parseToken` / `tokenGrant` (`effects-helpers.ts`) | Prédéfinis (111.10) créés : Treasure, Food, Clue, Blood, Vibranium, Gold, Powerstone, Map, Junk, Lander, Mutagen, Shard. Jetons « legendary », « named X », « It has / They have … » (mots-clés et capacités ajoutés au jeton créé). Rôles (111.10j-r : Cursed, Monster, Royal, Sorcerer, Virtuous, Wicked, Young Hero) créés attachés à une créature (`createRoleTokens`, effet `roleToken`), avec la règle 303.7a (`roleRule`). « That creature's controller / target opponent creates … », jetons créature-enchantement. Pas créés : Walker, Incubator, jetons terrain (« land creature token », « Planet land token »), « its owner creates » |
| 702.26 hors phase | R | `phaseOut`, `phaseIn` ; `moveCardTo` : un permanent hors phase qui part quand même (propriétaire qui quitte la partie, 800.4a) redevient un objet neuf (400.7) : détaché, ce qui lui était attaché s'en détache, un jeton cesse d'exister (#504) ; 702.26h : un objet ciblé et attaché à un autre objet qui passe hors phase en même temps ne passe hors phase qu'indirectement (#876) | |
| 712 faces doubles | P | `faceIndex` | |
| 401.4, 608.2c, 701.20 regarder ou révéler les cartes du dessus, en prendre, ranger le reste : « a creature card and/or a land card » (une de chaque au plus), « until you reveal … », « If it's a … card », « Otherwise », « If you do / don't », « repeat this process », parenté (kinship) (207.2c) | R | `topLook`, `topTake`, `topRest`, `topReveal`, `topGain`, `Effect.ifTop` (`lecteurs/dessus.ts`, `spell-exec/dessus.ts`), état `state.top` | |

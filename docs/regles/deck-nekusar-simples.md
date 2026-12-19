# Deck Nekusar, the Mindrazer (cartes simples)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Les cartes délicates (Kess, Library of Leng, Ojer Axonil) sont traitées dans un autre fil.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 701.24 / 103.3 « shuffle the cards from your hand into your library, then draw that many cards » (chaque joueur mélange, puis tous piochent autant) : Winds of Change, Whirlpool Warrior | R | `shuffleHandDraw` (`lecteurs/regard-melange.ts`, `spell-exec/bibliotheque.ts`) ; la phrase n'est pas coupée à « , then » (`lecteurs/contexte.ts`) | | #78 #70 |
| 115.1 « any number of target opponents each discard their hands, then draw seven cards » : Wheel and Deal | R | `lecteurs/couts-cibles.ts` (`targetsFrom`, `discardHand`, `draw`) | | #78 |
| 603.2 « whenever an opponent draws a card, this creature deals 1 damage to them » (« them » = le joueur de l'événement) : Razorkin Needlehead | R | `effects-synonyms.ts` (`blessures-a-eux-evenement`) | | #76 |
| 611.3 « This creature has first strike during your turn » (= « During your turn, … ») : Razorkin Needlehead | R | `parseStaticLine` (`statics-lecture.ts`) | | #60 |
| 603.4 / 608.2c « if you control a red permanent, you may have this creature deal 1 damage to that player » : Kederekt Parasite | R | `triggers-corps.ts` (`ifMay` : condition portée par chaque effet, revérifiée à la résolution) | | #76 |
| 603.2 « loses life for the first time during each of their turns » : Valgavoth, Harrower of Souls | R | `triggers-lecture-conditions.ts` (`lifeLoss` + `theirTurn`), `triggers-conditions.ts` | | #60 |
| 603.2c « one or more opponents each lose exactly 1 life » : Ob Nixilis, Captive Kingpin | P | `triggers-lecture-conditions.ts` (`exactAmount`, `batched`), `reducer-declencheurs.ts` | une capacité par passage de déclencheurs : des pertes de 1 PV simultanées de plusieurs adversaires n'en font qu'une, mais deux pertes d'un même adversaire dans des passages distincts en font deux | #61 |
| 611.2 / 609.7 « Until your next end step, you may play that card » : Ob Nixilis | R | `castPermission.untilNextEndStep` (`reducer-etapes.ts`, `spell-exec/lancer-jouer.ts`) | la permission cesse au début de l'étape de fin du lanceur | #61 |
| 601.2f « Blue spells and red spells you cast cost {1} less to cast » : Nightscape Familiar | R | `statics-lecture.ts` (`costReduction`, couleurs au choix) | | |
| 508.1c / 508.1d « No more than two creatures can attack you each combat » : Crawlspace (aussi Judoon Enforcers : une) | R | `maxAttacksYou` (`statics-lecture.ts`, `statics-divers.ts`, `reducer-actions-combat.ts`, `reducer-tour.ts`) | seulement les attaques contre le joueur, pas contre ses planeswalkers | |
| 702.34 / 611.2 « target instant or sorcery card in your graveyard gains flashback until end of turn. The flashback cost is equal to its mana cost » : Snapcaster Mage | R | `grantFlashback` (`lecteurs/conditions.ts`, `spell-exec/bibliotheque.ts`), `flashbackGrant`, `graveyardCastOption`, menu `jouer.ts` | | |

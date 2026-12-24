# Deck Ahoy Mateys (Admiral Brass, Unsinkable)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Cartes simples (fil Sonnet) puis cartes délicates (fil Opus).

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 603.2c « one or more Pirates you control deal (combat) damage to a player / your opponents » (Malcolm, Francisco, Ramirez DePietro) | R | condition `combatDamage` + `subtype` + `batched`, regroupement par joueur blessé dans `flushTriggers` (combat et hors combat) | une capacité par joueur blessé ; « for each opponent dealt damage » = 1 par capacité (synonyme `pour-chaque-adversaire-blesse`) | #50 |
| 509.1b « can't be blocked by creatures the monarch controls » (Azure Fleet Admiral) | R | `PermFilter.monarchControls`, `parseBlockerMatch` | | |
| 509.1b « can't be blocked this turn except by Spirits » (Departed Deckhand) | R | pseudo-mot-clé `CANT_BE_BLOCKED_EXCEPT_TYPE_PREFIX`, `unblockableBy` | | |
| 613 « Each other creature you control that's a Skeleton or Pirate gets +1/+1 » (Skeleton Crew) | R | `parseStaticLineRaw` (liste de sujets) | | |
| 107.1a « each player loses a third of their life, rounded up » (Dire Fleet Ravager) | R | `PlayerCount.lifeFraction` | | |
| 120.3 « Each creature deals 1 damage to its controller » (Rakdos Charm) | R | effet `damageEachCreatureToController` (chaque créature est la source) | | |
| 700.11 « you descended this turn » (Enterprising Scallywag) | R | `PlayerState.descendedThisTurn`, condition `player` / `descendedThisTurn` | | |
| 603.4 « if you control another nontoken Pirate, you may pay {2}. If you do, create … » (Fathom Fleet Captain) | R | `parseTriggerBody` (`condPay`) : paiement optionnel, condition `ifControls` du déclencheur et de l'effet |  | |
| 701.7 / 111 « For each nontoken creature destroyed this way, create a tapped Treasure token » (Blood Money) | R | synonyme `pour-chaque-creer`, `thisWayOf` (« nontoken » = sans « Token » dans la ligne de type) | | |
| 701.8 « Each player discards their hand, then draws cards equal to the greatest number of cards a player discarded this way » (Windfall) | R | `Quantity.mostDiscarded` (`spell-exec/context.ts`) | | |
| 205.3 « Choose a creature type. Draw a card for each permanent you control of that type » (Distant Melody) | R | synonyme `de-ce-type-choisi` (type choisi en lançant, `chosenType`) | | |
| 508.2 « it gets +1/+0 for each other attacking creature that shares a creature type with it » (Shared Animosity) | R | `Quantity.sharedTypeAttackers`, `pumpEvent.x` | | |
| 115 « Counter target spell or ability that targets you or a creature you control » (Siren Stormtamer) | R | `TargetSpec.targetsYours` (`isLegalTarget`) | | |
| 613.1f / 611.2c « target creature … loses all abilities … until end of turn » (Warkite Marauder, Humble) | R | effet `loseAllAbilities` (`modifications.ts`), effet stocké `loseAllAbilities` en couche 6 (`layers.ts`, `maybeStripped`) | | |
| 613.4b / 611.2a « It has base power and toughness 4/4 » sans durée (Admiral Brass, Unsinkable) | R | `setBasePT.forever` (effet stocké `basePT`, durée `forever`) | | |
| « target Pirate creature card from your graveyard » (sous-type et type de carte) | R | `parseGraveyardTarget` (`effects-types.ts`) | | |
| 205.1b « becomes a Pirate in addition to its other types » jusqu'à la fin du tour, avec un mot-clé (Coercive Recruiter) | R | `animate` sur la dernière cible (`lecteurs/animation.ts`) | | |
| 108.3 « creature you control but don't own » (Don Andres) ; anthem « is a Pirate in addition to its other types » en couche 4 | R | `PermFilter.notOwned` (`statics-filtres.ts`, `statics-comptage.ts`), `anthem.addTypes` appliqué (`layers.ts`) | | |
| « a noncreature spell you don't own » (Don Andres) | R | `CastFilter.notOwned` (`triggers-lancer.ts`) | | |
| 601.2f / 609.4b « mana of any type can be spent to cast that spell » (Dire Fleet Daredevil) ; « as though it were mana of any color » (Breeches, King Narfi's Betrayal) | R | `castPermission.anyType` (tout symbole, {C} compris, payable par n'importe quel mana) et `anyColor` (`reducer-actions-lancer.ts`) | | |
| 614.1a « If that spell would be put into a graveyard, exile it instead » après « You may cast it this turn » | R | `playExiledThisTurn.exileInstead` → `castPermission.exileInstead` | | |
| 607.2a « you may exile a creature or planeswalker card from each graveyard » puis « cast spells from among cards exiled with this Saga » (King Narfi's Betrayal) | R | `exileFromEachGraveyardChoose` (choix à la résolution, au plus une par cimetière, cartes à meuler révélées d'avance), `castExiledWithThisTurn` (`exiledWith`) | les cartes qui seront meulées sont proposées avant la meule (même résolution) ; un remplacement de la meule (Rest in Peace) rend le choix sans effet | |
| 603.2c « exile the top card of each of those opponents' libraries » (Breeches) | R | `exileTop` du joueur de l'événement (une capacité par adversaire blessé), `playExiledThisTurn.anyColor` | | |
| « a player who was dealt combat damage by three or more Pirates this turn » (Admiral Beckett Brass) | R | `PlayerState.combatDamagedBy` (`reducer-combat.ts`, types de la source au moment des blessures), `PermanentFilter.controllerCombatDamagedBy` | | |
| 602.2 coût « Put this creature on the bottom of its owner's library » + « Activate only if you have the city's blessing » (Timestream Navigator) | R | `ActivationCost.libraryBottomSelf` | | |
| 701.20 / 702.138 « You may reveal a creature card of the chosen type from among them » (Icon of Ancestry) | R | `digTop.chosenCreatureType` / `optional` |  | |
| 702.138 « each creature card in your graveyard gains "Escape—{3}{B}, Exile four other cards" » (The Grim Captain's Locker) | R | effet `grantEscapeAll`, `escapeGrant.mana` | | |
| 701.13 « return a creature card from your graveyard to the battlefield tapped » (Port of Karfell) | R | `returnCards.required` / `tapped` | | |
| 610.3 / 601.2 « exile another target creature or artifact until ~ leaves the battlefield. You may cast that card for as long as it remains exiled, and mana of any type can be spent » (Hostage Taker) ; « You may cast that card for as long as it remains exiled » (Ramirez DePietro, Pillager) | R | lecteur `playExiledFree` (+ `anyType`), `exile` mémorise la carte exilée dans `exiledThisWay` (`spell-exec/retrait.ts`), `parseTriggerBody` | | |
| 601.2 « You may cast this card from your graveyard as long as you control three or more tapped Pirates and/or Vehicles » (The Indomitable) | R | `graveyardPlayOption` (permission propre à la carte, `self`) | | |
| 700.4 « choose up to one target card in a graveyard that was discarded or put there from a library this turn. Put that card into its owner's hand » (Ghost of Ramirez DePietro) | R | `GraveyardFilter.discardedOrMilledThisTurn`, `CardInstance.graveyardCause` (`reducer-zones.ts`), lecteur `cimetiere-bibliotheque.ts` | | |
| 508.4 / 303 « look at defending player's hand. You may put a creature card from it onto the battlefield under your control tapped and attacking … Return that creature to its owner's hand at the beginning of the next end step » (Zara) | R | `putFromHand.fromDefenderHand` / `returnAtEnd` (choix dans `reducer-choix-cartes.ts`, exécution `spell-exec/bibliotheque.ts`) | la main du joueur attaqué est montrée au contrôleur de Zara ; le contrôleur choisit entre ce joueur et ses planeswalkers | |
| 702.142 « Boast — cost: effect » (Broadside Bombardiers) ; « 2 plus the sacrificed permanent's mana value » | R | `ActivatedAbility.boast` (`activated.ts`, vérifié dans `reducer-activation.ts` : a attaqué ce tour, une fois par tour), `effects-variable.ts` | | |
| 601.2f « This ability costs {2} less to activate if you have one or fewer cards in hand » (Arm-Mounted Anchor) ; « Discard two cards unless you discard a Pirate card » | R | `ActivationCost.handReduction`, `discardChoose.unlessType` (sous-type accepté) | | |
| 701.43 Parley (Storm Fleet Negotiator) | R | effet `parleyMaps` (`spell-exec/bibliotheque.ts`) | | |
| 205.3 / 613.1d-f « Treasures you control are Equipment … and have "Equipped creature gets +2/+0," equip Pirate {1}, and equip {3} » (Gemcutter Buccaneer) | R | `anthem.addTypes` + `grantText` ; bonus de la créature équipée dans `layers.ts` (couche 7c, hors groupe verrouillé) | | |

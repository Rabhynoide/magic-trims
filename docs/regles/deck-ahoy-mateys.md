# Deck Ahoy Mateys (Admiral Brass, Unsinkable) : cartes simples

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Les cartes délicates du deck sont suivies par l'autre fil.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 603.2c « one or more Pirates you control deal (combat) damage to a player / your opponents » (Malcolm, Francisco, Ramirez DePietro) | R | condition `combatDamage` + `subtype` + `batched`, regroupement par joueur blessé dans `flushTriggers` (combat et hors combat) | une capacité par joueur blessé ; « for each opponent dealt damage » = 1 par capacité (synonyme `pour-chaque-adversaire-blesse`) | #50 |
| 509.1b « can't be blocked by creatures the monarch controls » (Azure Fleet Admiral) | R | `PermFilter.monarchControls`, `parseBlockerMatch` | | |
| 509.1b « can't be blocked this turn except by Spirits » (Departed Deckhand) | R | pseudo-mot-clé `CANT_BE_BLOCKED_EXCEPT_TYPE_PREFIX`, `unblockableBy` | | |
| 613 « Each other creature you control that's a Skeleton or Pirate gets +1/+1 » (Skeleton Crew) | R | `parseStaticLineRaw` (liste de sujets) | | |
| 107.1a « each player loses a third of their life, rounded up » (Dire Fleet Ravager) | R | `PlayerCount.lifeFraction` | | |
| 120.3 « Each creature deals 1 damage to its controller » (Rakdos Charm) | R | effet `damageEachCreatureToController` (chaque créature est la source) | | |
| 700.11 « you descended this turn » (Enterprising Scallywag) | R | `PlayerState.descendedThisTurn`, condition `player` / `descendedThisTurn` | | |
| 603.4 « if you control another nontoken Pirate, you may pay {2}. If you do, create … » (Fathom Fleet Captain) | R | `parseTriggerBody` (`condPay`) : paiement optionnel, condition `ifControls` du déclencheur et de l'effet | le paiement est proposé avant la revérification de la condition à la résolution (le joueur peut payer pour rien si la condition tombe entre-temps) | |
| 701.7 / 111 « For each nontoken creature destroyed this way, create a tapped Treasure token » (Blood Money) | R | synonyme `pour-chaque-creer`, `thisWayOf` (« nontoken » = sans « Token » dans la ligne de type) | | |
| 701.8 « Each player discards their hand, then draws cards equal to the greatest number of cards a player discarded this way » (Windfall) | R | `Quantity.mostDiscarded` (`spell-exec/context.ts`) | | |
| 205.3 « Choose a creature type. Draw a card for each permanent you control of that type » (Distant Melody) | R | synonyme `de-ce-type-choisi` (type choisi en lançant, `chosenType`) | | |
| 508.2 « it gets +1/+0 for each other attacking creature that shares a creature type with it » (Shared Animosity) | R | `Quantity.sharedTypeAttackers`, `pumpEvent.x` | | |
| 115 « Counter target spell or ability that targets you or a creature you control » (Siren Stormtamer) | R | `TargetSpec.targetsYours` (`isLegalTarget`) | | |

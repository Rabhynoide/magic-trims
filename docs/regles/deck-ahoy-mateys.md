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

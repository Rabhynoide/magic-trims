# Deck Haldan & Pako

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 406 / 609.4b « You may play lands and cast noncreature spells from among cards you exiled that have fetch counters on them, and you may spend mana as though it were mana of any color to cast those spells » (Haldan, Avid Arcanist) | P | `castExiledCounter` (`statics-zones-de-jeu.ts`), `CardInstance.exiledBy`, contrôle dans `castSpell`, menu `menus/jouer.ts` | « that you exiled » = contrôleur de l'effet qui exile ; rien pour une carte exilée en payant un coût | #61, #231 |
| 122.1 / 122.2 marqueurs sur les cartes exilées, perdus quand elles quittent l'exil (Pako, Arcane Retriever ; Imbraham) | R | `counterExiled` (`spell-exec/bibliotheque.ts`), `moveCardTo` (`reducer-zones.ts`) |  | #62 |
| 115.1 / 608.2b « Choose two target creatures controlled by different players » (Run Away Together) : relation vérifiée au lancer et à la résolution | R | `TargetSpec.differentControllers`, `targetSetError`, `legaliteDesCibles` (`effects-match.ts`) |  | #91 |
| 107.3m / 603.3d « tap X target creatures » dans une capacité d'arrivée (Lost in the Maze) : X du sort, exactement X cibles différentes, sinon la capacité est retirée | R | `nombresDeCibles`, `assezDeCiblesDistinctes` (`reducer-cibles.ts`), `Ability.nombresDeCibles` (interface et bots) |  | #64, #79 |
| 608.2d permanents choisis à la résolution, sans cible (Spry and Mighty), et écart de force entre eux | R | `choisirPermanents` (`lecteurs/permanents-choisis.ts`), `PermanentFilter.objets`, quantité `ecartForceChoisis` |  | #50, #56 |
| 101.4 « each player chooses a nonland permanent they control, then returns all other … » (Consuming Tide), « opponents who have more cards in hand than you » | R | `sacrificeKeep.bounce`, quantité `opponentsMoreCards` |  | #91 |
| 505.1a / 506.1 phase de combat supplémentaire où seules certaines créatures peuvent attaquer (Last Night Together) | R | `extraPhases.onlyTargetsFrom`, `extraCombatOnly.ids` (`combat.ts`, `spell-exec/tour-combat.ts`) |  | #63 |
| 608.2c / 701.23 « If a land was destroyed this way, its controller may search for up to two … Otherwise, … a basic land » (Dire-Strain Rampage) | R | `lecteurs/conditions.ts` |  | #82 |
| 702.11d « hexproof from each of its colors » (Tam, Mindful First-Year) | R | `statics-filtres.ts`, `effects-match.ts` |  | #60 |
| 105.3 « becomes the color of your choice », « becomes blue », « becomes colorless » | R | `changerCouleur` (`lecteurs/face-a-face.ts`, `spell-exec/tour-combat.ts`), couche 5 |  | #69 |
| 702.47 raccord à un coût autre que du mana (Veil of Secrecy, Torrent of Stone, Horobi's Whisper) | P | `raccord.ts`, `reducer-actions-lancer.ts` (cartes à la fin de `altPay`), menu `menus/jouer.ts` | le bot ne raccorde pas ; coûts de Roar of Jukai et de Hundred-Talon Strike non lus | #231 |
| 603.4 « if no opponent has more life than that player » (Sword Coast Sailor) | R | `attaqueLePlusHaut` (`triggers-si.ts`) |  | #63 |
| 510.2 « At the end of combat on your turn, if a player was dealt 6 or more combat damage this turn » (Sidequest: Play Blitzball) | R | stat `combatDamageTakenThisTurn`, `playerDamaged.combat` |  | #60 |

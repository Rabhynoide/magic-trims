# Deck Jorn, God of Winter // Kaldring, the Rimestaff (cartes délicates)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Fil Opus ; les cartes simples sont dans `deck-jorn-simples.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 205.4a supertype neige dans les filtres (« snow land », « nonsnow creatures ») : Sunstone | R | `effects-filters.ts`, `statics-filtres.ts` (`snow`, `nonsnow`), PR 766 | | |
| 701.12a-b échange de contrôle de la source et d'« up to one target » ; « If you don't or can't make an exchange, sacrifice ~ » ; « still resolves if its target becomes illegal » (exception à 608.2b) : Gilded Drake | R | `exchangeControlSelf`, `SpellEffects.resolvesIfTargetIllegal` (`reducer-cibles.ts`) | | |
| 205.1b « becomes a Spirit Warrior » remplace les types de créature ; 613.4b force et endurance de base ; condition « If this creature is a Warrior » vérifiée à la résolution : Ascendant Spirit | R | `lecteurs/animation.ts` (`animate` `self` `forever`), `lecteurs/conditions.ts`, condition `selfSubtype` | | |
| 707.9b copie à l'arrivée « except it's legendary and snow in addition to its other types and, if it's a creature, it enters with two additional +1/+1 counters on it and has changeling » : Moritte of the Frost | R | `parseCopyExcept` (`supertypes`, `ifCreature`), `copyDataWith`, `enterAsCopyData` | | |
| 614.6 « would die, exile that card with an ice counter on it instead » ; lancer les cartes exilées d'un adversaire avec ce marqueur tant que la source est là ; mana de source neige dépensé comme de n'importe quelle couleur : Draugr Necromancer | P | `parseGraveyardReplace`, statique `castExiledCounter` (`exileCounterPermissions`), `payFromPool(…, snowAnyColor)` | deux Draugr de joueurs différents : la première permission posée l'emporte ; le symbole hybride n'est pas payé par le mana neige d'une autre couleur | |

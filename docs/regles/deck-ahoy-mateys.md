# Deck Ahoy Mateys (Admiral Brass, Unsinkable) : cartes délicates

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Les cartes simples du deck sont traitées dans une PR à part (fil « cartes simples »).

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 613.1f / 611.2c « target creature … loses all abilities … until end of turn » (Warkite Marauder, Humble) | R | effet `loseAllAbilities` (`modifications.ts`), effet stocké `loseAllAbilities` en couche 6 (`layers.ts`, `maybeStripped`) | | |
| 613.4b / 611.2a « It has base power and toughness 4/4 » sans durée (Admiral Brass, Unsinkable) | R | `setBasePT.forever` (effet stocké `basePT`, durée `forever`) | | |
| « target Pirate creature card from your graveyard » (sous-type et type de carte) | R | `parseGraveyardTarget` (`effects-types.ts`) | | |
| 205.1b « becomes a Pirate in addition to its other types » jusqu'à la fin du tour, avec un mot-clé (Coercive Recruiter) | R | `animate` sur la dernière cible (`lecteurs/animation.ts`) | | |
| 108.3 « creature you control but don't own » (Don Andres) ; anthem « is a Pirate in addition to its other types » en couche 4 | R | `PermFilter.notOwned` (`statics-filtres.ts`, `statics-comptage.ts`), `anthem.addTypes` appliqué (`layers.ts`) | | |
| « a noncreature spell you don't own » (Don Andres) | R | `CastFilter.notOwned` (`triggers-lancer.ts`) | | |

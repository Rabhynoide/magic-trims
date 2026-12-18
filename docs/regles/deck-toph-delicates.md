# Deck Toph, the First Metalbender (cartes délicates)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Fil Opus ; les cartes simples sont traitées dans un autre fil.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 205.1b / 613.1d / 611.2c « Target nonland permanent becomes an artifact in addition to its other types until end of turn » : Liquimetal Torque (sans durée, pour toujours, 611.2a : Memnarch, Ashnod's Transmogrant) | R | effet `addCardTypes` (`lecteurs/animation.ts`), effet continu couche 4 `addCardTypes` (`layers.ts`), `spell-exec/modifications.ts` | | #69 |
| 205.3 / 613.1d « This creature is the chosen type in addition to its other types » : Roaming Throne | R | statique `layered` avec `addSubtypes: "chosen"` et filtre `self` (`statics-lecture.ts`) | | #69 |
| 603.2d « If a triggered ability of another creature you control of the chosen type triggers, it triggers an additional time » : Roaming Throne | R | `triggerDoubler.chosenCreatureType` (`statics-lecture.ts`), `extraTriggers` (`reducer-instances.ts`, type vu par les couches, changelin compris) | | #86 |
| 707.9b / 508.1d « you may have Gogo become a copy of another target creature you control until end of turn, except its name is … . If you do, Gogo and that creature each get +2/+0 and gain haste until end of turn and attack this turn if able » : Gogo, Mysterious Mime | P | `triggers-corps.ts` (`mayBecome` + suite « If you do »), découpage « ~ and that creature each … » (`effects-clauses.ts`), « it gets … and attacks this turn if able » (`effects-trigger.ts`) | « If you do » non revérifié si Gogo est parti avant la résolution (`ecarts.md`) | |

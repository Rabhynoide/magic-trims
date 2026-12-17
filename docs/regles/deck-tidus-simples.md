# Deck Tidus, Yuna's Guardian (cartes simples)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Les cartes délicates sont dans `deck-tidus-delicates.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 122.1 / 603.4 « When a +1/+1 counter is put on ~ », « if a counter was put on ~ this turn », « if ~ has counters on it », « one or more counters on a creature you control » : Fathom Mage, Wakka, Sab-Sunen, Luminous Broodmoth, Reluctant Role Model | R | `triggers-lecture-conditions.ts`, `triggers-lancer.ts` (`selfCounterThisTurn`), `triggers-conditions.ts` (`countersPutTurn`) | « one or more counters » se déclenche par sorte de marqueur posée | #62 |
| 700.5 / 603.10a « a creature with/without <mot-clé> dies » : Luminous Broodmoth, Reluctant Role Model | R | `triggers-lecture-conditions.ts`, `reducer-zones.ts` (mots-clés de l'événement de mort) | | #56 |
| 122.5 / 701.34 doubler les marqueurs d'un filtre, « Monstrosity X, where X is … », « Proliferate X times », déplacer tous les marqueurs sur ~ : Bristly Bill, Maester Seymour, Tromell, The Ozolith | R | `doubleCounters.each`, `monstrosity.x`, `proliferate.times`, `moveAllCounters` | | #50 #63 |
| 118.9 coût alternatif « sacrifice a creature rather than pay ~'s mana cost » : Flare of Fortitude | R | `alternativeSacrifice` (`lecteurs/conditions.ts`, `reducer-actions-lancer.ts`, menu `jouer.ts`) | | #78 |
| 119.7 « Your life total can't change this turn » : Flare of Fortitude | R | `lifeLockTurn` (`spell-exec/tour-combat.ts`, `reducer-permanents.ts`) | | #55 |
| 603.7 « When you next cast a X spell this turn » + « Grand Summon » : Yuna, Grand Summoner | R | `ManaOption.nextCast`, `castTriggerThisTurn.once` | | #74 |
| 509.1b « can't be blocked » sur la créature de l'événement : Rikku | P | `effects-trigger.ts` | lu « ne peut pas être bloquée » sans la précision « par les créatures des adversaires » (même effet en pratique en 1 contre 1, en multijoueur les alliés ne bloquent pas) | #70 |

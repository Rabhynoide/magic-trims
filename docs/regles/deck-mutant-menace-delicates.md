# Deck Mutant Menace (The Wise Mothman) : cartes délicates

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Cartes délicates (fil Opus) ; les cartes simples sont dans un autre fil.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 614.1a / 616.1 « If one or more counters would be put on an artifact or creature you control, that many plus one of each of those kinds of counters are put on that permanent instead » (Winding Constrictor) | R | `counterModify` sans sorte (`statics-lecture.ts`), `counterCount` par sorte de marqueur ; le contrôleur ordonne avec Hardened Scales / Doubling Season (616.1) | | |
| 614.1a / 616.1e « If you would get one or more counters, you get that many plus one of each of those kinds of counters instead » (Winding Constrictor) | R | `energyModify.allKinds`, `playerCounterCount` (`reducer-permanents.ts`) appliqué à l'énergie, aux marqueurs de joueur (`playerCounters`), au poison (`addPoison`) et à la prolifération des joueurs | | |
| 615.1a / 615.5 « If damage would be dealt to this creature while it has a +1/+1 counter on it, prevent that damage, remove that many +1/+1 counters from it, then give each player a rad counter for each +1/+1 counter removed this way » (Bloatfly Swarm) | R | `preventDamage.when` + `then` (statique), suite mise en file `preventionFollowUps` avec le nombre prévenu ; `counterSelf` note les marqueurs retirés (`countersRemoved`) | | #72 |
| 611.2c / 615 « Permanents you control with counters on them gain hexproof and indestructible until end of turn. Prevent all damage that would be dealt to those permanents this turn » (Mutational Advantage) | R | filtre « with counters on them » (`parsePermanentFilter`), groupe fixé à la résolution (`grantAll` note les objets), `PreventTo.thoseGranted` → `toCardIds` | | #56 |

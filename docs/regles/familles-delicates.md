# Familles d'effets, cartes délicates (issues #73, #75, #77, #93, #94)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Fil Opus ; les cartes simples de ces familles sont traitées dans un autre fil.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 603.7 / 400.7 « return that card to the battlefield under your/its owner's control at the beginning of the next end step » (Avacyn, Angel of Horror ; Marchesa ; Resurrection Orb) | R | `eventCardToHandAtEnd.toBattlefield` (`effects-trigger.ts`, `spell-exec/bibliotheque.ts`) : capacité retardée sur la carte de l'événement, rien si elle a quitté le cimetière ; pas lu dans une capacité activée (The Guardian of Forever : carte sacrifiée non suivie) ni après « Exile ~ » (« it ») | | #73 |
| 601.2c « for each opponent, ~ deals N damage to up to one target creature that player controls » (Tri-Sentinel) | R | `lecteurs/degats.ts`, `damage.fromIndex` (une cible par adversaire, `perOpponent`) | | #77 |
| 301.7 / 111.4 jeton Véhicule nommé non-créature « create The Blackjack, a legendary 3/3 colorless Vehicle artifact token with flying and crew 2 » (Setzer ; aussi Wish Good Luck, Mu Yanling) | R | `parseToken` (`TokenSpec.notCreature`), `spell-exec/context.ts` (« Crew N » sur sa propre ligne) | | #77 |
| 701.15 / 611.2b « ~ and that creature are goaded for as long as you control ~ » (Kang, Suspicious Captain) | R | `goad.whileYouControlSource` → `goadedWhileSource.controlled` (`goadersOf`) ; rien si Kang est parti ou a changé de contrôleur avant la résolution | | #77 |
| 120.3a / 614 « As long as you're the monarch, damage doesn't cause you to lose life » (Archon of Coronation) | R | statique `damageNoLifeLoss` (`statics-lecture.ts`), `dealDamage` (`reducer-degats.ts`) : les blessures restent infligées (déclencheurs, monarque volé) | | #94 |

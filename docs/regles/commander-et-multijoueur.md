# Commander (903) et multijoueur (800)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 903.5 deck 100 cartes, singleton, identité de couleur | R | `deck/validate.ts` | | |
| 903.7 40 PV | R | `setup.ts` `startingLife` | | |
| 903.6 / 903.8 commandant en zone de commandement, lancable de là | R | `red.castSpell` (`fromCommand`) | | |
| 903.8 taxe de commandant {2} par lancement depuis la zone | R | `moveCardTo` (`commanderCasts`, seulement command → pile) | | #174 |
| 903.9a cimetière/exil → zone de commandement (« peut ») | R | `checkStateBasedActions`, `askCommanderZone`, action `commanderZone` | choix du propriétaire, la partie attend sa réponse ; action d'état (704.3) : pendant un lancer en attente d'une résolution (608.2g), le choix attend la fin de celle-ci (`castFirst` du réducteur, bot, vue, #875) | #174, #875 |
| 903.9b main/bibliothèque → remplacement optionnel | R | `moveCardTo` (`askReplacementChoice`, options `command` / `stay`) | le propriétaire choisit avant le déplacement : la carte ne passe jamais par la main ou la bibliothèque (aucun déclencheur d'arrivée en main) | #174, #231 |
| 903.10a 21 blessures de commandant (par commandant) | R | `commanderDamage`, `applyCombatHit` | comptent aussi avec Infect | #174 |
| 903.3 partenaires, arrière-plans | R | `validate.ts` (`Pairing`) | | |
| 800.4 / 801 portée d'influence | A | | portée illimitée seulement (Commander standard) | |
| 103.1 ordre du tour aléatoire | R | `setup.ts` | | |
| 724 monarque ; 724.4 le monarque qui quitte la partie (au joueur actif, ou au suivant si c'est lui) ; 104.1 la partie finie, le titre ne passe plus | R | `setMonarch`, `leaveGame`, `Effect.ifDesignation` (« if you're the monarch, … instead », 608.2e), condition `designation` (`opponentMonarch`), événement `becameMonarch` (« whenever you / an opponent becomes the monarch »), « the monarch's end step » (Archivist of Gondor), `turn.monarchAtStart` (« if you were the monarch as the turn began »), `doesntUntap.unlessControllerMonarch` (Fall from Favor) | | |


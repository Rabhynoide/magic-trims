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

| 904.2, 904.6 Archenemy : une équipe contre l'archenemy, tours d'équipe partagés, l'archenemy joue en premier | R | `setup.ts` (`archenemy`), `modes.ts` (`sharedTurns`) | | |
| 904.13b-c Archenemy Commander : 60 PV contre 60 PV partagés par l'équipe (810.8-9), poison par joueur | R | `GAME_MODES.archenemy.defaults`, `poisonSharers` (`sharedTeamPoison: false`) | blessures de commandant aussi comptées par joueur (810.9 : blessures infligées à chaque joueur) | |
| 904.13d / 314 pioche de machinations : 10 cartes au moins, noms différents | R | `schemeDeckProblem` (setup, hôte), `drawSchemeDeck` (salon : tirage au hasard, machinations « full » d'abord) | choix carte par carte dans le salon (`SchemePicker`) ou tirage ; un bot archenemy reçoit une pioche tirée par l'hôte (`setBotSchemes`) | |
| 904.9 / 701.32 mise en marche au début de la première phase principale de l'archenemy (action liée au tour) | R | `reducer-etapes.ts` (`main1`), `setSchemeInMotion` (`reducer-machinations.ts`), événement `schemeSetInMotion`, condition « When you set this scheme in motion » | 701.32c (plusieurs à la suite, Plots That Span Centuries) et « set that scheme in motion again » (My Laughter Echoes) lus (PR 910) ; « Schemes can't be set in motion that turn » lu (`schemesBlockedTurn`, All in Good Time) | |
| 904.8 / 314.4 capacités d'une machination face visible | P | `isCommandObject`, `commandObjectsOf` (déclencheurs, couches, réductions de coût, terrains en plus, prévention), `COMMAND_ZONE_STATICS` (`effects-support.ts`) | les autres sortes de statiques ne jouent pas depuis la zone de commandement : aucune machination actuelle n'est concernée (dégagement au tour adverse ajouté, PR 894 ; un sort par tour, PR 911) | |
| 904.10 / 704.6e retour sous la pioche d'une machination non « Ongoing » | R | `returnFinishedSchemes` (actions d'état), pas pendant un lancer proposé en cours de résolution (704.4, `pendingCast`) | « en attente » ne guette que « When you set this scheme in motion » (pas les déclencheurs d'une autre machination) | #231 |
| 904.11 / 701.33 machinations « Ongoing », « abandon this scheme » | R | `abandonScheme` (effet), « If you do » après l'abandon | | |
| 607.2d « the chosen player » d'une machination (« As / When you set this scheme in motion, choose an opponent ») | R | statique `choosePlayers.onSet` (`setSchemeInMotion`), effet `chooseOpponentForSource`, `chosenPlayers` ; `cantAttackYou.chosenPlayer`, `noUntapGroup.chosenPlayer`, déclencheur `chosenPlayer` | | |
| 608.2d choix faits à la résolution, sans cible, parmi les permanents ou les cartes révélées (My Will Is Irresistible, Nature Demands an Offering…) | R | `spell-exec/choix-table.ts` (`askReplacementChoice`) | | |
| 508.1c / 601.3 interdictions visant un joueur jusqu'au prochain tour d'un autre (Know Evil, Choose Your Champion) | P | `GameState.playerBans` (`banPlayers`, `chooseChampion`), lu par `cantAttack` et `castRestriction`, retiré dans `reducer-etapes.ts` | Know Evil avec moins de trois cibles : l'archenemy répartit les interdictions à la résolution, pas au choix des cibles (601.2c / 603.3d) | #231 |
| 119.7 / 119.8 « redistribute any number of life totals » (You Live Only Because I Will It) | R | `redistributeLife` (`spell-exec/choix-table.ts`) : un total par joueur ou par équipe qui partage ses PV ; un joueur qui ne peut pas gagner (perdre) de PV ne reçoit pas un total plus haut (plus bas) | | |
| 805.4d étape commune d'un tour partagé : une capacité « at the beginning of … » se déclenche une seule fois ; « each player's » / « each opponent's » une fois par joueur si elle parle de « that player » | R | `repeatedTeamStep` (`triggers-conditions.ts`) | | |
| 904.12 Supervillain Rumble (une pioche par joueur) | A | | seul l'archenemy a une pioche | |

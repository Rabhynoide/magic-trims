# Deck Blast from the Past (Sarah Jane Smith et The Fourth Doctor, PR 429)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 700.6 historique (artefact, légendaire, Saga) : filtres, sorts (« the first historic spell you cast each turn has convoke »), cartes en main (« each historic card in your hand has cycling ») | R | `PermFilter.historic`, `grantSpellKeyword.historic`, statique `handGrant` (`handGrantedAbilities`, `view.ts`) | | |
| 601.3 / 305.1 jouer depuis le dessus de la bibliothèque ou le cimetière « once each turn » / « once during each of your turns » (The Fourth Doctor, The Eighth Doctor) ; 603.12 « When you do, create a Food token » | R | `playFromTop.historic/once/whenYouDo`, `playFromGraveyard`, `graveyardPlayOption`, `usePlayPermission` (`altGrantTurn`) | l'appli ne propose la carte du dessus que si le joueur la voit déjà (The Fourth Doctor ne permet pas de la regarder) | #231 |
| 614.12 « As a historic permanent you control enters, it becomes a 7/7 Dinosaur creature in addition to its other types » | R | statique `othersEnterAs`, `enterAsByOthers` à l'arrivée (`animated` sans fin) | | |
| 509.1c « must be blocked by a Dalek if able » | R | `mustBeBlockedBySubtype`, `BlockRequirement.bySubtype` (solveur des obligations) | | |
| 702.33 kicker « put those cards onto the battlefield instead of putting them into your hand » ; 701.23 « search your library and/or graveyard » | R | `search.kickedTo`, `alsoGraveyard`, `shuffle.ifLibrarySearched` | | |
| 702.56 réplique donnée (« Each Saga spell you cast has replicate. The replicate cost is equal to its mana cost »), convocation donnée, lecture anticipée donnée (714.3b) | P | `castSpell` (`printedKicker` synthétisé), `menus.ts`, `hasReadAhead` | lecture anticipée : le chapitre est choisi au lancement au lieu de l'arrivée | #231 |
| Pari (The Seventh Doctor, sans règle propre : rulings de la carte) : carte mise à part face cachée, pari du joueur défenseur, lancer gratuit si le pari est faux, sinon enquête | R | `guessHandCard` (`askReplacementChoice` secret, `pendingCast.onDecline`) | | |
| 901 Planechase : « If you would planeswalk, instead look at the top two cards of your planar deck… » (Susan Foreman) | R | statique `planeswalkLook`, `planeswalk` (choix secret) | | |
| 603.12 « When you sacrifice one or more X this way, … » ; « sacrifice any number of X » | R | `sacrificeAny`, `reflexive.sacrificedThisWay`, `TargetSpec.maxEvent` | | |
| The Second Doctor : « each opponent who does can't attack you or permanents you control during their next turn » | P | `banAttackThisWay.fromDrew` | l'interdiction dure jusqu'au prochain tour du contrôleur au lieu du prochain tour de chaque adversaire | #231 |
| 611.2c « Creatures you control can't be blocked this turn » | R | `grantAll CANT_BE_BLOCKED` (créatures présentes à la résolution) | | |
| The Curse of Fenric : « becomes a 6/6 legendary Horror creature named Fenric and loses all abilities » | P | `animate.name/legendary` (couches 1 à 7) | le nouveau nom s'applique avec la couche 3 | #231 |


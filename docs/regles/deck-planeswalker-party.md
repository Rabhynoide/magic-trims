# Deck Planeswalker Party (Commodore Guff, PR 375)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 606.3 une capacité de loyauté par tour et par planeswalker ; « twice each turn » (Oath of Teferi, The Chain Veil) | R | `loyaltyActivationsAllowed`, `PlayerState.loyaltyActivated`, condition `loyaltyActivatedThisTurn` | | |
| 606.4 coût « −X » (Chandra, Awakened Inferno) | R | `ActivationCost.loyaltyX`, menu (X demandé) | | |
| 306.5b loyauté de départ : copie (« its starting loyalty is 1 »), jeton copie d'un planeswalker, marqueurs en plus à l'arrivée (Oath of Gideon, Spark Double, Semester's End) | R | `newInstance`, `CopyExcept.startingLoyalty` / `extraCounters`, `CardInstance.enterExtraCounters`, `extraEnterCounters` | | |
| 508.1d / 508.1h taxe d'attaque par défenseur (Norn's Annex, {W/P}) et obligation d'attaquer un planeswalker (Gideon Jura +2) | P | `attackTaxFor` / `attackTaxPerCreature`, `GameState.forcedAttacks`, `attackDutyBreach` | {W/P} : le joueur choisit combien de symboles il paie en PV à la déclaration des attaquants (`phyrexianLife`, sélecteur du panneau d'attaque, vue `attackTaxPhyrexian`), les autres en mana si possible (PR 811) ; une taxe d'attaque dispense de l'obligation | #231 |
| 508.1c attaque limitée à l'adversaire le plus proche dans une direction (Teyo −2, gauche = joueur suivant dans l'ordre du tour, 101.4) | R | `GameState.attackDirection`, `nearestOpponent`, `cantAttackPlayer` | | |
| 121 pioche limitée à une carte par tour (Narset, Parter of Veils) | R | statique `opponentsDrawOne`, `drawsLimitedToOne` dans `drawCards` | | |
| 707.10 copies de capacités de loyauté (Jaya's Phoenix, Repeated Reverberation, Leori) | R | effet `delayedCopyTriggers` (déclencheurs retardés `event`, `group`), condition `activated.loyalty` / `planeswalkerType` | | |
| 608.2g lancers gratuits pendant la résolution par plusieurs joueurs (Jace, Architect of Thought −8, Guff Rewrites History) | R | `searchEachExile`, `shuffleTargetsExileUntil`, `pendingCast.queue` + `castPermission.caster` | Jace −8 : le joueur lance les cartes dans l'ordre de son choix (`castSpell` d'une carte de la file, vue `pendingCast.castFirst`, PR 390) (Guff Rewrites History : une cible obligatoire par joueur qui a un permanent valide, `eachRequired`, PR 387) | #231 |
| 701.12 jusqu'à la fin du tour, copie d'un autre permanent (Saheeli −2, « except it's an artifact ») | R | `becomeCopy.who` | | |
| Blessures simultanées « each … deals N damage to that creature » (Sarkhan the Masterless) | P | `eachDealsDamage` vers `eventCreature` | blessures appliquées créature par créature (mêmes résultats sauf déclencheurs de blessures) | #231 |
| 106.6 mana réservé (« Spend this mana only to cast planeswalker / noncreature spells ») avec choix des couleurs | R | `manaCombo.restrict` / `distinct`, `pendingMana`, `restrictedMana` | | |


# Règles officielles (Comprehensive Rules) : état du moteur

Audit du 2026-11-29, `packages/core` sur `main` (2e passage après PR #210 : lignes de combat, batailles, ordre des déclencheurs et rebond remises à jour). **Exigence du user : tout ce qui est implémenté doit respecter les règles complètes actuelles.** Avant d'ajouter un effet, lire la ligne de la section concernée : elle dit où est le code et quel écart connu éviter d'aggraver.

Statut : **R** respectée · **P** partielle · **A** absente. Une issue GitHub (`bug`, `area: engine`) existe pour chaque écart important (colonne Issue). Fichiers dans `packages/core/src/` ; `red.` = `reducer.ts`.

Principe de conception à garder en tête : les règles ne sont imposées que si `settings.enforceRules` (sinon contournement manuel voulu par le user). Les choix du joueur sont parfois remplacés par un automatisme : c'est la source de la plupart des écarts ci-dessous.

## Tours, phases, étapes (500 à 514)

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 500.1 / 501–505 structure du tour | R | `turn.ts`, `red.enterStep`, `startTurn` | | |
| 500.4 mana vidé à chaque fin d'étape | R | `red.enterStep` (hors mana « gardé ») | | |
| 500.7 / 500.8 tours et phases supplémentaires | R | `extraTurn`, `extraPhases`, `g.extraTurns`, `g.turn.extraPhases`, `followingStep` | le dernier tour / la dernière phase créé(e) a lieu en premier ; le tour supplémentaire n'avance pas l'ordre du tour | |
| 502 dégagement, 502.1 retour de hors phase | R | `enterStep("untap")`, `phaseIn` | | |
| 504 pioche, 103.8 premier joueur | R | `skipsFirstDraw` | | |
| 508.8 combat sans attaquant | R | `followingStep` | | |
| 514.1 défausse à la taille de main | R | `handSizeDiscards` | la défausse passe après la fin des effets « jusqu'à la fin du tour » (514.2 devrait être après) : sans effet visible | |
| 514.3a nettoyage avec déclencheur / action d'état → nouvelle étape de nettoyage | R | `passTurn`, `cleanupAgain` | une capacité déclenchée pendant le nettoyage donne la priorité, puis une nouvelle étape de nettoyage a lieu | |
| 103.5 mulligan (Londres, premier gratuit) | R | `red.mulligan` | | |

## Priorité et pile (117, 405, 601 à 608)

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 117.3 priorité au joueur actif, puis après lancement/résolution | R | `updatePriority`, `passPriority` | | |
| 117.4 tous passent à la suite → résolution | R | `passPriority` | | |
| 117.4 pile vide : tous passent → étape suivante | P | `openResponseWindow`, `priorityStops` | choix du user : l'étape avance sur action du joueur actif, les autres répondent seulement s'ils ont un arrêt ; jamais de passage auto selon la main | |
| 601.2 lancement (ordre annonce, modes, cibles, coûts) | P | `red.castSpell` (~l. 560-740) | modes/cibles avant coûts : OK ; additional costs limités à sacrifice/PV/improvise/kicker (mana, multikicker, sacrifier, engager) | |
| 601.2g/h paiement du mana par le joueur | R | `payMana` (`payWith`), `suggestPayment`, `mana.ts payFromPool`, `menus.ts chooseManaSources` | | |
| 601.2f hausses/baisses de coût | P | `costReductions`, `selfCostReduction`, taxe | un seul nombre générique net ; pas d'ordre hausses puis baisses pour le mana coloré | |
| 118.9 un seul coût alternatif | R | `alternative`, `evoke` | | |
| 307 / 304 / 117.1 timing (rituel, éclair) | R | `assertSorceryTiming`, `fast` | | |
| 608.2b cibles toutes illégales → pas de résolution | R | `red.resolveTop` | | |
| 608.2b cible partiellement illégale | P | `legal` passé à `applySpellEffects` | OK pour les cas courants | |
| 608.3b aura sans cible légale | R | `resolveTop` | | |
| 707.10 copie de sort | R | `copySpellOnStack` | | |
| 702.33 kicker (coût supplémentaire facultatif, « if it was kicked ») | P | `castSpell` (`kicked`, `kickCount`), `kickerInfo`, `entersWithCounters` (`condition: "kicked"`, `count: "kicks"`), `TriggeredAbility.ifKicked`, `Effect.ifNotKicked` | lus : kicker en mana, multikicker (702.33c, `kickCount`, « for each time it was kicked » : `Quantity.kicks`), kicker « Sacrifice a … » / « Tap an untapped … » (702.33a, réutilise `sacrifice` / `tapCost`), « When ~ enters, if it was kicked » (702.33d, au déclenchement), « If ~ was kicked, … instead » (remplace la phrase précédente). Manquent : plusieurs kickers distincts (702.33b, « and/or »), kicker {X}, « kicked with its {W} kicker », cibles qui dépendent du kicker (Tear Asunder) | #231 |
| 702.62 suspension (action spéciale, marqueurs de temps, deux capacités déclenchées, lancer gratuit pendant la résolution, célérité) | R | `red.suspend`, `suspendInfo`, `SUSPEND_TICK` / `SUSPEND_CAST` (`flushTriggers`), `suspendTick`, `suspendCast`, `GameState.pendingCast`, action `declineCast` | le lancer gratuit se fait pendant la résolution de la seconde capacité (608.2g) : tant que le joueur n'a ni lancé ni renoncé, personne d'autre n'agit (bot et chrono renoncent) ; même mécanisme pour la cascade (702.85) ; rebond (702.88) pas encore concerné | |
| 702.88 rebond (exil à la résolution, relancer gratuitement au début de l'entretien suivant, sinon reste exilé) | R | `finishSpell` (`rebound`), `offerRebound`, `GameState.pendingCast`, action `declineCast` | proposé une carte à la fois pendant l'entretien, avant toute autre action (la capacité retardée ne passe pas par la pile) | |
| 702.37 morph / mégamorphe (face cachée pour {3}, retournement, marqueur de mégamorphe) ; 702.168 déguisement (face cachée avec la garde {2}) | P | `red.castMorph`, `red.turnFaceUp`, `morphInfo` (`disguise`), `DISGUISE_WARD` (capacité donnée dans `flushTriggers`), événement `turnedFaceUp` | coûts lus : mana, PV, défausser une carte, révéler une carte d'une couleur de sa main ; pas de morph « sacrifier » ni à plusieurs cartes ; pas de révélation de la carte face cachée en fin de partie ; vue des adversaires : carte de rappel « Une créature mystérieuse » pour le déguisement (parade {2} publique), force et endurance publiques (`faceDownStats`) | |
| 702.29 cyclage, bloodrush (ligne « Bloodrush — »), canalisation : capacités activées depuis la main | R | `parseActivatedLine` (`zone: "hand"`) | cyclage à X (`activateAbility.x`) et événement `cycled` (« when you cycle ») lus ; autres coûts de cyclage non couverts | |
| 700.2d même mode plusieurs fois (« You may choose the same mode more than once ») | R | `SpellEffects.modes.repeat`, `checkModes`, `flattenModes` | | |
| 115.3 un même objet ne peut être choisi deux fois pour un même « target » | P | `TargetSpec.distinct`, `duplicateTargetError` | seulement pour « jusqu'à N » lus par le moteur (Regenesis) | |
| 115 / 702.21 cibles, protection, garde | P | `isLegalTarget`, `emitTargeted` | protection par couleur, type, « everything » et « each opponent » (702.16, joueur ou permanent : `playerProtectedFrom`) : ciblage par les sorts et capacités de l'adversaire, blessures | |
| 702.34 rétrospective (flashback), 702.146 perturbation (disturb, face arrière), 702.138 échappée (Underworld Breach : coût de mana + trois autres cartes exilées) | R | `castSpell.graveyardCast`, `graveyardCastOption`, `escapeCards`, `CardInstance.exileIfLeaves` (exil à la place du cimetière en quittant la pile, `moveCardTo`) | l'échappée n'existe que par Underworld Breach (pas de mot-clé « Escape » imprimé) ; pas de rétrospective par un effet qui la donne | #96 |
| 702.51 convocation (convoke) | R | `castSpell.convoke`, `convokeCards` (une créature paie son symbole de couleur, sinon {1}) | | |
| 707.10 copier un sort ou une capacité sur la pile (« copy it », Mister Fantastic copie une capacité déclenchée) | P | `copySpellOnStack`, effets `copySpell` / `copyTriggered`, `delayedCopyCast` (Galvanic Iteration, capacité retardée 603.7) | « choisir de nouvelles cibles » : le contrôleur choisit les cibles de la copie d'une capacité (il peut reprendre les mêmes) ; la capacité retardée copie le sort dès le lancement | |

## Déclencheurs (603)

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 603.2 / 603.3 mise sur la pile à la prochaine priorité | R | `red.flushTriggers` | | |
| 603.3b ordre APNAP entre contrôleurs | R | `flushTriggers` (tri par `priorityUnits`) | | |
| 603.3b ordre choisi par un même contrôleur | R | `flushTriggers`, `GameState.triggerOrder`, action `orderTriggers` | le contrôleur ordonne ses déclencheurs simultanés ; bot et chrono gardent l'ordre actuel | |
| 603.3d cibles choisies à la mise sur la pile | P | `assignAbilityTargets`, `exchangePairLegal` | choisies d'office quand un seul choix ; sinon `needsTargets` ; la relation d'un échange de contrôle (valeur de mana, type partagé) fait partie du ciblage | |
| 603.4 « si » intervenant (au déclenchement et à la résolution) | P | `trigger.onlyIf`, `trigger.ifControls` (« if you control a creature with power 4 or greater »), `trigger.ifState` (vie perdue, marqueurs, « if you've cast a noncreature spell this turn » via `castHistory`), `resolveAbility` | vérifié aux deux moments pour les conditions courantes | |
| 603.6 « quitte le champ de bataille » (regarde en arrière) | R | `flushTriggers` (`dies`, `leaves`) | | |
| 603.7 déclencheurs retardés | P | `delayedReturns`, `endOfCombatExile` | seulement quelques formes | |
| 603.2c « une ou plusieurs » | R | `batched`, `oncePerTurn` | | |
| 603.10 « When you lose control of ~ » (Khârn) : regarde en arrière, contrôlée par le joueur qui a perdu le contrôle | R | condition `lostControl`, `controlChanged.previousControllerId`, source `lostControl` dans `flushTriggers` | quitter le champ de bataille n'est pas perdre le contrôle | |
| 603.10a « Whenever this Equipment becomes unattached from a permanent, sacrifice that permanent » (Grafted Exoskeleton) : regarde en arrière si l'Équipement quitte le champ de bataille ; « When this Aura is put into a graveyard from the battlefield, return it to its owner's hand » (Rancor) | R | événement `unattached` (`emitUnattached`), `sacrificeEvent`, condition `leaves` (`to: graveyard`), `eventCardToHand` | | |
| « Put up to four target cards from your graveyard on the bottom of your library in any order » (Bow of Nylea) ; « That player may search their library for a land card with a basic land type » (Boseiju) | R | `fromGraveyard` (`libraryBottom`), `search.who.controllerOf` | l'ordre au-dessous de la bibliothèque est celui des cibles choisies | |
| 603.8 déclencheurs d'état (« When you have 20 or more life », Transcendence) | R | condition `lifeAtLeast`, événement `lifeState` émis dans `checkStateBasedActions` | ne se redéclenche pas tant que la capacité est sur la pile ; seule la forme « you have N or more life » est lue | |
| 603.2 « devient engagé » pour la source elle-même (City of Brass) | R | condition `tapped.self`, `tapCard` (aussi pour l'engagement manuel et la régénération) | | |
| 113.6 capacité qui fonctionne depuis le cimetière (Deathmist Raptor) | P | `TriggeredAbility.fromGraveyard`, `flushTriggers` | seulement « return this card from your graveyard to the battlefield » ; la face (visible ou cachée) est choisie à la réponse (`decideOptional.faceDown`) | |
| 207.2 révolte (« a permanent left the battlefield under your control this turn ») | R | `PlayerState.leftBattlefieldTurn`, `entersWithCounters` (`condition: "revolt"`) | lu pour l'arrivée avec des marqueurs seulement | |

## Actions d'état (704)

Fonction : `red.checkStateBasedActions`, appelée après chaque action, boucle jusqu'à stabilité (704.3).

| Règle | St. | Écart | Issue |
|---|---|---|---|
| 704.5a/b/c PV ≤ 0, pioche vide, 10 marqueurs poison | R | « You don't lose the game for having 0 or less life » (Transcendence) : statique `noLoseAtZeroLife`, `eliminationReason(…, lifeIgnored)` | |
| 704.5f/g/h endurance ≤ 0, blessures létales, tueur au contact | R | endurance inconnue (`*`) ignorée volontairement | |
| 704.5j règle des légendes | R | `legendRule`, `keepLegend`, `legendChoices` | le joueur choisit laquelle garder ; le bot et le chrono gardent la plus récente ; `noLegendRule.creaturesOnly` (Council of Reeds : seulement les créatures légendaires) | |
| 704.5m aura sans hôte / hôte illégal | R | `illegalAttachments` (reducer) | hôte quitte le jeu, ne correspond plus à « Enchant … », est protégé de l'aura, ou joueur hôte parti / non conforme (« Enchant opponent ») | |
| 704.5n équipement / fortification mal attaché | R | `illegalAttachments` | Équipement attaché à un non-créature, Fortification à un non-terrain, ou hôte protégé (toute qualité) : se détache | |
| 704.5q marqueurs +1/+1 et −1/−1 | R | | |
| 704.5i planeswalker sans loyauté | R | | |
| 704.5s saga au dernier chapitre | R | | |
| 704.5d jeton hors du champ de bataille | R | supprimé à la sortie (`moveCardTo`) | |
| 704.5v / 704.5w batailles (défense 0, protecteur illégal), 310 | R | `checkStateBasedActions` (l. « Bataille sans marqueur de défense »), `castSpell` (choix du protecteur) | | |
| 800.4 joueur qui quitte la partie | P | `leaveGame` : cartes exilées, permanents rendus ; objets de pile et effets du joueur non retirés | |
| 104.3 défaites simultanées = match nul | R | `checkStateBasedActions` | |

## Combat (506 à 511)

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 508.1 déclaration, engager, vigilance, taxes d'attaque | R | `red.declareAttackers` | | |
| 508.1b attaquer un planeswalker ou une bataille | R | `combat.attackers` (joueur) + `combat.attackTargets` (permanent attaqué), `red.declareAttackers`, `combat.ts` | le protecteur d'une bataille et le contrôleur d'un planeswalker défendent | |
| 508.1 déclencheur « attaque un joueur qui a plus de vie que vous » (Namor), « les autres créatures qui attaquent ce joueur » | R | `defender: "moreLife"` (`conditionMatches`), `grantAll.sameDefender` | la comparaison se fait à la déclaration d'attaque | |
| 614.1 / 120.3 blessures non liées au combat +N d'une source du contrôleur vers un adversaire ou son permanent (Artist's Talent, niveau 3) | R | `noncombatDamageBonus` dans `modifyDamage` | | |
| 603.12 capacités réflexes « When you do, … » (Invisible Woman, Lockjaw, The Thing) : mises sur la pile après l'effet, cibles choisies à ce moment-là | R | `Effect.reflexive`, `StackAbility.reflexive` (`stackTrigger`), `case "reflexive"` | | |
| 701.17 / 117.3 « exile all creatures and graveyards », le sort va au fond de la bibliothèque de son propriétaire (Ultimate Nullification) | R | `exileAll`, `exileGraveyards`, `selfToLibraryBottom` | | |
| 701.17 sacrifier tous les autres permanents non-terrain sauf un artefact, une créature, un enchantement et un planeswalker choisis par joueur (Tragic Arrogance) | R | `keepOnePerPlayer.types` / `allNonland`, `keepKey` | un permanent déjà choisi pour un type ne peut pas l'être pour un autre ; l'ordre des types est celui du texte | |
| 613 / 110.2 « each player gains control of all creatures they own » (Alicia Masters) | R | `returnControlAll`, `giveControl` | | |
| 115.1 / 601.2c « any number of target » : de zéro à autant de cibles que d'objets légaux, choisies en mettant sur la pile (Clever Concealment, The Thing) | R | `TargetSpec.anyNumber`, `expandTargetSpecs`, `specAt`, `phaseOut.fromIndex`, `doubleCounters` | l'interface propose autant d'emplacements que d'objets sur la table ; aucune capacité activée n'a encore de telle cible | |
| 701.19 recherche filtrée par couleur / valeur de mana (Natural Order, Green Sun's Zenith, Eldritch Evolution : LKI de la créature sacrifiée), « library and/or graveyard » (Finale of Devastation), « shuffle and put the card on top » (Worldly Tutor) ; 608.2h sort mélangé dans la bibliothèque en se résolvant | R | `search` (`colors`, `alsoGraveyard`, `mv`), `shuffle.ifLibrarySearched`, `SpellEffects.shuffleSelf`, `CardInstance.sacrificedStats` | Finale : si rien n'est pris, on considère que la bibliothèque a été fouillée (mélange) | |
| 701.19 / 614.6 Fabled Passage : « then if you control four or more lands, untap that land » | R | `search.untapIfLands` | | |
| 508.1d obligations d'attaquer (goad, « attacks each combat if able ») | P | `goadedBy`, `combatDuty` `ATTACKS_EACH_COMBAT` (Khârn : statique `attacksOrBlocks`, qui donne aussi « blocks each combat if able »), vérifiés dans `red.declareAttackers` et `attackDutyBreach` (on ne peut pas quitter l'étape sans déclarer : le tour s'arrête à la déclaration), respectés par le bot | une taxe d'attaque n'est jamais exigée (508.1d) ; avec « une seule créature peut attaquer », l'obligation n'est pas vérifiée dès qu'une créature attaque | |
| 509.1b restrictions de blocage | R | `combat.blockRestriction` (appelée par `red.declareBlockers`, `canBlock`, bot) | vol/portée, imblocable, peur, intimidation, rôder, cavalerie, ombre, marcheurs de terrain, protection (couleurs, « creatures », « everything », monocolored/multicolored, sous-type). Absent : « can block only creatures with flying », protection de la couleur choisie | #172 |
| 509.1b menace | R | `declareBlockers` | | |
| 509.1c obligations de blocage | R | `Card.blockRequirements` (« blocks ~ this turn if able », Tangle Angler), pseudo-mots-clés / statiques `combatDuty` (« All creatures able to block ~ / enchanted creature do so » comme Lure et Taunting Elf, « must be blocked if able », « blocks each combat if able », aussi donnés jusqu'à la fin du tour par un effet), `blockRequirementsOf` / `planBlockRequirements` (recherche du maximum d'exigences respectables, menace, « un seul bloqueur » et autres restrictions comprises), vérifiés dans `red.declareBlockers`, respectés par le bot (`requiredBlocks`) | en tours partagés (2HG), une exigence « must be blocked » est vérifiée par joueur défenseur, pas pour l'équipe | |
| 510.1 répartition des blessures par l'attaquant | R | `red.assignCombatDamage`, `damageSplitError`, `combat.damagePending`, panneau de répartition, bot (`bot.ts`) | règle actuelle (pas d'ordre des bloqueurs) : l'attaquant répartit librement ; le piétinement impose le létal à tous les bloqueurs avant le surplus | |
| 510.1c piétinement, 702.19 | R | idem | l'excédent va au joueur, au planeswalker ou à la bataille attaqués ; contact mortel : 1 blessure est létale | |
| 702.7 / 702.4 initiative, double initiative | R | passes `first` / `regular` | | |
| 702.2 contact mortel, 702.15 lien de vie, 702.90 infect/wither | R | `applyCombatHit` | | |
| 120.3 blessures hors combat : infect/wither (poison, marqueurs -1/-1), lien de vie, contact mortel | R | `dealDamage`, `creatureDamage` (fight, morsure) | | |
| 120.4a « excess damage » (Ram Through : piétinement, surplus au contrôleur) | R | `case "bite"` (blessures déjà subies et contact mortel comptés) | | |
| 701.12b échanger le contrôle d'une créature et d'un sort (Perplexing Chimera) ; 115.7 nouvelles cibles au choix du nouveau contrôleur | R | `exchangeWithEventSpell`, `newTargets` / `chooseCopyTargets` | rien n'est échangé si l'un des deux n'est plus là ou n'appartient plus au bon joueur ; le nouveau contrôleur doit redonner les cibles (il peut garder les mêmes) | |
| 615 / 616 prévention avec changement de contrôle (Khârn : « an opponent of your choice gains control of it ») | R | statique `preventSelfGiveControl` (`modifyDamage`), `askReplacementChoice`, `CardInstance.betrayedTo` | le changement de contrôle est appliqué aux actions d'état qui suivent les blessures (avant toute priorité) | |
| 701.12 combat (fight) : blessures simultanées, aucune si une cible est illégale | R | `case "fight"` | | |
| 701.25 surveillance (« Surveil N ») : regarder N cartes, en mettre au cimetière, le reste au-dessus dans l'ordre choisi ; « Whenever you surveil » (« for the first time each turn ») ; 701.25c « surveil 0 » n'est pas une surveillance (avec une bibliothèque vide, c'en est une) | P | effet `scry` (`surveil`, `after`), `startScry`, `startLateSurveil`, action `scry`, `noteSurveil`, `TriggerEvent.surveilled`, `PlayerState.surveilsThisTurn` | gérée en premier effet (avant le reste) ou en dernier effet (la résolution s'arrête à la fin) ; au milieu d'autres effets d'un même texte, elle reste à faire à la main ; dans un sort à plusieurs modes choisis, une surveillance qui n'est pas le premier effet se fait à la fin de la résolution ; Enhanced Surveillance et Eye of Duskmantle non gérés | #93 |
| 701.27 prolifération : choix de tout permanent et/ou joueur qui a un marqueur | R | `case "proliferate"`, `startCardChoice` (options `joueur:<id>` pour les joueurs) | les marqueurs posés plus tôt par le même effet sont proposés d'avance | |
| 509.3c/d « becomes blocked » (une fois par combat), « becomes blocked by a creature » (une fois par bloqueur) | R | événements `blocked` et `blockedBy` (`declareBlockers`) | blocage par effet ou créature arrivée bloqueuse : non géré | |
| 903.10a 21 blessures de commandant (par commandant) | R | `commanderDamage`, `applyCombatHit` | comptent aussi avec Infect | #174 |
| 702.9 vol, 702.17 portée | R | `canBlock`, `declareBlockers` | | |
| 702.13 intimidation, 702.28 ombre, 702.31 cavalerie, 702.14 marche | R | `COMBAT_KEYWORDS` | | |
| 702.16 protection | P | `protectionColors`, `protectedFromObject`, `playerProtectedFrom` | blocage, ciblage, blessures, attachement (704.5m/n) pour couleurs, types, « everything », « each opponent » (permanent ou joueur, « until your next turn » compris). Absent : protection contre un joueur précis choisi ou ciblé (« protection from the chosen player ») : le moteur n'a pas de choix de joueur mémorisé et aucune carte connue ne l'utilise | |

## Mana et coûts (106, 107, 118, 202)

| Règle | St. | Où | Écart |
|---|---|---|---|
| 106 mana, types, réserve | R | `mana.ts` | |
| 107.4 hybride, phyrexien | R | `parseManaCost`, `payFromPool` | {S} neige absent |
| 605 capacités de mana sans pile ; 605.3 effet supplémentaire de la capacité (blessures d'Ancient Tomb et des terrains de douleur, PV payés des terrains de l'Horizon) appliqué à l'activation, aussi pendant le paiement d'un coût | R | `tapForMana`, `ManaOption` (`damage`, `life`) | mana de déclencheurs « Whenever ~ becomes tapped » (City of Brass) non géré ici | |
| 605 capacité de mana activée depuis la main (Elvish Spirit Guide : « Exile this card from your hand ») | R | `ActivationCost.fromHand`, `zone: "hand"` | | |
| 118.3 / 119 payer des PV, ne pas pouvoir | R | `payLife` | |
| 118.9 coût alternatif en PV sous condition (Snuff Out : « If you control a Swamp, you may pay 4 life ») | R | `SpellEffects.alternativeLife` / `alternativeIfControls`, `red.castSpell` | le coût en PV n'est demandé que si on a assez de PV (119.4) | |
| 118.9 coûts alternatifs : un adversaire choisi gagne des PV (Invigorate), exiler une carte d'une couleur de sa main hors de son tour (Force of Vigor) | R | `alternativeOpponentLife` (`castSpell.lifeOpponent`), `alternativeExileColor`, `alternativeNotYourTurn` (`castSpell.evokeExile`) | Invigorate : le coût est accepté même si l'adversaire ne peut pas gagner de PV (gain refusé et journalisé) | |
| 119.4 / 614.1 la perte de vie réellement subie est doublée (Bloodletter) ; payer des PV n'est pas en perdre | R | `statics.lifeLossMultiplier`, `changeLife` (retourne la perte réelle), `dealDamage`, `applyCombatHit` | un seul remplacement de perte de vie existe : pas de choix d'ordre (616.1) à poser | |
| 603.4 « intervening if » sur l'état (vie perdue ce tour, marqueurs de la source), événement « une carte est mise dans un cimetière » (Bloodchief Ascension) ; 605.1a mana de dévotion à la couleur choisie (Nykthos) ; 702.x Canalisation (Takenuma) | R | `ifState` / `ifStateHolds`, `toGraveyard`, `devotionToChosen`, `returnChoose` | aucun écart connu | |
| 603.4 « if you control another Elf » (Dwynen's Elite : la source ne compte pas, vérifié au déclenchement et à la résolution) ; 118.8 coût « Discard a creature card » (Fauna Shaman) ; 702.10 / 611.3 « All creatures have haste » (Concordant Crossroads, effet statique sur tous les joueurs) ; 701.19 recherche d'un sous-type puis dessus (Elvish Harbinger) | R | `ifControls.another`, `ActivationCost.discardType`, `parseAnthemBase` (« all creatures »), `search` `libraryTop` | aucun écart connu | |
| 603.7 capacité retardée « Whenever you cast a creature spell this turn » (Glimpse of Nature, répétée jusqu'à la fin du tour) ; 509.1b / 611 « creatures with power less than this creature's power can't block creatures you control » (Champion of Lambholt, force comparée à la force actuelle) ; 118.8 coût « Return a Forest you control to its owner's hand » (Quirion Ranger, Wirewood Symbiote : la carte retourne en main, ce n'est pas un sacrifice) | R | `castTriggerThisTurn`, `cantBlockYoursWeaker` (`blockRestriction`), `ActivationCost.sacrificeReturn` | aucun écart connu | |
| 305.? / 601.3 jouer la carte du dessus de la bibliothèque (Bolas's Citadel : PV égaux à la valeur de mana ; Realmwalker : créatures du type choisi, en mana) ; 400.? regarder la carte du dessus à tout moment ; 702.10 / 302.6 « activate abilities as though haste » (Thousand-Year Elixir, Tyvar) ; 605 mana restreint avec coût de mana (Castle Garenbrig) ; 613 « base power and toughness 5/5 and becomes a Dinosaur in addition » (Allosaurus Shepherd) ; 701.15 régénération ciblée (Ezuri) ; 107.? {Q} (Umbral Mantle) ; 614 « Green spells can't be countered » | P | `playFromTop` / `topPlayOption`, `lookTop`, `abilitiesAsHaste`, `ManaEffect.restrict`, `animate` (filtre), `regenerate.target`, `ActivationCost.untapAttached`, `pumpAttached`, `uncounterable.color`, `returnChoose` (`to`, `maxMv`) | Citadel : le choix payer en mana / en PV n'existe pas quand les deux effets conviennent (Realmwalker + Citadel : mana préféré) ; la source ne peut pas être sacrifiée parmi les dix permanents de son propre coût ; la capacité donnée par Umbral Mantle est portée par l'équipement | |
| 701.47 amass (Armée créée si besoin, choix de l'Armée, sous-type ajouté en couche 4) ; 702.166 Bargain (sacrifice facultatif en coût supplémentaire) ; lancer gratuitement une carte exilée en cours de résolution (608.2g) | P | `amass`, `addSubtypes` (couches), `castSpell.bargain`, `castExiledFree`, `exiledToHandUnlessCast` | le choix « lancer ? » se pose avant la résolution et le lancer se fait ensuite (jusqu'à la fin de l'étape, sinon la carte va en main) au lieu d'en plein milieu de la résolution | |
| 614.12 / 608.2 « choisissez deux joueurs » (Sower of Discord) ; 603.2 « damage is dealt to a player » (toute source) | R | `choosePlayers`, `chosenPlayers`, événement `playerDamaged`, `otherChosenLoses` | aucun écart connu | |
| 701.19 / 722 contrôle d'un joueur pendant sa recherche (Opposition Agent) ; 609.4b mana dépensé comme de n'importe quelle couleur | R | `searchHijack` (`searchHijacker`), `searchedBy`, `castPermission.anyColor` | seules les recherches par l'effet « search » sont détournées (pas les autres formes de recherche) | |
| 702.x Orcish Bowmasters : « sauf la première carte piochée à l'étape de pioche » | R | `drawStepNth`, `exceptFirstInDrawStep` | aucun écart connu | |
| 614.12 « entre sur le champ de bataille … à la place » avec choix (Lake of the Dead, Castle Locthwain) ; « engagé sauf si trois autres Marais » (614.1c) | R | `statics.entersInstead`, `paidEntersInstead` (`moveCardTo`), `askReplacementChoice` | un seul remplacement d entrée à la fois : pas de choix d ordre entre plusieurs (616.1) | |
| 603.7 / 702.x déclencheur retardé « exiled this way » (Necropotence), empreinte (Chrome Mox) | R | `delayedToHand`, `g.delayedTriggers` (passent par la pile), `imprint`, `cardManaDetailed` | l empreinte est perdue quand la carte quitte le champ de bataille (400.7) | |
| 702.120 escalade (Collective Effort) : coût supplémentaire par mode choisi | R | `parseEscalate`, `modesCost`, `castSpell.escalateTap` | aucun écart connu | |
| 701.6 « contrer sauf si son contrôleur paie » (Quantum Misalignment) ; « ne peut pas être contrée » (702.x / 101.2) | R | `counter.unlessPay`, `statics.uncounterable`, `cantBeCountered` | le paiement passe par `cardChoice.payMana` | |
| 614.6 « exilée à la place » (Dragon Man, 400.x) ; défausse comme coût pour lancer depuis le cimetière | R | `statics.exileInsteadOfGraveyard`, `castPermission.exileInstead`, `graveyardCast "discard"` | aucun écart connu | |
| 115.4 « can't be the target of spells or abilities your opponents control this turn » (Vines of Vastwood : adversaires du lanceur, pas du contrôleur) | R | pseudo-mot-clé `OPPONENT_UNTARGETABLE` + joueur, `isLegalTarget` | ce n'est pas la défense talismanique (n'est pas « hexproof ») | |
| 702.33 « If ~ was kicked, … » dans un sort | R | `Effect.ifKicked`, `Effect.ifNotKicked`, `card.kicked` | « … instead » remplace la phrase d'avant en entier | #231 |
| 603.7 déclencheur retardé « At the beginning of the next end step, destroy that creature if it attacked this turn » (Berserk) ; 508.1 « attacked this turn » | R | `delayedDestroyTarget`, `destroyEvent.ifAttacked`, `CardInstance.attackedTurn` | si la créature quitte le champ de bataille et revient puis attaque le même tour, elle peut être détruite (même instance) | |
| 601.3 « Cast this spell only before the combat damage step » (Berserk) | P | `castOnly: "beforeCombatDamage"` | lancement permis seulement du début du tour à l'étape des bloqueurs ; un combat supplémentaire après la deuxième phase principale n'est pas pris en compte | |
| 702.11d hexproof from [couleur] : bloque sorts et capacités des adversaires de cette couleur | R | `hexproofFromColors`, `isLegalTarget` | aucun écart connu | |
| 603.2d « se déclenche une fois de plus » limité aux créatures légendaires (Annie Joins Up) ; cibles aléatoires | R | `triggerDoubler.legendaryCreature`, `TargetSpec.random` | aucun écart connu | |
| Power-up (Power Pack) : capacité activée une fois, coût réduit du coût de mana de la carte | R | `activated.powerUp`, `subtractManaCost`, `powerUpUsed` | suit le texte de rappel des cartes (règle absente des CR d’avril 2025) ; réduction symbole par symbole | |
| Paradigme (Improvisation Capstone) : exil à la résolution, copie gratuite à chaque entretien | R | `registerParadigm`, `delayedTriggers.repeat`, `castAmongExiled`, `exileUntilTotalMv`, `castCopyEventCard` | limité aux sorts sans cible ; suit le texte de rappel (la règle 702.170 de ces CR est Plot (« complot »)) ; le {3} de l’Ermite est payé automatiquement | |
| 608.2g lancer pendant la résolution (Hurkyl, Human Torch, Shark Typhoon) | R | `pendingCast`, `delayedCastExiled`, `castEventCardFree`, `copySelf` | aucun écart connu | |
| 608.2g lancer un sort de sa main gratuitement pendant la résolution (Rishkar's Expertise) ; la pioche qui précède se fait avant le choix | R | `castFromHandFree` (`drawFirst`), `castPermission.fromHand`, `pendingCast` | même approximation que la ligne au-dessus : le sort est lancé juste après la résolution, pas en plein milieu | |
| 701.9 défausser : la carte va au cimetière puis l'événement « discarded » (Liliana's Caress, Necropotence) | R | `discardCard`, `TriggerEvent.discarded` | | |
| 604 / 613 effets statiques conditionnels « as long as … » (seuil, métalcraft, hellbent, délire, « you control a Swamp », points de vie, main, marqueurs, « it's attacking », sorts lancés ou cartes piochées ce tour) sur soi-même ou sur un seigneur | R | `parseStaticCondition`, `staticConditionHolds`, `StaticAbility.conditionalSelf`, `anthem.when`, `layers.ts` (réévalué à chaque calcul des couches) | pas lus : maximum de couleur (Djinns), bénédiction de la cité, événements « this turn » sans suivi (célébration, crime, gain de vie), conditions multiples (« …, haste as long as … ») | #55 |
| 601.2b / 601.2f coûts supplémentaires imprimés d'un permanent (sacrifier, engager, défausser une carte) et réductions de coût conditionnelles ou variables du sort lui-même (« if you control a Desert », « for each instant and sorcery card in your graveyard », domaine, « where X is the greatest toughness… ») ; « The second spell you cast each turn costs {2} less » | P | `printedAdditionalCost` (`effects-support.ts`), `castSpell` (`printedCost`), `selfCost.when`, `CountSpec` (`anyOf`, `domain`, `opponents`, `graveyardManaValues`), `costReduction.nthEachTurn` | pas lus : coût supplémentaire à choix (« X or pay {2} », « reveal a Kithkin card from your hand or pay {3} », « behold »), exiler des cartes du cimetière, engager plusieurs permanents ; réduction pour un sort lancé depuis le cimetière, par cible, ou d'une capacité activée (« This ability costs {1} less to activate ») | #53 |
| 702.108 prowess, 702.83 exalted, 702.45 bushido, 702.25 flanking, 702.46 soulshift, 702.30 écho, 702.40 tempête, 702.114 devoid (une capacité par exemplaire, lue comme la règle qui la définit) | R | `simpleKeywordTriggers` (`triggers.ts`), conditions `attack.alone`, `combat.orBecomesBlocked`, `becomesBlockedBy.withoutKeyword`, `Unless.echo` / `ifState.echoDue` / `CardInstance.echoDue`, `copySpell.perSpellCast` / `stormCount`, `printedState` (devoid) | écho : coût en mana, « Discard a card » ou « Pay N life » seulement (pas d'écho à X) ; pas de mot-clé donné par un effet (« gains prowess ») ; madness et unearth pas encore lus | #252 |
| 702.101 extort (une capacité par exemplaire, {W/B} payé à la résolution du déclencheur) | R | `triggers.ts` (ligne « Extort »), `changeLife` pour « that much » | | |
| 702.79 persistance (persist), 702.93 résurrection (undying) (une capacité par exemplaire ; « if it had no … counters on it » sur la dernière information connue, 603.10a ; retour sous le contrôle du propriétaire avec le marqueur) | R | `triggers.ts` (lignes « Undying » / « Persist », `ifNoCounters`), événement `dies` (`counters`), effet `returnEventCard` (`counters`) | le marqueur est posé juste après l'arrivée (avant toute action d'état et tout déclencheur), pas comme un remplacement d'arrivée (122.6) ; un mot-clé donné par un effet (« gains persist ») n'est pas lu | |
| 903.4 identité de couleur de ses commandants (War Room : PV égaux au nombre de couleurs ; Command Tower, Arcane Signet : un mana de ces couleurs, aucun s'il n'y en a pas, 903.4f) | R | `commanderColors`, `commanderColorCount`, `ActivationCost.lifeCommanderColors`, `manaOptionsDetailed` | hors partie (fiche de deck), Command Tower est affichée avec les cinq couleurs | #214 |
| 202.3 valeur de mana | R | `manaValueOfCost` | |
| 106.1a / 106.4 « any combination of colors » : le joueur répartit les mana lui-même | R | effet `manaCombo`, `GameState.pendingMana`, action `chooseMana` (bot et chrono : première couleur permise) | | |
| 106.7 « one mana of any type that a land you control could produce » (Reflecting Pool) | R | `cardManaDetailed`, `landsCouldProduce` | toutes les capacités de mana des terrains comptent (coûts compris) ; celles qui dépendent elles-mêmes de ce que d'autres terrains pourraient produire sont ignorées ; une Command Tower adverse donne l'identité des commandants de son contrôleur (Exotic Orchard, #214) | |
| 122.1 / 614 « Players can't get counters », « Counters can't be put on artifacts, creatures, enchantments, or lands » (Solemnity) | R | statiques `playersNoCounters` / `noCountersOn`, `addCounters`, `addPoison` | les ajustements manuels de marqueurs restent permis (contournement) ; les marqueurs de savoir ne sont pas mis, la saga reste donc au chapitre où elle est | |
| 106.12 « Spend this mana only to cast … » (Immortus : sorts non-créature) | P | `manaPer.restrict`, `PlayerState.restrictedMana`, `restrictionFits` | seulement les restrictions de type de carte et « non-type » ; le mana réservé reste en réserve distincte | |

## Remplacement, prévention, couches (613 à 616)

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 614 effets de remplacement, 614.5 une seule application, 616.1a/e, 616.1f/616.2 enchaînement | R | `replacement.ts` (`resolveReplacements`) ; branchés dans `modifyDamage` (blessures, bouclier, doublement, prévention), `replaceDestruction` (bouclier, régénération), `moveCardTo` (finalité), `tokenReplacement` | remplacements d'entrée sur le champ de bataille (616.1b à d : contrôle, copie, face cachée) et pioche / gain de PV / marqueurs pas encore branchés | #178 |
| 616.1 ordre de plusieurs remplacements | R | `resolveReplacements` (`ReplacementChoiceNeeded`), `GameState.replacementChoice`, action `chooseReplacement`, `ReplacementChoicePanel` | le joueur concerné choisit quand l'ordre change le résultat ; l'action est suspendue puis rejouée avec sa réponse ; bots et chrono prennent l'option la plus favorable. Seuls les remplacements de soi-même (616.1a) sont forcés d'abord ; 616.1b à d sans objet pour l'instant | #178 |
| 615 prévention | P | `modifyDamage` | | |
| 615.12 « Combat damage that would be dealt by creatures you control can't be prevented » (Questing Beast) | R | statique `combatDamageUnpreventable`, `modifyDamage` (`prevent`) | les effets de prévention s'appliquent sans rien prévenir, leurs effets en plus ont lieu (marqueur bouclier retiré, marqueurs de Panther Habit…) | |
| 613.4 couches de force et d'endurance (7a à 7d), 613.7 horodatage | R | `layers.ts` (`computePT`, `ptEffects`, `nextTimestamp`), `creatureStats` | caractéristique (7a) < « devient X/Y » (7b, horodaté face à l'aura qui impose ses valeurs) < bonus et marqueurs (7c) < échange (7d) ; face cachée 2/2 de base (708.2) ; les évaluations imbriquées (un compte de permanents dans une couche 7) sont mises en cache le temps de l'évaluation externe, pour ne pas figer le jeu (Jodah) ; les sources de couches, le drapeau « actif » et les résultats sont calculés une seule fois par portée (`withLayerScope`, partagée entre les vues des joueurs), sans changer le résultat | #178 |
| 613.7 horodatage des couches 4, 5, 6 (aura qui retire les capacités et les types) | R | statique `becomes` dans `layerEffects` (layers.ts), `lostPrintedAbilities`, `isCreature` | l'aura (Darksteel Mutation, Kenrith's Transformation, Lignify) retire les capacités et les types selon l'horodatage : ce qui vient après reste (613.7) | #178 |
| 613.1d couche 4 (types, sous-types), 613.1e couche 5 (couleurs), 305.6 / 305.7 types de terrain de base | R | statique `layered` (Urborg, Blood Moon, Ashaya, Dryad of the Ilysian Grove), `cardTypeLine`, `stateOf`, `matchesFilterState` (statics.ts), `CardState` (layers.ts) | un terrain qui devient un type de terrain de base perd ses capacités imprimées (305.7) ; l'état des filtres est celui des couches précédentes (613.5) | #178 |
| 205.1b / 613.1d-e « becomes a 1/1 Phyrexian Blinkmoth artifact creature … It's still a land » (Inkmoth Nexus), « becomes a green Wurm with base power and toughness 6/4 » (Scale Up : le nouveau type de créature remplace les autres) | R | `animate` (`self`, `types`, `subtypes`, `replaceCreatureTypes`, `colors`), `CardInstance.animated`, `layerEffects` | | |
| 613 moteur de couches générique : 613.1 ordre des couches, 613.3 CDA d'abord, 613.6 même ensemble d'objets, 613.7 horodatage, 613.8 dépendances et boucles | R | `layer-engine.ts` (`evaluateLayers`, `dependsOn`, `layerOrder`) | le moteur est pur et testé (`layer-engine.test.ts`) ; la force et l'endurance (7a à 7d) et le contrôle (2) passent par lui ; les couches 3 à 6 (types, couleurs, capacités) sont branchées ; copie (1) et effets de texte (3) restent à faire | #178 |
| 613.1b couche 2, contrôle (« gain control », « until end of turn », Control Magic) | R | `ContinuousEffect` (`types.ts`), `addContinuousEffect`, `controlLayerEffects`, `effectiveControllers` (layers.ts), `syncControl` / `giveControl` (reducer), statique `controlAttached` | contrôleur à l'arrivée (`baseControllerId`) puis effets dans l'ordre horodaté ; fin « jusqu'à la fin du tour » au nettoyage, fin d'une Aura quand elle part, fin quand le joueur quitte (800.4a) | #178 |
| 613.1f couche 6 (capacités gagnées / perdues), 613.8 dépendances (Humility, Blood Moon, Urborg, Harmonious Archon) | R | `layerEffects` (layers.ts), `dependsOn` (layer-engine.ts), `abilitiesOfCard`, `grantedTo` | dépendance testée par application d'essai (existence, objets visés, effet) ; chaque permanent est évalué dans un monde réduit (lui-même et les sources d'effets de couches), garde de réentrance pour les conditions imbriquées | #178 |
| 613.1a couche 1 (copie), 707.2 valeurs copiables, 707.8 | R | `copyBaseId`, `tempCopyRevert`, `copyDataWith`, `enterCopyData` (reducer.ts) | la copie remplace les valeurs copiables de la carte (échange de données), puis toutes les couches 2 à 7 s'appliquent par-dessus (testé : `couche-copie.test.ts`) ; elle redevient la carte d'origine hors du champ de bataille ; plusieurs copies : la dernière gagne (horodatage implicite) | #178 |
| 613.1c couche 3 (effets de texte), 612.2 remplacement d'un type de créature, 612.5 échange de zones de texte | R | `textEffects`, `textBoxOf`, `printedTextLines`, `CardState.textBox` (layers.ts), `layeredAbilityLines`, `rawStaticsOf`, `abilitiesWithLayers`, effets `exchangeText` / `replaceCreatureType` (Exchange of Words, New Blood) | évalués par le moteur avant les couches 4 à 7 ; la zone de texte remplacée fournit les capacités déclenchées, activées, statiques et les mots-clés ; les capacités gagnées ne sont pas touchées (612.3) ; New Blood : le type se choisit à la résolution parmi les types de créature de la partie (les autres ne changent rien) ; l'échange prend fin si l'un des deux objets part (écart connu : on ne garde pas le texte reçu) ; le texte échangé est le texte imprimé de l'autre (pas modifié par un autre effet de texte) | #178 |
| 611 durée des effets | P | `ContinuousEffect.duration` (`forever`, `endOfTurn`, `source`, `untilTurnOf`), `ptBoost` | durées stockées et levées par `endTurnEffects` / `endEffectsUntilTurnOf` / `forgetEffectsOn` ; ensemble d'objets fixé à la résolution (611.2c) pour les effets stockés ; « jusqu'à la fin du prochain combat » et autres durées rares non lues | #178 |
| 707 copies : valeurs copiables (707.2), copie de copie, exceptions (707.9), face cachée, niveau de Classe | R | `copyDataWith`, `enterCopyData`, `copiable`, `faceDownCopyData`, `stripPTDefinition` (reducer.ts) | la copie d'un permanent face caché est une créature 2/2 sans nom ni capacités ; le niveau d'une Classe n'est pas copié ; une exception qui fixe force et endurance retire la capacité caractéristique qui les définit (707.9d, seulement pour la force et l'endurance, pas pour la couleur) ; les marqueurs, Auras et autres effets ne sont pas copiés ; hors du champ de bataille la copie redevient la carte (707.8 : la face visible est copiée) | #178 |

## Zones (400 à 404, 110, 111, 400.7)

| Règle | St. | Où | Écart |
|---|---|---|---|
| 400.7 nouvel objet à chaque changement de zone | R | `moveCardTo`, `renameInstance` (zones cachées) | |
| 401 bibliothèque cachée, 402 main, 403 champ | R | `view.ts`, `canSee` | |
| 111 jetons | R | `createNamedTokens`, `tokenReplacement` | |
| 702.26 hors phase | R | `phaseOut`, `phaseIn` | |
| 712 faces doubles | P | `faceIndex` | |

## Commander (903) et multijoueur (800)

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 903.5 deck 100 cartes, singleton, identité de couleur | R | `deck/validate.ts` | | |
| 903.7 40 PV | R | `setup.ts` `startingLife` | | |
| 903.6 / 903.8 commandant en zone de commandement, lancable de là | R | `red.castSpell` (`fromCommand`) | | |
| 903.8 taxe de commandant {2} par lancement depuis la zone | R | `moveCardTo` (`commanderCasts`, seulement command → pile) | | #174 |
| 903.9a cimetière/exil → zone de commandement (« peut ») | R | `checkStateBasedActions`, `askCommanderZone`, action `commanderZone` | choix du propriétaire, la partie attend sa réponse | #174 |
| 903.9b main/bibliothèque → remplacement optionnel | R | `moveCardTo` (`askReplacementChoice`, options `command` / `stay`) | le propriétaire choisit avant le déplacement : la carte ne passe jamais par la main ou la bibliothèque (aucun déclencheur d'arrivée en main) | #174, #231 |
| 903.10a 21 blessures de commandant (par commandant) | R | `commanderDamage`, `applyCombatHit` | comptent aussi avec Infect | #174 |
| 903.3 partenaires, arrière-plans | R | `validate.ts` (`Pairing`) | | |
| 800.4 / 801 portée d'influence | A | | portée illimitée seulement (Commander standard) | |
| 103.1 ordre du tour aléatoire | R | `setup.ts` | | |
| 724 monarque | R | `setMonarch` | | |

## Mots-clés (702) : lus ou non (sondage du 2026-11-29)

Sondage : une ligne seule passée à `cardSupport`. **Lus** : vol, initiative de frappe (première frappe, double), contact mortel, célérité, défense, vigilance, piétinement, lien de vie, menace, portée, protection, épreuve (ward), hexproof, shroud, indestructible, flash, intimidation, peur, ombre, cavalerie, marche, infect, wither, partenaire, changelin, évocation, kicker, suspension, morph, cascade, rebond, présage, improvisation, annihilateur, équipage, fabrication, exploitation, extorsion, persistance, résurrection, surveillance, myriade, lecture anticipée, cyclage, équipement, enchantement (aura), rétrospective (flashback), convocation (convoke), perturbation (disturb), échappée (escape, seulement celle que donne Underworld Breach).
**Non lus (carte « non gérée » ou partielle, backlog = issues `effet`)** : prowess, exalted, flanking, bushido, banding, rampage, afflict, dethrone, storm, delve, replicate, dredge, madness, miracle, ninjutsu, unearth, bestow, daybound/nightbound, prototype, blitz, dash, mutate, toxic, backup, squad, training, soulbond, evolve, embalm, eternalize, emerge, spectacle, surge, cleave, casualty, echo, fading, vanishing, phasing (mot-clé), decayed, living weapon, reconfigure, companion, landcycling, hideaway, entwine, buyback, retrace, jump-start, aftermath, adventure, haunt, cipher, devour, modular, riot, unleash, bloodthirst, renown, outlast, prowl, awaken, craft, disguise, cloak, plot, saddle, offspring, impending, bargain, collect evidence, freerunning, harmonize, mobilize, tiered, spree (modes), specialize, melee, battle cry, fuse, transmute, recover, epic, forecast, level up, multikicker, strive, tribute, conspire, enlist. Ce ne sont pas des écarts aux règles (la carte est signalée non gérée et se joue à la main) mais des cartes sans automatisme.

## Écarts connus hors tableau

| Écart | Règle | Où | Issue |
|---|---|---|---|
| ~~Numa répartit les marqueurs équitablement~~ : corrigé, chaque cible reçoit un marqueur et le joueur attribue les autres | 601.2d | `distributeKey` | #180 |
| ~~Le Siège vaincu ne passe pas par la capacité déclenchée « défait »~~ : corrigé (capacité inhérente 310.12b, il reste en jeu tant qu'elle est sur la pile, 704.5v) | 310.12b | `siegeDefeated`, `defeatTriggered` | #181 |

## Comment s'en servir

1. Avant d'ajouter un effet qui touche une section : lire sa ligne, ne pas copier un automatisme (légende, commandant, répartition de blessures) dans un nouveau code.
2. Si un travail comble un écart : changer le statut ici dans la même PR et citer l'issue (« Closes #N »).
3. Après avoir lu une règle dans les Comprehensive Rules, vérifier le **numéro** ici avant de le citer dans un commentaire de code.

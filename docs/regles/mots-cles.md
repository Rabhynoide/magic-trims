# Mots-clés (702) : lus ou non (sondage du 2026-11-29)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

Sondage : une ligne seule passée à `cardSupport`. **Lus** : vol, initiative de frappe (première frappe, double), contact mortel, célérité, défense, vigilance, piétinement, lien de vie, menace, portée, protection, épreuve (ward), hexproof, shroud, indestructible, flash, intimidation, peur, ombre, cavalerie, marche, infect, wither, partenaire, changelin, évocation, kicker, suspension, morph, cascade, rebond, présage, improvisation, annihilateur, équipage, fabrication, exploitation, extorsion, persistance, résurrection, surveillance, myriade, lecture anticipée, cyclage, équipement, enchantement (aura), rétrospective (flashback), convocation (convoke), perturbation (disturb), échappée (escape, seulement celle que donne Underworld Breach).
**Ajoutés le 2026-12-11 (PR 612, `keywordReminderLines` sauf mention)** : renfort / backup 702.165 (effet `backupGrant` : les capacités imprimées sous la ligne, lues à la résolution), mobilisation 702.181, mêlée 702.121 (adversaires attaqués pendant le combat en cours, `opponents.attackedThisCombat`), Pour Mirrodin ! 702.163, ingestion 702.115 (PR 614), sunburst 702.44 et converge (statique `entersWithCounters`, `count: "colorsSpent"`, `CardInstance.colorsSpent` posé au lancement ; mot de capacité « Converge — » retiré devant tout effet par `stripAbilityWord`, lot Converge).

**Non lus (carte « non gérée » ou partielle, backlog = issues `effet`)** : prowess, exalted, flanking, bushido, « bands with other », storm, daybound/nightbound, mutate, squad, soulbond, echo, reconfigure, companion, cipher, devour, craft, disguise, cloak, saddle, offspring, bargain, collect evidence, harmonize, mobilize, tiered, spree (modes), specialize, melee, fuse, forecast, multikicker, strive, enlist (les mots-clés lus depuis la PR #263, et les mécaniques rares de la PR suivante, sont dans la section argentum ci-dessous). Ce ne sont pas des écarts aux règles (la carte est signalée non gérée et se joue à la main) mais des cartes sans automatisme.


| 702.42 Intrication (Tooth and Nail, Grab the Reins, One Dozen Eyes…) | R | `SpellEffects.modes.entwine` (ligne `Entwine {cost}` lue à part dans `parseSpellEffects`), `modesCost` (coût en plus si plusieurs modes), `checkModes` (un mode ou tous), `modesMax` ; le choix se fait en lançant le sort | seul le coût de mana est lu (pas « Entwine—Pay X life ») | |

**Ajoutés le 2026-12-26 (moteur 256, lot mots-clés 1)** : dredge 702.52 (remplacement de pioche facultatif, `drawReplacement`, carte au cimetière), firebending (`keywordReminderLines` : mana rouge à l'attaque, `persistCombat` + `PlayerState.manaCombat`, perdu en quittant les étapes de combat), provocation 702.39 (`untapTarget` + `forceBlock`), champion 702.72 (`Unless.permanent.action: "exile"`, carte liée `exiledWith`, rendue par « return the exiled card »), intrépidité 702.125 (`selfCost` « for each opponent »), rachat à coût composé (défausse, vie, sacrifice de plusieurs permanents) et démonstration (`isCastTrigger`). Restes : empower, splice.

**Regroupement, 2026-12-28 (moteur 290, PR 1113)** :

| Règle | Statut | Où | Écart |
|---|---|---|---|
| 702.22c-f bandes d'attaquants | R | `formerLesBandes` (questions à la déclaration), `CombatState.bands`, `removeAttacker` | |
| 702.22h-i blocage de toute la bande | R | `bloquerLaBande` | |
| 702.22j-k répartition des blessures par l'autre camp | R | `repartiteurDeBande`, `CombatState.damageAssigners`, `assignsDamageOf` | |
| 702.22b-c « bands with other » | N | carte non gérée | |

**Ajoutés le 2026-12-28 (moteur 289, lot mots-clés 2, PR 1112)** :

| Règle | Statut | Où | Écart |
|---|---|---|---|
| 702.87, 711 montée de niveau et paliers « LEVEL N1-N2 » | R | `keywordReminderLines`, `stationText` / `texteNiveaux` (zone de texte selon les marqueurs, comme la station), force et endurance de base en couche 7b (`layers.ts`) | |
| 702.38 amplification, 702.104 tribut | R | `marqueursDArrivee`, questions posées dans `moveCardTo` (lancée ou non), `CardInstance.tributPaye` | un jeton copie ne pose pas la question |
| 702.55 hantise (créature et sort) | R | effet `hanter`, `CardInstance.hante`, `texteDeHantise` (capacité lue depuis l'exil), événement `sortResolu` | |
| 702.14 traversées, qualifiées comprises (« snow swampwalk », « legendary landwalk », « nonbasic landwalk ») | R | `LANDWALKS`, `traverseesQualifiees` (`combat.ts`) | | |
| 702.148 pourfendre | R | `cleavedText`, `SpellEffects.cleave` (coût alternatif, comme la surcharge) | |
| 702.59 recouvrement | R | `simpleKeywordTriggers` (capacité de cimetière : `mayPayCost`, `returnSelf`, sinon exil) | |
| 702.60 ondulation | P | `castFree` depuis `libraryTop`, filtre `memeNom` | le reste va dessous au hasard, pas dans l'ordre voulu |
| 702.69 tempête funèbre | R | `copySpell.parMisAuCimetiere` (journal du tour) | |
| 702.50 épique | R | effet `epique` : `playerBans.forever`, capacité retardée répétée `sortCopie` | |
| 702.26a déphasage (mot-clé) | R | étape de dégagement (`reducer-etapes.ts`), événements « phases in / out » | |
| 702.189 firebending X et donné, 702.191 increment | R | `keywordReminderLines`, `manaPer.persistCombat`, `castSpentOverPower: "ouEndurance"` | |
| 702.77 renfort sur un éphémère, grandeur | R | `HARMLESS`, `ActivationCost.discardSameName` | |

**Ajoutés le 2026-12-26 (moteur 257, `statics-cout-mot-cle.ts`)**, tous payés par `castSpell.castAlt` (un seul coût alternatif à la fois, 118.9a), coût imprimé ou donné par un permanent (`grantAltKeyword`) :

| Règle | Statut | Où | Écart |
|---|---|---|---|
| 702.190 sournoiserie (sneak) : à l'étape de déclaration des bloqueurs de son tour, en renvoyant un attaquant non bloqué ; un permanent arrive engagé et attaque le même joueur, planeswalker ou bataille | R | `altKeywordError`, `altPay`, `CardInstance.sneakAttack`, `arriveAttaquant` | |
| 702.187 chaos (mayhem) : depuis le cimetière si défaussée ce tour ; sans coût sur un terrain (702.187c) | R | `discardedThisTurn` (`graveyardCause`), `hasPlainMayhem` | |
| 702.173 course libre (freerunning) : après des blessures de combat infligées à un joueur par un de ses Assassins ou commandants | R | `combatDamageTypes.freerunning` | |
| 702.188 lancer de toile (web-slinging) : en renvoyant une créature engagée | R | `altPay`, `sacrificedStats` (valeur de mana de la créature renvoyée) | |
| « If ~'s … cost was paid [this turn], … [instead] » | R | `Effect.ifCastAlt`, `ifCastAltThisTurn`, `CardInstance.castAltTurn` | |

**Donnés par un effet (moteur 214)** : un mot-clé déclenché donné (persist, undying, prowess, exalted, flanking, melee, battle cry, afterlife N, annihilator N, myriad…) se déclenche comme imprimé (`layeredAbilityLines`, `layers.ts`). **Coûts sans mana lus** : mue (renvoyer, sacrifier, défausser, révéler ; 702.37e), rachat (défausser, PV, sacrifier ; 702.27a), éternisation avec défausse. Restes : `docs/connaissances/ecarts.md` famille 3.
| 702 mots-clés donnés aux sorts lancés (« Spells you cast with mana value 6 or greater have cascade », casualty, affinity, delve, improvise, replicate, ripple) ou aux sorts contrôlés (lien de vie, contact mortel, seconde scindée, rebond) | R | `grantSpellKeyword`, `sortsControlesOnt` (`lecteurs/mots-cles-des-sorts.ts`, `grantedSpellKeywords`, `motCleDeSortControle`) | | |
| 702.35 folie, imprimée, à coût en PV ou donnée (Falkenrath Gorger) ; 702.84 exhumation et 702.141 encore données au cimetière ; 702.152 blitz à défausse, et depuis le cimetière (Sabin), donné au coût de mana et réduit (Henzie, PR 1227) ; « if this spell's madness cost was paid » (Avacyn's Judgment) | P | `madnessCostFor`, `blitzParts` / `blitzFromGraveyard`, `blitzDonne` / `reductionDeBlitz`, quantité `selonFolie`, `graveyardGrantedAbilities` | échappée avec exil d'un terrain (Lunar Hatchling) non lue |
| 702.82c Dévorer une qualité (« Devour Food 3 ») : seulement des permanents de cette qualité | R | `devourQualite` (`statics-mots-cles.ts`), choix `DEVOUR_CHOICE` | | PR 1226 |
| 702.138d « escapes with "[capacité]" » et cartes « exiled with this creature » (Skyway Robber) : capacité présente seulement si la carte s'est échappée ; cartes de la dernière échappée seulement (607.2a) | R | condition `etatSource: "echappee"`, `exiledWith` posé par `castSpell` | | PR 1226 |
| 702.67 Fortification : capacité « Fortify », terrain que tu contrôles, au rythme d'un rituel ; « fortified land » (C.A.M.P.) | R | `activated.ts`, `triggers-evenements.ts` | | | PR 1229 |
| 702.62a « Suspend X—{X}{…}. X can't be 0 » : X choisi et payé en suspendant, X marqueurs de temps (Aeon Chronicler) | R | `suspendInfo` (`statics-mots-cles.ts`), `suspend.x` (`actions.ts`) | | | PR 1229 |
| 701.40e manifester plusieurs cartes d'une pile mélangée, une à une ; créature face cachée retournée par un effet (701.40g : une carte de rituel ou d'éphémère reste face cachée) (Ghastly Conscription, Ugin's Mastery) | R | `manifesterLeCimetiere` (`spell-exec/precons-lot5d.ts`), `turnFaceUpChoose` | | | PR 1229 |
| 719 Affaires : « To solve — [condition] » (début de ton étape de fin, « si » intercalé revérifié), « Solved — » sur une capacité déclenchée, activée ou statique (702.169) | R | `triggers-permanents.ts`, `CardInstance.solved`, condition `solved` | trois conditions de résolution pas encore lues (créatures qui ont attaqué, sources de blessures, cartes mises au cimetière) : carte non gérée | PR 1230 |
| 702.94 miracle donné à un coût fixe (Molecule Man : « have miracle {0} »), coût fixé en révélant | R | `grantMiracle.mana`, `miracleCout` | | PR 1230 |
| 702.158 sculpteur d'espace (Space Beleren) : secteurs alpha, bêta et gamma, blocage dans le même secteur, désignations perdues sans sculpteur (702.158b) ; attribution par action d'état (704.5u), adversaires d'abord | R | `secteurs.ts`, `CardInstance.secteur`, `GameState.blocageParSecteur` | | PR 1231 |
| 702.35a « If this spell's madness cost was paid, instead … X » (From Under the Floorboards) | R | quantité `selonFolie` | | PR 1231 |

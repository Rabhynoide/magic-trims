# Mots-clés (702) : lus ou non (sondage du 2026-11-29)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

Sondage : une ligne seule passée à `cardSupport`. **Lus** : vol, initiative de frappe (première frappe, double), contact mortel, célérité, défense, vigilance, piétinement, lien de vie, menace, portée, protection, épreuve (ward), hexproof, shroud, indestructible, flash, intimidation, peur, ombre, cavalerie, marche, infect, wither, partenaire, changelin, évocation, kicker, suspension, morph, cascade, rebond, présage, improvisation, annihilateur, équipage, fabrication, exploitation, extorsion, persistance, résurrection, surveillance, myriade, lecture anticipée, cyclage, équipement, enchantement (aura), rétrospective (flashback), convocation (convoke), perturbation (disturb), échappée (escape, seulement celle que donne Underworld Breach).
**Ajoutés le 2026-12-11 (PR 612, `keywordReminderLines` sauf mention)** : renfort / backup 702.165 (effet `backupGrant` : les capacités imprimées sous la ligne, lues à la résolution), mobilisation 702.181, mêlée 702.121 (adversaires attaqués pendant le combat en cours, `opponents.attackedThisCombat`), Pour Mirrodin ! 702.163, ingestion 702.115 (PR 614), sunburst 702.44 et converge (statique `entersWithCounters`, `count: "colorsSpent"`, `CardInstance.colorsSpent` posé au lancement ; mot de capacité « Converge — » retiré devant tout effet par `stripAbilityWord`, lot Converge).

**Non lus (carte « non gérée » ou partielle, backlog = issues `effet`)** : prowess, exalted, flanking, bushido, banding, storm, daybound/nightbound, mutate, squad, soulbond, cleave, echo, phasing (mot-clé), reconfigure, companion, haunt, cipher, devour, craft, disguise, cloak, saddle, offspring, bargain, collect evidence, harmonize, mobilize, tiered, spree (modes), specialize, melee, fuse, recover, epic, forecast, level up, multikicker, strive, tribute, enlist (les mots-clés lus depuis la PR #263, et les mécaniques rares de la PR suivante, sont dans la section argentum ci-dessous). Ce ne sont pas des écarts aux règles (la carte est signalée non gérée et se joue à la main) mais des cartes sans automatisme.


| 702.42 Intrication (Tooth and Nail, Grab the Reins, One Dozen Eyes…) | R | `SpellEffects.modes.entwine` (ligne `Entwine {cost}` lue à part dans `parseSpellEffects`), `modesCost` (coût en plus si plusieurs modes), `checkModes` (un mode ou tous), `modesMax` ; le choix se fait en lançant le sort | seul le coût de mana est lu (pas « Entwine—Pay X life ») | |

**Ajoutés le 2026-12-26 (moteur 256, lot mots-clés 1)** : dredge 702.52 (remplacement de pioche facultatif, `drawReplacement`, carte au cimetière), firebending (`keywordReminderLines` : mana rouge à l'attaque, `persistCombat` + `PlayerState.manaCombat`, perdu en quittant les étapes de combat), provocation 702.39 (`untapTarget` + `forceBlock`), champion 702.72 (`Unless.permanent.action: "exile"`, carte liée `exiledWith`, rendue par « return the exiled card »), intrépidité 702.125 (`selfCost` « for each opponent »), rachat à coût composé (défausse, vie, sacrifice de plusieurs permanents) et démonstration (`isCastTrigger`). Restes : phasing, banding, increment, amplify, ripple, epic, gravestorm, recover, empower, splice, firebending X.

**Ajoutés le 2026-12-26 (moteur 257, `statics-cout-mot-cle.ts`)**, tous payés par `castSpell.castAlt` (un seul coût alternatif à la fois, 118.9a), coût imprimé ou donné par un permanent (`grantAltKeyword`) :

| Règle | Statut | Où | Écart |
|---|---|---|---|
| 702.190 sournoiserie (sneak) : à l'étape de déclaration des bloqueurs de son tour, en renvoyant un attaquant non bloqué ; un permanent arrive engagé et attaque le même joueur, planeswalker ou bataille | R | `altKeywordError`, `altPay`, `CardInstance.sneakAttack`, `arriveAttaquant` | |
| 702.187 chaos (mayhem) : depuis le cimetière si défaussée ce tour ; sans coût sur un terrain (702.187c) | R | `discardedThisTurn` (`graveyardCause`), `hasPlainMayhem` | |
| 702.173 course libre (freerunning) : après des blessures de combat infligées à un joueur par un de ses Assassins ou commandants | R | `combatDamageTypes.freerunning` | |
| 702.188 lancer de toile (web-slinging) : en renvoyant une créature engagée | R | `altPay`, `sacrificedStats` (valeur de mana de la créature renvoyée) | |
| « If ~'s … cost was paid [this turn], … [instead] » | R | `Effect.ifCastAlt`, `ifCastAltThisTurn`, `CardInstance.castAltTurn` | |

**Donnés par un effet (moteur 214)** : un mot-clé déclenché donné (persist, undying, prowess, exalted, flanking, melee, battle cry, afterlife N, annihilator N, myriad…) se déclenche comme imprimé (`layeredAbilityLines`, `layers.ts`). **Coûts sans mana lus** : mue (renvoyer, sacrifier, défausser, révéler ; 702.37e), rachat (défausser, PV, sacrifier ; 702.27a), éternisation avec défausse. Restes : `docs/connaissances/ecarts.md` famille 3.

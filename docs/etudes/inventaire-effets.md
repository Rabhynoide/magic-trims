# Inventaire des effets manquants du moteur (cartes légales en Commander)

Date : 2026-12-01 (relance ; première version du 2026-11-30, après les PR #263 à #269). Source : Scryfall `oracle_cards` du 2026-12-01 (`oracle-cards-20261201100205`), moteur à `6f108ac` (#269), cartes dont `legalities.commander == legal`. Méthode : chaque carte passe dans `cardSupport` (la même fonction que le « Prompt moteur »), chaque phrase non reconnue est classée par `classifyGap` (même table `RULES`). Script : [`inventaire-effets.ts`](/mnt/project-files/etudes/inventaire-effets.ts) (à lancer avec `npx tsx` depuis la racine du dépôt, chemins à adapter). Le moteur n'a pas été modifié.

## 1. Chiffres globaux

| Niveau | Cartes | Part | Avant (11-30) |
|---|---|---|---|
| Gérées (`full`) | 12561 | 38.5 % | 9968 (30.5 %) |
| Partielles | 13372 | 41.0 % | 14595 |
| À la main (`manual`) | 6710 | 20.6 % | 8080 |
| **Total** | **32643** | |

Lecture : **« seules »** = cartes dont la *seule* phrase non lue appartient à la famille (ou au motif) ; c'est le vrai gain : ces cartes passent en `full` dès que le motif est ajouté. **« cartes »** = cartes ayant au moins une phrase dans la famille (gain partiel, les autres lignes restent à lire). Les familles de `classifyGap` sont larges (la première règle gagne) ; la section 3 donne les motifs précis.

## 2. Classement des familles (par cartes « seules »)

| # | Famille | Issue | Cartes (avant) | Seules (avant) | Forge (non vérifié) | XMage (non vérifié) |
|---|---|---|---|---|---|---|
| 1 | Bonus temporaires (jusqu'à la fin du tour) (`bonus-temporaires`) | #56 | 1438 (1638) | 1000 (1048) | Pump / PumpAll | BoostTargetEffect, BoostAllEffect (durée EndOfTurn) |
| 2 | Quantités « pour chaque » / « le nombre de » (`quantite-pour-chaque`) | #50 | 1389 (1429) | 847 (806) | paramètre `Defined`/`Count$` (comptage générique) | DynamicValue (Count*Value) |
| 3 | Bonus / capacités conférées (`capacites-conferees`) | #60 | 1343 (1584) | 839 (902) | Pump (KW), Animate, PutCounter | GainAbilityTargetEffect, GainAbilityAllEffect |
| 4 | Effets de remplacement / prévention / « au lieu de » (`remplacement-prevention`) | #65 | 1154 (1242) | 759 (756) | DamagePrevent / PreventDamage + remplacements `R:` | PreventDamageByTargetEffect, ReplacementEffectImpl |
| 5 | Retour depuis le cimetière (`retour-cimetiere`) | #52 | 1208 (1324) | 695 (710) | ChangeZone (Origin=Graveyard) | ReturnFromGraveyardToHandTargetEffect… |
| 6 | Jetons (variantes) (`jetons-variantes`) | #58 | 957 (1049) | 600 (595) | Token / TokenEffectBase | CreateTokenEffect |
| 7 | Restrictions d'attaque / blocage / évasion (`restrictions-combat`) | #63 | 866 (871) | 594 (535) | StaticAbility `CantBlockBy`/`MustAttack` | CantBlockAttachedEffect, MustBeBlockedByAtLeastOneSourceEffect |
| 8 | Quantités « égal à » (`quantite-egal-a`) | #54 | 927 (937) | 561 (527) | SVar + Count$ | DynamicValue (CardsInControllerGraveyardCount…) |
| 9 | Blessures (`blessures`) | #76 | 785 (932) | 561 (611) | DealDamage / DamageAll | DamageTargetEffect, DamageAllEffect, DamageEverythingEffect |
| 10 | Défausse / main / cycle (`defausse-main`) | #57 | 812 (1043) | 497 (605) | Discard / DiscardEffect | DiscardTargetEffect, DiscardEachPlayerEffect |
| 11 | Sacrifice imposé (`sacrifice-impose`) | #70 | 711 (779) | 460 (456) | Sacrifice / SacrificeAll | SacrificeEffect, SacrificeAllEffect |
| 12 | Animer / changer les caractéristiques (`animer-caracteristiques`) | #69 | 641 (642) | 408 (389) | Animate / AnimateAll | BecomesCreatureTargetEffect, SetBasePowerToughnessTargetEffect |
| 13 | Timing d'éphémère (« comme s'il avait le flash ») (`timing-flash`) | #71 | 625 (683) | 405 (417) | StaticAbility `CastWithFlash` | CastAsThoughItHadFlashAllEffect |
| 14 | Autre (non classé) (`autre`) | **aucune** | 1175 (1304) | 392 (429) | — | — |
| 15 | Réduction / augmentation de coût (`modif-cout`) | #53 | 680 (736) | 372 (374) | StaticAbility `ReduceCost`/`RaiseCost` | SpellsCostReductionControllerEffect, CostModificationEffectImpl |
| 16 | Regarder / révéler le dessus de la bibliothèque (`dessus-bibliotheque`) | #51 | 709 (722) | 365 (348) | Dig / DigUntil / PeekAndReveal | LookLibraryAndPickControllerEffect, RevealUntilEffect |
| 17 | Marqueurs spéciaux (temps, charge, bouclier…) (`marqueurs-speciaux`) | #62 | 717 (764) | 359 (349) | PutCounter / RemoveCounter / MoveCounter | AddCountersTargetEffect, RemoveCounterEffect |
| 18 | Pioche / PV (variantes) (`pioche-pv-variantes`) | #78 | 670 (743) | 353 (347) | Draw / GainLife / LoseLife | DrawCardSourceControllerEffect, GainLifeEffect |
| 19 | Engager / dégager (`engager-degager`) | #79 | 600 (700) | 342 (356) | Tap / Untap / TapAll / UntapAll | TapTargetEffect, UntapTargetEffect |
| 20 | Seigneurs / bonus statiques filtrés (`seigneurs-statiques`) | #55 | 570 (695) | 329 (384) | StaticAbility `Continuous` (Affected, AddPower…) | BoostControlledEffect, GainAbilityControlledEffect |
| 21 | Quantités X (`quantite-x`) | #64 | 580 (613) | 324 (316) | SVar X + `Count$xPaid` | ManacostVariableValue |
| 22 | Actions de mot-clé (amass, connive, explore, monstrosity, goad, tenter par l'Anneau…) (`actions-motscles`) | **aucune** | 494 (890) | 284 (454) | Explore, Amass, Connive, Goad, Clash, Vote… (une classe par action) | ExploreSourceEffect, AmassEffect, ConniveSourceEffect, GoadTargetEffect |
| 23 | Jouer des cartes exilées / depuis une autre zone (`jouer-depuis-exil`) | #61 | 499 (500) | 253 (221) | Play / PlayLandVariant / `MayPlay` | PlayFromNotOwnHandZoneTargetEffect, CastFromExileEffect |
| 24 | Jetons copies / devenir une copie (`copies`) | #66 | 362 (365) | 253 (234) | CopyPermanent / Clone | CopyTokenEffect, CopyPermanentEffect |
| 25 | Renvoyer en main / dessus de bibliothèque (`renvoyer-main-bibliotheque`) | #91 | 364 (452) | 246 (277) | ChangeZone (Origin=Battlefield, Destination=Hand/Library) | ReturnToHandTargetEffect, PutOnLibraryTargetEffect |
| 26 | Recherche dans la bibliothèque (tuteur) (`tuteur`) | #87 | 421 (433) | 235 (220) | ChangeZone (Origin=Library, Hidden) | SearchLibraryPutInHandEffect, SearchLibraryPutInPlayEffect |
| 27 | Capacités de mana spéciales (`mana-speciale`) | #68 | 317 (326) | 218 (192) | Mana / ManaReflected | AddManaOfAnyColorEffect, DynamicManaEffect |
| 28 | Exil (ciblé, temporaire, clignotement) (`exil`) | #67 | 568 (610) | 217 (217) | ChangeZone (Destination=Exile) + `Duration$` | ExileTargetEffect, ExileUntilSourceLeavesEffect |
| 29 | Détruire (variantes) (`detruire-variantes`) | #82 | 350 (370) | 206 (209) | Destroy / DestroyAll | DestroyTargetEffect, DestroyAllEffect |
| 30 | Arrive avec des marqueurs (`arrive-avec-marqueurs`) | #74 | 289 (298) | 153 (139) | `K:etbCounter` | EntersBattlefieldAbility + AddCountersSourceEffect |
| 31 | Choisir une couleur / un type / un nom en arrivant (`choix-en-arrivant`) | #86 | 274 (274) | 129 (124) | ChooseColor / ChooseType / ChooseCard | ChooseColorEffect, ChooseCreatureTypeEffect |
| 32 | Prolifération / poison / marqueurs de joueur (`proliferation-poison`) | #72 | 236 (251) | 98 (100) | Proliferate / Poison / Energy | ProliferateEffect, GetEnergyCountersControllerEffect |
| 33 | Copier un sort ou une capacité (`copier-sort`) | #85 | 163 (189) | 92 (94) | CopySpellAbility | CopyTargetSpellEffect, CopyTargetStackObjectEffect |
| 34 | Prendre le contrôle / échanger (`prendre-controle`) | #95 | 173 (178) | 86 (79) | GainControl / ExchangeControl | GainControlTargetEffect, ExchangeControlTargetEffect |
| 35 | Déclencheur : arrivée (autre créature / jeton) (`declencheur-arrivee-autre`) | #77 | 158 (178) | 84 (90) | Trigger Mode$ ChangesZone | EntersBattlefieldAllTriggeredAbility |
| 36 | Mot-clé : Cyclage (et variantes) (`cyclage`) | #98 | 100 (100) | 74 (68) | — | — |
| 37 | Coût supplémentaire (`cout-supplementaire`) | **aucune** | 168 (189) | 73 (81) | `K:AdditionalCost` / `Cost$` composé | AdditionalCost (OptionalAdditionalCost) |
| 38 | Conditions statiques (« tant que », « si ») (`conditions-statiques`) | **aucune** | 161 (164) | 57 (50) | `ConditionCheckSVar` / `IsPresent$` | ConditionalContinuousEffect, conditions Predicate |
| 39 | Déclencheur : autre condition (`declencheur-autre`) | #75 | 73 (75) | 47 (48) | — | — |
| 40 | Monarque / initiative / donjon (`monarque-initiative`) | #94 | 60 (100) | 45 (55) | BecomeMonarch / TakeInitiative / Venture | BecomesMonarchSourceEffect, TakeTheInitiativeEffect |

Les noms Forge et XMage sont donnés de mémoire (classes d'effet connues) : ce sont des idées de découpage, **aucun code ni script de carte n'est repris** (GPL). À vérifier dans les clones avant de s'en inspirer ; voir `forge-xmage.md` pour ce qui a été lu.

## 3. Motifs précis les plus rentables (gains rapides)

Regroupement par début de phrase normalisé (nombres → N, symboles → `{m}`, nom de la carte → `~`). Triés par cartes « seules ».

| Motif | Famille | Cartes | Seules | Exemple (carte) |
|---|---|---|---|---|
| `~ costs {m} less to cast` | modif-cout | 148 | 93 | ~ costs {3} less to cast if you've gained 3 or more life this turn. (Sanguine Indulgence) |
| `as an additional cost to cast` | cout-supplementaire | 190 | 78 | As an additional cost to cast ~, reveal a Dinosaur card from your hand or pay {1}. (Thunderherd Migration) |
| `landfall — whenever a land you` | proliferation-poison | 70 | 52 | Landfall — Whenever a land you control enters, you get {E}{E} . (Nissa, Worldsoul Speaker) |
| `~ deals N damage to target` | blessures | 64 | 47 | ~ deals 4 damage to target white or blue creature. (Rending Volley) |
| `have ~ enter as a copy` | copies | 47 | 45 | You may have this creature enter as a copy of a creature you control, except it has "{2}{U}{U}: Retu (Mercurial Pretender) |
| `until end of turn, target creature` | blessures | 53 | 44 | Until end of turn, target creature you control gains indestructible and "Whenever ~ is dealt damage, (Strength of Will) |
| `heroic — whenever you cast a` | bonus-temporaires | 44 | 40 | Heroic — Whenever you cast a spell that targets this creature, this creature gets +2/+0 and gains in (Akroan Line Breaker) |
| `equipped creature gets +N/+N and has` | seigneurs-statiques | 55 | 37 | Equipped creature gets +0/+1 and has "This creature has hexproof as long as it's untapped." (Giant's Amulet) |
| `~ deals N damage to each` | blessures | 59 | 35 | ~ deals 2 damage to each of up to three targets. (Shower of Coals) |
| `{m}: prevent the next N damage` | remplacement-prevention | 40 | 35 | {T}: Prevent the next 1 damage that would be dealt to any target this turn. (Barrenton Medic) |
| `prevent all damage that would be` | remplacement-prevention | 56 | 34 | Prevent all damage that would be dealt to you and planeswalkers you control this turn by sources you (Comeuppance) |
| `~'s power is equal to the` | quantite-egal-a | 56 | 33 | Snow Villiers's power is equal to the number of creatures you control. (Snow Villiers) |
| `enchanted creature gets +N/+N and has` | seigneurs-statiques | 37 | 32 | Enchanted creature gets +2/+1 and has protection from white. (Strength of Lunacy) |
| `~ deals N damage divided as` | quantite-pour-chaque | 43 | 31 | ~ deals X damage divided as you choose among any number of target creatures. (Fire Covenant) |
| `{m}: ~ deals N damage to` | blessures | 37 | 31 | {T}: This creature deals 2 damage to any target and 3 damage to you. (Goblin Artillery) |
| `whenever ~ attacks → it gets +N/+N until end of` | quantite-pour-chaque | 38 | 27 | Whenever this creature attacks, it gets +X/+X until end of turn, where X is the number of Clerics on (Vile Deacon) |
| `threshold — as long as there` | retour-cimetiere | 32 | 27 | Threshold — As long as there are seven or more cards in your graveyard, this creature gets +2/+2 and (Boneshard Slasher) |
| `{m}, {m}: search your library for` | tuteur | 31 | 27 | {2}, {T}: Search your library for a card named Dragonstorm Globe or Boulderborn Dragon, reveal it, p (Dragonstorm Forecaster) |
| `when ~ enters → look at the top N cards` | dessus-bibliotheque | 30 | 27 | When this creature enters, look at the top two cards of your library. Put one of them into your hand (Tower Geist) |
| `~ can block only creatures with` | autre | 30 | 25 | This creature can block only creatures with flying. (Welkin Tern) |
| `prevent all combat damage that would` | remplacement-prevention | 38 | 22 | Prevent all combat damage that would be dealt by enchanted creature. (Candletrap) |
| `~ enters prepared.` | autre | 37 | 20 | This creature enters prepared. (Adventurous Eater // Have a Bite) |
| `when ~ enters → you get {m}{m} .` | proliferation-poison | 34 | 20 | When this creature enters, you get {E}{E} . (Hexgold Slith) |
| `each creature you control with a` | seigneurs-statiques | 31 | 20 | Each creature you control with a +1/+1 counter on it has trample. (Zegana, Utopian Speaker) |
| `magecraft — whenever you cast or` | jetons-variantes | 29 | 20 | Magecraft — Whenever you cast or copy an instant or sorcery spell, scry 1. If that spell's mana valu (Zaffai, Thunder Conductor) |
| `basic landcycling {m}` | cyclage | 28 | 20 | Basic landcycling {2} (Infernal Rebirth) |
| `untap it.` | engager-degager | 27 | 20 | Untap it. (Arachnoid Adaptation) |
| `exert ~ as it attacks. when` | actions-motscles | 20 | 20 | You may exert this creature as it attacks. When you do, it gets +1/+2 until end of turn. (Nef-Crop Entangler) |
| `search your library for up to` | quantite-x | 38 | 19 | Search your library for up to X basic land cards, where X is the greatest power among creatures you  (Traverse the Outlands) |
| `target creature gets +N/+N until end` | quantite-x | 27 | 19 | Target creature gets +X/+0 until end of turn. (Enrage) |
| `{m}: ~ gets +N/+N until end` | bonus-temporaires | 24 | 19 | {1}: This creature gets +1/+1 until end of turn. Any player may activate this ability. (Flailing Manticore) |
| `you gain N life for each` | quantite-pour-chaque | 31 | 18 | You gain 2 life for each permanent destroyed this way. (Fracturing Gust) |
| `~ enters with N +N/+N counters` | arrive-avec-marqueurs | 31 | 18 | This creature enters with two +1/+1 counters on it if it wasn't cast or no mana was spent to cast it (Freestrider Commando) |
| `cast ~ as though it had` | timing-flash | 29 | 18 | You may cast ~ as though it had flash if you pay {2} more to cast it. (Asinine Antics) |
| `~ enters with a +N/+N counter` | arrive-avec-marqueurs | 29 | 18 | This creature enters with a +1/+1 counter on it for each creature that died under your control this  (Callous Sell-Sword // Burn Together) |
| `when ~ enters → search your library and/or graveyard for` | retour-cimetiere | 21 | 18 | When this creature enters, you may search your library and/or graveyard for a card named Ashiok, Scu (Ashiok's Forerunner) |
| `{m}{m}: return this card from your` | retour-cimetiere | 20 | 18 | {3}{B}: Return this card from your graveyard to the battlefield tapped with two +1/+1 counters on it (Retrofitted Transmogrant) |
| `prevent the next N damage that` | remplacement-prevention | 32 | 17 | Prevent the next 1 damage that would be dealt to any target this turn. (Heal) |
| `if damage would be dealt to` | remplacement-prevention | 30 | 17 | If damage would be dealt to this creature, prevent that damage. Remove a +1/+1 counter from this cre (Phantom Nantuko) |
| `raid — when ~ enters, if` | bonus-temporaires | 17 | 17 | Raid — When this creature enters, if you attacked this turn, you may return target creature to its o (Deadeye Rig-Hauler) |

## 4. Mots-clés non lus (≥ 15 cartes)

| Mot-clé | Cartes | Seules |
|---|---|---|
| Partner with Ley Weaver | 52 | 15 |
| Protection from non-Spirit creatures | 40 | 28 |
| Devoid | 32 | 6 |
| Warp | 31 | 13 |
| Sneak | 27 | 13 |
| Gift a tapped Fish | 25 | 0 |
| Level up | 25 | 0 |
| Backup | 25 | 13 |
| Soulbond | 24 | 0 |
| Devour | 22 | 11 |
| Each player discards all the cards in their hand | 21 | 0 |
| Split second | 21 | 8 |
| Offspring | 20 | 13 |
| Job select | 19 | 2 |
| You get X | 19 | 3 |
| Kicker | 18 | 0 |
| Foretell | 18 | 8 |
| Firebending | 18 | 6 |
| Enchant Forest or Plains | 18 | 6 |
| Fuse | 17 | 0 |
| Flying, lifelink, hexproof from planeswalkers | 17 | 7 |
| Teamwork | 17 | 0 |
| Mayhem | 16 | 8 |
| Awaken 4— | 15 | 11 |
| Hideaway | 15 | 0 |
| Cipher | 15 | 8 |
| Sunburst | 15 | 7 |
| More Than Meets the Eye | 15 | 0 |
| Umbra armor | 15 | 9 |

Les familles `mot-cle-{tk}…`, `mot-cle-10+`, `mot-cle-each`, `mot-cle-level`… sont des lignes de Classe, de niveau ou de sagas mal classées comme mots-clés (à corriger dans `classifyGap`, voir 5).

## 5. Ce qui a changé depuis le 2026-11-30

- Couverture : 30,5 % → **38,5 %** de cartes entièrement lues (+2 593 cartes), les cartes « à la main » passent de 8 080 à 6 710.
- **Résolus** : les mots-clés simples (prowess, exalted, bushido, echo, soulshift, madness, storm, unearth : plus aucun dans la liste), `Scry N` après un autre effet (plus de motif), « Then that player shuffles ». `actions-motscles` passe de 890 à 494 cartes, `defausse-main` de 1 043 à 812, `seigneurs-statiques` de 695 à 570.
- **Presque inchangés** : modif-cout (113 → 93 seules), coût supplémentaire (86 → 78), landfall + énergie (51 → 52), « deals N damage to target » (48 → 47), copie à l'arrivée (41 → 45) : ces motifs n'ont pas encore été traités.

## 6. Constats sur l'outil et sur la classification

- **`autre` (1 175 cartes, aucune issue)** : contient encore des lignes qui devraient avoir leur famille, par exemple `enters prepared` (37), « can block only creatures with flying » (30), « Play with the top card of your library revealed ».
- **Mots-clés mal classés** : `{tk}{tk} — N/N`, `level`, `each`, `gift` sont des lignes de Classe, de niveau ou des fragments rangés dans `mot-cle-*` par la branche « ligne courte sans ponctuation » de `classifyGap`. À corriger avant de créer des issues par mot-clé. Les vrais mots-clés restants sont peu nombreux : protection (28 seules), partner (15), warp, sneak, backup, offspring (13 chacun), devour (11).
- **Familles sans issue `effet`** : `autre`, `actions-motscles` (494 cartes, 284 seules), `cout-supplementaire` (190), `contrecarrer`, `conditions-statiques`, `incontrecarrable`, `marqueurs-plus1`, `declencheur-etape`. Aucune issue créée.
- **Les gains ne s'additionnent pas** : une carte avec deux lignes manquantes n'est « seule » dans aucune des deux familles ; la colonne « cartes » compte une carte dans chaque famille touchée. Les familles de `classifyGap` sont très larges (la première règle gagne) : le classement par motif (section 3) est plus fiable pour choisir un chantier.
- **Écart avec les chiffres des issues** : les issues `effet` comptent les cartes des 186 préconstruits, cet inventaire compte les 32 643 cartes légales. Les issues restent la priorité « decks de Rémi », cet inventaire la priorité « tout futur import ».

## 7. Ordre de traitement recommandé

Fondé sur les cartes « seules » par unité d'effort (un motif = une regex + un `case`). À coordonner avec #231 pour les zones de règles touchées.

1. **Coûts** : « costs {N} less to cast [if …] » (93 seules, #53) puis « As an additional cost… » (78, à créer en issue).
2. **Landfall et énergie / poison** (52), **copie à l'arrivée** (« have ~ enter as a copy », 45, touche 707 : à coordonner avec #231), **heroic** (40).
3. **Dégâts** : « deals N damage to target [filtre] » (47), « until end of turn, target creature … » (44), « to each » (35), « divided as you choose » (31), « {M}: ~ deals N damage to… » (31).
4. **Statiques conditionnels** : « equipped / enchanted creature gets … and has … » (37 + 32), « power is equal to » (33), « each creature you control with a … » (20).
5. **Prévention** : « {M}: prevent the next N damage » (35), « prevent all damage that would be dealt » (34), « prevent all combat damage » (22) : ≈ 90 cartes seules, chantier 615 de #231, **à coordonner avant**.
6. **Seuil, tuteur à coût, regard du dessus** : threshold (27), « {M}, {M}: search your library » (27), « when ~ enters, look at the top N cards » (27).
7. **Petites mécaniques** : `enters prepared` (20), exert (20), magecraft (20), basic landcycling (20).

## 8. Limites de l'inventaire

- `cardSupport` mesure la *lecture* du texte, pas la justesse de l'exécution : une carte « full » peut avoir un écart de règles (voir #231).
- La classification est celle de `classifyGap` d'aujourd'hui ; les chiffres bougent à chaque motif ajouté (relancer le script).
- Les rapprochements Forge / XMage sont de mémoire et non vérifiés ; aucun code GPL repris.
- Les cartes non légales en Commander, les jetons et les cartes « Un-set » ne sont pas comptés.


## Relance du 2026-12-01 (soir, main à `c64400b`, après #284)

Même source Scryfall (`oracle-cards-20261201100205`), mêmes 32 643 cartes légales en Commander. Mesure avant/après sur le moteur à `ad6c470` (avant #281) puis `c64400b`.

| | Avant #281 | Après #284 |
|---|---|---|
| Gérées (`full`) | 13 042 | **13 329** (+287) |
| Partielles | 13 144 | 13 010 |
| À la main | 6 457 | 6 304 |

Sur les 287 cartes passées en `full`, 41 sont dans le deck Captain America et **246 n'y sont pas** (brique « modified », sous-types, « première fois ce tour », marqueurs). Aucune régression. 48 cartes de plus sont passées de « à la main » à partielles.

Familles les plus rentables (cartes « seules ») :

| Famille | Issue | Cartes | Seules |
|---|---|---|---|
| Bonus temporaires (jusqu'à la fin du tour) (`bonus-temporaires`) | #56 | 1353 | 942 |
| Quantités « pour chaque » / « le nombre de » (`quantite-pour-chaque`) | #50 | 1362 | 840 |
| Bonus / capacités conférées (`capacites-conferees`) | #60 | 1282 | 802 |
| Retour depuis le cimetière (`retour-cimetiere`) | #52 | 1201 | 697 |
| Effets de remplacement / prévention / « au lieu de » (`remplacement-prevention`) | #65 | 993 | 653 |
| Restrictions d'attaque / blocage / évasion (`restrictions-combat`) | #63 | 861 | 598 |
| Jetons (variantes) (`jetons-variantes`) | #58 | 930 | 585 |
| Quantités « égal à » (`quantite-egal-a`) | #54 | 911 | 564 |

## Relance du 2026-12-01 (main après PR 291)

32 643 cartes Commander légales : 13 915 full, 12 749 partial, 5 979 manual (0 erreur). 25 053 phrases non lues.

**Piste 1, conditions de déclenchement** : 9 659 phrases non lues (8 745 cartes) commencent par une condition (Whenever / When / At the beginning of / If…). Pour 1 450 d'entre elles, l'effet après la virgule est déjà compris : seule la condition bloque. Cartes où seule la condition bloque (toutes leurs phrases non lues sont dans ce cas) : **851**. Têtes de conditions les plus fréquentes : « whenever one or more… » (114 cartes), « whenever you cast a… » (68), « whenever a creature you… » (56), « if you do » (39), « if you search your library this way » (18), « when you control no <type> » (24).

**Piste 2, familles restantes** (cartes touchées / cartes gagnées si la seule phrase manquante est réglée) : quantité « pour chaque » 1 321 / 820 ; bonus temporaires 1 269 / 892 ; capacités conférées 1 162 / 720 ; autre 1 122 / 396 ; retour cimetière 1 039 / 607 ; remplacement-prévention 944 / 624 ; quantité « égal à » 893 / 561 ; jetons variantes 874 / 550 ; restrictions de combat 856 / 600 ; défausse 787 / 494. Les familles se chevauchent peu (« gagnées » ne compte que les cartes à une seule famille).

**Vocabulaire manquant** (cartes dont une phrase non lue le contient) : « with flying » 378, « with power » 252, « legendary » 251, « nontoken » 216, « multicolored » 50, « historic » 35.


## Relance du 2026-12-02 (matin, main à `387d9b5`, après #307)

Même source Scryfall (`oracle-cards-20261201100205`), 32 643 cartes légales en Commander. Gérées (`full`) **15 475** (47,4 %), partielles 11 894, à la main 5 274, 0 erreur. « Bloquées par cette seule famille » = toutes les phrases non lues de la carte sont dans la famille ; la classification reste celle de `classifyGap`.

| # | Famille (issue) | Cartes | Bloquées par elle seule | Nature |
|---|---|---|---|---|
| 1 | Bonus temporaires `bonus-temporaires` (#56) | 1093 | 788 | Mécanique (Sonnet) : longue traîne (« becomes … until end of turn », « they gain haste », activations limitées) |
| 2 | Quantités « pour chaque » (#50) | 1063 | 684 | Mixte : « any number of », « for each … this way » mécaniques ; choix variés à trancher |
| 3 | Remplacement / prévention (#65) | 933 | 661 | **Conception (Opus)** : 614/615/616, ordre des remplacements, prévention |
| 4 | Capacités conférées (#60) | 968 | 614 | Mécanique (Sonnet) |
| 5 | Retour du cimetière (#52) | 932 | 580 | Mécanique (Sonnet) |
| 6 | Défausse / main (#57) | 746 | 498 | Mécanique (Sonnet) : « that player discards that card », « any number » |
| 7 | Quantités « égal à » (#54) | 767 | 485 | Mixte : base mécanique, cas de règles (dégâts de combat par l'endurance) en Opus |
| 8 | Animer / caractéristiques (#69) | 638 | 451 | Conception (Opus) : couches 613, durées, « loses all abilities » |
| 9 | Blessures (#76) | 608 | 450 | Mécanique (Sonnet) |
| 10 | Jetons variantes (#58) | 664 | 442 | Mécanique (Sonnet) |
| 11 | Marqueurs spéciaux (#62) | 634 | 431 | Mécanique (Sonnet) : marqueurs de terre (storage, depletion), exil suspendu |
| 12 | Autre (aucune issue) | 1092 | 429 | Mixte : prepared (37), « play with the top card revealed » (13), ligne « draft » (hors jeu) |
| 13 | Restrictions de combat (#63) | 562 | 426 | Mécanique (Sonnet) |
| 14 | Sacrifice imposé (#70) | 584 | 426 | Mécanique (Sonnet) |
| 15 | Timing flash (#71) | 594 | 414 | Mécanique (Sonnet) |

Suivent : modif de coût 365, dessus de bibliothèque 358, engager/dégager 354, seigneurs 323, pioche/PV 301, actions de mot-clé 300, quantités X 290.

**Restes connus** (cartes avec au moins une phrase concernée / cartes dont toutes les phrases non lues le sont) :

| Reste | Cartes | Bloquées par lui seul |
|---|---|---|
| Remplacement / prévention (famille entière) | 933 | 661 |
| dont « prevent » dans la phrase | 299 | 223 |
| Quantités « égal à » (famille) | 767 | 485 |
| Phrases contenant « equal to » | 1110 | 724 |
| Phrases contenant « for each » | 1005 | 593 |
| « where X is » | 765 | 554 |
| « unless … pay » | 144 | 120 |
| Goad | 78 | 52 |
| Monarque | 36 | 33 |
| Initiative / donjon | 28 | 24 |
| Fateseal | 2 | 1 |
| Portes / Rooms (type Room) | 28 (aucune gérée) | 28 |

Les chiffres des restes se recoupent (une phrase peut contenir « equal to » et « where X is »). Le script (`inventaire-effets.ts`) prend maintenant `ORACLE` et `OUT` en variables d'environnement. Le moteur n'a pas été modifié.

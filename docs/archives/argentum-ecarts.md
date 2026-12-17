# Écarts argentum-engine / magic-trims

Date : 2026-11-30. Étude en lecture seule : aucun fichier du moteur n'a été modifié. Dépôts lus : `wingedsheep/argentum-engine` (licence MIT, dernier commit du 2026-11-30, clone superficiel) et `Rabhynoide/magic-trims` (`main`). Cartes : Scryfall `oracle_cards` du 2026-11-30, légales en Commander (**32 643**). Part de départ : **10 750 cartes « full »** (32,9 %), 14 190 partielles, 7 703 manuelles (mesure avec `cardSupport` sur `main`). Point de départ : `docs/etudes/moteurs-ouverts.md` (sections « argentum-engine » et « Couverture des effets ») et [`inventaire-effets.md`](/mnt/project-files/etudes/inventaire-effets.md).

## 1. Méthode et limites

- **Côté argentum** : lecture de `mtg-sdk/src/main/kotlin/.../scripting/` (effets, statiques, mots-clés, événements, conditions, coûts) et de `rules-engine/.../mechanics/`. Ce sont les types que leurs cartes (écrites à la main en Kotlin) assemblent ; ce ne sont pas des motifs de lecture.
- **Côté nous** : chaque carte Commander passe dans `cardSupport` (même méthode que le Prompt moteur). Pour une mécanique donnée, on cherche son motif (expression régulière sur le texte Oracle) : **« Cartes »** = cartes qui le contiennent ; **« Lignes non lues »** = cartes dont une phrase **non reconnue** par notre moteur contient le motif ; **« Dont seules »** = cartes dont *toutes* les phrases non reconnues contiennent le motif (elles passent en `full` dès que le motif est lu : le vrai gain). Les chiffres sont des **bornes hautes** pour le gain et peuvent compter des phrases déjà proches d'être lues ; les motifs larges sont signalés dans la colonne Note.
- **Statut** déduit du rapport « non lues / cartes » (≥ 80 % absent ou quasi ; 30–80 % partiel ; sinon présent avec des restes), recoupé par recherche dans `packages/core/src` (investigate, connive, discover, learn, vote, dungeon, ring, day/night, speed absents des sources hors `deck/prompt.ts` ; monarque : état dans `view.ts`).
- **Effort** : S = un motif + un `case` court, pas d'état nouveau (≈ ½ journée) ; M = nouvel état ou événement, ou plusieurs motifs liés (1–2 jours) ; L = nouveau sous-système (état par joueur, données, protocole, interface) ou touche pile / remplacements (3 jours et plus). Estimation à la louche, à ajuster à l'usage.
- **Aucune carte d'argentum n'est reprise** : seulement les types d'effets et leur découpage, comme dans l'étude précédente. Si une implémentation s'inspire de leur code, créditer argentum-engine (MIT, © Vincent Bons).

## 2. Ce qu'argentum gère (inventaire)

| Domaine | Chiffre | Remarque |
|---|---|---|
| Types d'effets (`scripting/effects/`) | **≈ 414 classes** dans 65 fichiers | Beaucoup d'entre elles sont des paramétrages d'un même type (`MoveToZoneEffect`, `CreateTokenEffect`, `AddCountersEffect`). |
| Capacités statiques (`StaticAbility`) | **≈ 354 types** | Combat, coûts, mana, jeu depuis une zone, protection, déclencheurs supplémentaires (Panharmonicon), drapeaux de joueur. |
| Mots-clés (`Keyword`) | **149** | Liste complète en section 4. |
| Conditions | ≈ 120 types | Hors périmètre de cette étude (notre `TriggerCondition` en couvre l'essentiel). |
| Mécaniques d'état dans `rules-engine/mechanics/` | `daynight`, `dungeon`, `initiative`, `monarch`, `speed`, `citysblessing`, `battle`, `enduringstory`, `ante`, `dexterity`, `layers`, `sba`, `stack`, `targeting`… | Anneau et radiation : `TheRingAbilities`, `RadiationAbilities`. |
| Cartes écrites (`mtg-sets`) | ≈ 47 500 fichiers Kotlin | À la main ; non pertinent pour nous. |

**Ce que nous avons et eux aussi (aperçu, sans écart notable)** : destruction, exil, rebond, sacrifice, dégâts, combat, pioche, défausse, mill, scry, jetons, copie de permanent, contrôle, marqueurs de base, mana, bonus temporaires, tour/phase supplémentaires, phasage, exil temporaire, déclencheurs retardés.

**Ce qu'argentum a et qui n'intéresse pas notre cible (Commander entre amis)** : Attractions et Contraptions (≈ 21 cartes « Open an Attraction »), Ante, `dexterity` (cartes à lancer sur la table), draft/limité, sous-parties (`PlaySubgameEffect`), tournois, entraînement d'IA (`gym`).

## 3. Mécaniques et effets : écarts chez nous

### A. Actions de mot-clé

| Mécanique | Équivalent argentum | Cartes Commander | Lignes non lues | Dont seules | Statut chez nous | Effort | Note |
|---|---|---|---|---|---|---|---|
| Enquêter (Clue) | `InvestigateEffect` | 141 | 141 | 89 | absent / quasi | S | Jeton Indice déjà créé par `namedToken` ; il manque l'action et ses événements. |
| Conniver | `ConniveEffect` | 50 | 50 | 35 | absent / quasi | M | Piocher, défausser, marqueur +1/+1 si non-terrain ; événement « a conni ». |
| Découvrir X | `DiscoverEffect` | 33 | 33 | 22 | absent / quasi | M | Variante de `cascade` (que nous avons) avec choix lancer / main. |
| Apprendre | `LearnEffect` | 22 | 21 | 14 | absent / quasi | S | Sans réserve (Commander) : se réduit à défausser/piocher (rummage) ou rien. |
| Voter (conseil, dilemme du conseil) | `VoteEffect` | 34 | 34 | 17 | absent / quasi | M | Choix de tous les joueurs dans l'ordre, égalités, effet par vote. |
| Entrer dans un donjon | `VentureIntoTheDungeonEffect` | 52 | 50 | 33 | absent / quasi | L | Données des donjons (3 + Tomb of Annihilation), état par joueur, pièces, initiative. |
| L'Anneau vous tente | `TheRingTemptsYouEffect` | 56 | 56 | 29 | absent / quasi | L | 4 niveaux cumulatifs, porteur d'Anneau, légendaire, déclencheurs liés. |
| Explorer | `ExploreEffect` | 55 | 46 | 41 | absent / quasi | S | Partiel chez nous (quelques motifs) ; compléter + événement. |
| Amasser | `AmassEffect` | 71 | 21 | 15 | présent (reste) | S | Partiel (la plupart des cartes lues) ; reste les variantes (« Amass Orcs X »). |
| Proliférer | `ProliferateEffect` | 96 | 35 | 20 | partiel | S | Présent ; restent des formes imbriquées. |
| Provoquer (goad) | `GoadEffect` | 87 | 85 | 43 | absent / quasi | S | Présent pour le cas simple ; restent les statiques « goaded ». |
| Suspecter | `SuspectEffect` | 24 | 24 | 19 | absent / quasi | M | Marqueur d'état « suspecté » : menace + ne peut pas bloquer. |
| Collecter des preuves | `CollectEvidenceEffect` | 24 | 24 | 11 | absent / quasi | M | Coût (exiler du cimetière total MV ≥ N) + condition « si les preuves ont été collectées ». |
| Affronter (clash) | `ClashEffect` | 34 | 32 | 14 | absent / quasi | M | Révéler le dessus, comparer les MV, choix de garder. |
| Pile ou face | `FlipCoin*Effect` | 69 | 68 | 50 | absent / quasi | M | Hasard reproductible (graine), « remporter / perdre le tirage », remplacements de tirage. |
| Lancer de dés | `RollDiceEffect` | 63 | 62 | 12 | absent / quasi | M | Tables de résultats, modificateurs de jet, relancer. |
| Choix secret simultané | `SecretChoiceEffect` | 12 | 12 | 3 | absent / quasi | M | Choix cachés puis révélation (poignée de cartes). |
| Enchère de vie | `OpenLifeBidEffect` | 3 | 3 | 0 | absent / quasi | S | 3 cartes seulement ; à laisser. |
| Séparer en deux piles | `ChoosePileEffect` | 20 | 20 | 6 | absent / quasi | M | Un joueur sépare, un autre choisit la pile. |
| Manifester / camoufler (cloak) / terreur | `(face cachée) + EmitManifestedDreadEventEffect` | 70 | 68 | 34 | absent / quasi | M | Face cachée existe (`manifest`) ; `cloak` (ward 2) et `manifest dread` manquent. |
| Incuber | `CreatePredefinedTokenEffect (Incubator)` | 32 | 32 | 23 | absent / quasi | S | Jeton Incubateur + « {2} : transformer » ; dépend de `transform`. |
| Adapter | `AdaptEffect` | 25 | 25 | 4 | absent / quasi | S | Marqueurs seulement si aucun marqueur +1/+1. |
| Peupler | `(CreateTokenCopyOfChosen…)` | 26 | 26 | 23 | absent / quasi | S | Copier un jeton de créature que vous contrôlez. |
| Renforcer | `(ajout de marqueurs sur la plus faible)` | 24 | 24 | 17 | absent / quasi | S | Marqueur sur la créature d'endurance la plus faible. |
| Soutenir | `(ajout de marqueurs, jusqu'à N cibles)` | 17 | 17 | 9 | absent / quasi | S | Marqueurs sur jusqu'à N autres créatures. |
| Fourrager | `ForagedEffect` | 8 | 7 | 4 | absent / quasi | S | Coût : exiler 3 cartes du cimetière ou sacrifier de la Nourriture. |
| Voyager dans le temps | `—` | 9 | 9 | 4 | absent / quasi | M | Absent d'argentum aussi (non trouvé) : à faire seuls ; marqueurs de temps +/−. |
| Détenir | `—` | 12 | 12 | 12 | absent / quasi | S | Absent d'argentum ; 12 cartes, effet simple (ne peut pas attaquer/bloquer/activer jusqu'à votre prochain tour). |
| Endurer | `(composition via le DSL `Effects`)` | 10 | 10 | 10 | absent / quasi | S | Marqueurs +1/+1 ou jeton Spirit X/X. |
| Contempler (behold) | `BeholdEffect` | 23 | 23 | 6 | absent / quasi | M | Choisir/révéler une carte d'un type ; coût additionnel de lancement. |
| Radiation | `RadiationAbilities` | 23 | 22 | 12 | absent / quasi | M | Marqueurs de joueur + mill et PV au début du combat ; pas dans nos sources. |
| Expérience / énergie / poison / ticket | `LockPlayerCountersEffect…` | 158 | 158 | 140 | absent / quasi | S | Les marqueurs de joueur existent ; les phrases « {E} » et « expérience » ne sont pas lues. |

### B. Désignations, tour et phases

| Mécanique | Équivalent argentum | Cartes Commander | Lignes non lues | Dont seules | Statut chez nous | Effort | Note |
|---|---|---|---|---|---|---|---|
| Monarque | `TakeDesignationEffect + monarch/` | 63 | 42 | 39 | partiel | S | État présent (`view.ts`) ; manquent déclencheurs « devient monarque » et statiques. |
| Initiative | `TakeDesignationEffect + initiative/` | 26 | 26 | 11 | absent / quasi | L | Liée au donjon d'Undercity (venture). |
| Jour / nuit (daybound, nightbound) | `SetDayNightEffect + daynight/` | 47 | 47 | 26 | absent / quasi | M | État global, transformation des faces, règle de bascule selon les sorts lancés. |
| Vitesse (start your engines!, max speed) | `ChangeSpeedEffect + speed/` | 42 | 42 | 34 | absent / quasi | M | Compteur de vitesse du joueur, +1 par perte de PV adverse, 4 = vitesse max. |
| Bénédiction de la cité (ascend) | `GainCitysBlessingEffect` | 29 | 28 | 28 | absent / quasi | S | 10 permanents → désignation permanente. |
| Finir le tour | `EndTheTurnEffect` | 8 | 8 | 5 | absent / quasi | M | Exiler la pile, sauter à la fin, déclencheurs retardés conservés. |
| Tour / phase de combat supplémentaire | `TakeExtraTurnEffect, AddCombatPhaseEffect…` | 106 | 72 | 33 | partiel | S | Présent (`extraTurn`, `extraPhases`) ; restent les formes à conditions. |
| Sauter une étape / phase | `SkipStepOrPhaseEffect` | 32 | 19 | 13 | partiel | S | Présent en partie. |
| Contrôler un joueur pendant son tour | `ControlPlayerDuringResolutionEffect, HijackNextTurnEffect` | 3 | 3 | 2 | absent / quasi | L | Choix d'un autre joueur par le contrôleur ; très invasif côté réseau/vue. |

### C. Vie

| Mécanique | Équivalent argentum | Cartes Commander | Lignes non lues | Dont seules | Statut chez nous | Effort | Note |
|---|---|---|---|---|---|---|---|
| Échanger les totaux de vie | `ExchangeLifeTotalsEffect` | 9 | 9 | 8 | absent / quasi | S | 9 cartes. |
| Fixer le total de vie | `SetLifeTotalEffect` | 34 | 33 | 18 | absent / quasi | S | Remplacement du total (règle 118.5). |
| Redistribuer les vies | `RedistributeLifeTotalsEffect` | 6 | 6 | 3 | absent / quasi | S | 6 cartes. |

### D. Pile et cibles

| Mécanique | Équivalent argentum | Cartes Commander | Lignes non lues | Dont seules | Statut chez nous | Effort | Note |
|---|---|---|---|---|---|---|---|
| Changer la cible d'un sort / capacité | `ChangeSpellTargetEffect, ChangeTargetEffect, ReselectTargetRandomlyEffect` | 22 | 22 | 15 | absent / quasi | M | Reciblage légal d'un objet de la pile (Deflecting Palm, Bolt Bend…). |
| Contrecarrer une capacité | `CounterEffect (ability) , DestroySourceOfTargetedAbilityEffect` | 39 | 39 | 25 | absent / quasi | M | La pile contient déjà les capacités ; manque la cible « capacité ». |
| Exiler un sort de la pile | `ExileTargetSpellEffect, ExileSpellsOnStackEffect` | 5 | 5 | 0 | absent / quasi | S | Variante de contrecarrer. |
| Renvoyer un sort en main / bibliothèque | `ReturnSpellToOwnersHandEffect` | 25 | 18 | 10 | partiel | S | Variante de contrecarrer. |
| Copier un sort / une capacité | `CopyTargetSpellEffect, CopyTargetTriggeredAbilityEffect, CopyForOtherPossibleTargetsEffect` | 176 | 121 | 68 | partiel | M | Présent (`copySpell`) ; manquent copie d'une capacité, « pour chaque autre cible », copie du prochain sort. |
| Storm / copies par sort lancé | `StormCopyEffect` | 59 | 6 | 5 | présent (reste) | S | Présent (6 cas non lus sur 59). |
| Remplacer une pioche | `ReplaceNextDrawWithEffect` | 41 | 27 | 13 | partiel | M | Remplacement 616 sur pioche ; voir étude. |

### E. Contrôle, transformation, copie

| Mécanique | Équivalent argentum | Cartes Commander | Lignes non lues | Dont seules | Statut chez nous | Effort | Note |
|---|---|---|---|---|---|---|---|
| Échanger le contrôle | `ExchangeControlEffect` | 33 | 18 | 13 | partiel | S | Présent (`exchangeControl`) ; restent des formes conditionnelles. |
| Transformer (faces doubles) | `TransformEffect, FlipEffect` | 239 | 210 | 93 | absent / quasi | M | Le moteur lit déjà la carte à deux faces ; l'action « transformer » dépend de l'état de face. |
| Fusion (meld) | `MeldEffect` | 7 | 7 | 6 | absent / quasi | M | 7 cartes ; deux cartes → une permanente à deux moitiés. |
| Muter | `(mot-clé + mutateCasts)` | 35 | 35 | 4 | absent / quasi | L | Pile de cartes fusionnées (725.), couches, séparation à la mort. |
| Arriver comme copie (clone) | `BecomeCopyOf*, CopyExceptions` | 148 | 140 | 110 | absent / quasi | M | Exceptions de copie (« sauf qu'elle… »). |
| Changer le type / mot du texte | `ChangeWordInTextEffect, ChangeCreatureTypeTextEffect, ExchangeTextBoxesEffect` | 104 | 28 | 16 | présent (reste) | M | Remplacements de mots (612) : rare. |
| Perdre toutes les capacités / types | `RemoveAllAbilitiesEffect, LoseAllCreatureTypesEffect` | 66 | 58 | 33 | absent / quasi | M | Couche 6 / 4 ; voir `statics.ts`. |
| Lien d'âme / pairing | `PairWithSourceEffect, SoulbondPairing` | 28 | 27 | 3 | absent / quasi | M | Association de deux créatures, perdue si l'une quitte. |

### F. Combat

| Mécanique | Équivalent argentum | Cartes Commander | Lignes non lues | Dont seules | Statut chez nous | Effort | Note |
|---|---|---|---|---|---|---|---|
| Provocation / force à bloquer | `ProvokeEffect, TauntEffect, ForceBlockEffect` | 52 | 27 | 14 | partiel | S | Mot-clé provoke ; `forceBlock` existe. |
| Retirer du combat | `RemoveFromCombatEffect` | 59 | 25 | 16 | partiel | S | Rare. |
| Entrer attaquant / bloqueur | `BecomeBlockingEffect` | 216 | 109 | 68 | partiel | M | Création d'un attaquant sans déclaration (506.3). |
| Blessures assignées selon l'endurance | `AssignDamageEqualToToughness` | 37 | 37 | 20 | absent / quasi | S | Statique de combat. |
| Fight / bite | `FightEffect, MutualDamageEffect` | 151 | 110 | 55 | partiel | S | Présent ; restent des formes imbriquées (voir inventaire). |
| Blessures réparties à la volée | `DividedDamageEffect, DistributeDamageAmongCollectionEffect` | 81 | 80 | 54 | absent / quasi | M | Annonce de répartition à la mise sur la pile (601.2d). |
| Blessures doublées / majorées | `AmplifyDamageThisTurnEffect, DoubleDamageToPlayerEffect` | 26 | 21 | 13 | absent / quasi | M | Remplacement 614 de dégâts. |
| Blessures non préventibles | `DamageCantBePreventedThisTurnEffect` | 31 | 30 | 12 | absent / quasi | S | Drapeau de tour. |

### G. Permanents, marqueurs, mana, bibliothèque

| Mécanique | Équivalent argentum | Cartes Commander | Lignes non lues | Dont seules | Statut chez nous | Effort | Note |
|---|---|---|---|---|---|---|---|
| Phasage | `PhaseOutEffect, PhaseInLinkedToSourceEffect` | 70 | 46 | 22 | partiel | S | `phaseOut` existe ; restent phasage lié à la source, « jusqu'à… ». |
| Salles (Room) | `UnlockDoorEffect, LockDoorEffect` | 92 | 51 | 41 | partiel | L | Carte à deux moitiés verrouillables. |
| Classes (niveaux) | `LevelUpClassEffect` | 38 | 31 | 3 | absent / quasi | M | `classLevel` existe ; le reste est l'écriture par niveau. |
| Sagas | `SagaChapterAbility` | 259 | 95 | 35 | partiel | S | Présent ; formes avec « read ahead » / « enduring ». |
| Modificateur de pose de marqueurs | `GrantCounterPlacementModifierEffect` | 111 | 106 | 56 | absent / quasi | M | Remplacement 616 sur les marqueurs (Hardened Scales, Doubling Season). |
| Doubler les marqueurs | `DoubleCountersEffect` | 44 | 42 | 21 | absent / quasi | S | `doubleCounters` existe pour des formes simples. |
| Répartir des marqueurs | `DistributeCountersAmong*Effect` | 51 | 50 | 27 | absent / quasi | M | `distributeCounters` existe (formes simples). |
| Mana conservé | `RetainUnspentManaEffect` | 24 | 18 | 10 | partiel | S | Statique de fin d'étape. |
| Restriction de dépense du mana | `ManaRestriction, ManaSpellRider` | 179 | 60 | 34 | partiel | M | Mana « typé » dans la réserve (suivi de la restriction). |
| Flashback / escape accordés | `GrantFlashbackEffect, GrantEscapeEffect…` | 24 | 23 | 10 | absent / quasi | M | Dépend des mots-clés de lancer correspondants. |
| Regarder la main d'un adversaire | `LookAtTargetHandEffect, RevealHandEffect` | 31 | 30 | 20 | absent / quasi | S | Présent (`revealHand`) ; formes avec choix à la sortie manquantes. |
| Exiler jusqu'à un total de MV | `ExileLibraryUntilManaValueEffect` | 99 | 24 | 14 | présent (reste) | S | Présent en partie (`exileUntilTotalMv`). |
| Jouer depuis le dessus de la bibliothèque | `PlayFromTopOfLibrary, CastSpellTypesFromTopOfLibrary` | 111 | 58 | 29 | partiel | M | Statique de jeu depuis une zone ; `lancer-jouer` gère déjà d'autres zones. |
| Dessus de bibliothèque révélé en permanence | `RevealTopOfLibrary, PlayersRevealTopOfLibrary` | 17 | 17 | 4 | absent / quasi | S | Vue filtrée à adapter (`view.ts`). |

Notes de lecture :
- Les lignes « absent / quasi » avec beaucoup de cartes sont les gains les plus nets : enquêter (141), conniver (50), L'Anneau (56), donjon (52), jour/nuit (47), vitesse (42), pile ou face (69), dés (63), vote (34).
- Plusieurs motifs sont **larges** : « transformer » (239) inclut les faces doubles lues par la ligne `Transform` ; « copier un sort » (176) inclut les « copie-la » ; « arriver comme copie » (148) inclut toutes les copies avec exceptions ; « devenir bloqueur/attaquant » (216) inclut les jetons « engagés et attaquant ». Lire ces lignes comme des ordres de grandeur.
- `experience` (énergie, expérience) : le modèle de marqueurs de joueur existe (poison, énergie), mais aucune phrase « {E} » n'est lue (158 sur 158 non lues).

## 4. Mots-clés argentum dont la ligne n'est pas lue chez nous

Ne sont listés que les mots-clés de l'énumération `Keyword` d'argentum (149) dont au moins 5 cartes Commander ont une phrase commençant par ce mot **non lue** chez nous. Les mots-clés absents du tableau (vol, initiative, haste, prowess, exalted, echo, bushido, storm, cascade, kicker, evoke, convoke, cycling…) sont déjà lus ou presque.

| Mot-clé (présent chez argentum) | Cartes | Ligne non lue | Dont seules | Effort |
|---|---|---|---|---|
| Madness | 61 | 61 | 32 | M |
| Unearth | 56 | 56 | 31 | M |
| Bestow | 43 | 43 | 21 | M |
| Protection | 195 | 39 | 27 | S |
| Ninjutsu | 35 | 35 | 11 | M |
| Daybound | 35 | 35 | 0 | M |
| Nightbound | 35 | 35 | 0 | M |
| Mutate | 34 | 34 | 1 | L |
| Plot | 39 | 33 | 12 | M |
| Devoid | 132 | 32 | 6 | S |
| Escape | 32 | 32 | 8 | M |
| Toxic | 37 | 32 | 18 | S |
| Splice | 30 | 30 | 19 | M |
| Saddle | 30 | 30 | 0 | M |
| Max speed | 35 | 29 | 0 | M |
| Delve | 28 | 27 | 15 | M |
| Aftermath | 27 | 27 | 10 | M |
| Sneak | 27 | 27 | 13 | M |
| Ascend | 27 | 27 | 0 | S |
| Flying | 3184 | 26 | 13 | S |
| Craft | 24 | 24 | 5 | M |
| Soulbond | 25 | 24 | 0 | L |
| Modular | 24 | 24 | 15 | S |
| Devour | 23 | 23 | 11 | M |
| Dash | 22 | 22 | 15 | M |
| Evolve | 22 | 22 | 9 | S |
| Firebending | 26 | 22 | 7 | S |
| Split second | 21 | 21 | 8 | M |
| Ward | 198 | 20 | 4 | S |
| Offspring | 20 | 20 | 13 | M |
| Vanishing | 20 | 20 | 7 | S |
| Renown | 20 | 20 | 11 | S |
| Prototype | 19 | 19 | 10 | M |
| Replicate | 19 | 19 | 12 | M |
| Mentor | 20 | 19 | 8 | S |
| Job select | 19 | 19 | 2 | S |
| Flashback | 216 | 18 | 8 | S |
| Foretell | 51 | 18 | 8 | M |
| Cumulative upkeep | 80 | 18 | 11 | M |
| Fuse | 17 | 17 | 4 | M |
| Blitz | 17 | 17 | 6 | M |
| Miracle | 17 | 17 | 6 | M |
| Reconfigure | 17 | 17 | 5 | M |
| Fading | 17 | 17 | 9 | S |
| Teamwork | 17 | 17 | 0 | M |
| Mayhem | 16 | 16 | 8 | M |
| Squad | 16 | 16 | 8 | M |
| Eerie | 16 | 16 | 14 | S |
| Umbra armor | 15 | 15 | 9 | M |
| Emerge | 15 | 15 | 8 | M |
| Casualty | 15 | 15 | 5 | M |
| Hideaway | 15 | 15 | 0 | M |
| Awaken | 15 | 15 | 10 | M |
| Embalm | 15 | 15 | 9 | M |
| Sunburst | 16 | 15 | 6 | S |
| Cipher | 15 | 15 | 7 | L |
| Unleash | 14 | 14 | 11 | S |
| Dredge | 14 | 14 | 10 | M |
| Banding | 24 | 13 | 10 | L |
| Riot | 13 | 13 | 7 | S |
| Mobilize | 13 | 13 | 9 | M |
| Cleave | 12 | 12 | 0 | M |
| Renew | 12 | 12 | 8 | M |
| Eternalize | 12 | 12 | 6 | M |
| Champion | 12 | 12 | 8 | M |
| Ravenous | 12 | 12 | 6 | S |
| Vivid | 15 | 12 | 11 | S |
| Harmonize | 11 | 11 | 8 | M |
| Conspire | 11 | 11 | 7 | M |
| Training | 11 | 11 | 5 | S |
| Tribute | 11 | 11 | 0 | S |
| Beam me up | 10 | 10 | 5 | M |
| Afflict | 11 | 10 | 5 | S |
| Trample | 1010 | 9 | 2 | M |
| Ingest | 9 | 9 | 5 | S |
| Amplify | 9 | 9 | 7 | S |
| Storied | 9 | 9 | 0 | S |
| Rampage | 12 | 9 | 9 | S |
| Increment | 9 | 9 | 4 | S |
| Provoke | 9 | 8 | 4 | S |
| First strike | 379 | 7 | 5 | M |
| Hexproof | 94 | 7 | 3 | M |
| Changeling | 62 | 7 | 1 | M |
| Bargain | 20 | 7 | 0 | M |
| Compleated | 7 | 7 | 0 | S |
| Flurry | 11 | 5 | 5 | M |
| Affinity | 76 | 5 | 3 | M |
| Impending | 5 | 5 | 3 | M |
| Suspend | 70 | 5 | 0 | M |

### Mots-clés et mots de capacité que nous ne lisons pas et qu'argentum n'a pas dans son énumération

Ce sont souvent des *ability words* (étiquettes sans règle propre) : ils se lisent par la condition qu'ils précèdent. Argentum les écrit à la main dans chaque carte ; chez nous c'est un travail de motif de condition. Cartes Commander : phrase non lue qui commence par le mot.

| Mot-clé / mot de capacité | Cartes | Ligne non lue | Dont seules |
|---|---|---|---|
| Threshold | 105 | 82 | 65 |
| Landfall | 201 | 77 | 54 |
| Station | 66 | 66 | 0 |
| Delirium | 73 | 54 | 43 |
| Partner with | 52 | 52 | 11 |
| Partner | 129 | 52 | 11 |
| Domain | 56 | 49 | 41 |
| Raid | 45 | 45 | 40 |
| Heroic | 44 | 44 | 39 |
| Basic landcycling | 41 | 41 | 27 |
| Exhaust | 36 | 36 | 20 |
| Magecraft | 29 | 29 | 20 |
| Backup | 25 | 25 | 12 |
| Corrupted | 24 | 24 | 17 |
| Ferocious | 26 | 24 | 21 |
| Bloodthirst | 23 | 23 | 14 |
| Power-up | 37 | 21 | 19 |
| Battalion | 21 | 21 | 19 |
| Coven | 20 | 20 | 15 |
| Strange new worlds | 19 | 19 | 13 |
| Living weapon | 19 | 19 | 14 |
| Boast | 18 | 18 | 15 |
| Spell mastery | 18 | 18 | 12 |
| Adamant | 18 | 18 | 15 |
| Morbid | 29 | 17 | 15 |
| Descend | 17 | 17 | 11 |
| Metalcraft | 35 | 17 | 14 |
| Hellbent | 22 | 17 | 11 |

(Landfall et constellation sont lus quand le corps est reconnu ; les 77 « Landfall » non lues sont des corps inconnus, non l'étiquette.)

## 5. Architecture : idées d'argentum à reprendre en cours de route

Déjà décrites dans `docs/etudes/moteurs-ouverts.md` ; rappel de celles qui conditionnent les lots ci-dessous :

1. **Pipeline typé** « rassembler → choisir → déplacer » (`GatherCards`, `SelectFromCollection`, `MoveCollection`, `FilterCollection`, `ChooseOnePerCategory`…). Utile pour *discover*, *connive* (pioche puis défausse conditionnelle), *clash*, *explore*, *deux piles*, *vote*. Chez nous : `digPicks`, `chooseDrawn`, `lookSplit` font des cas particuliers.
2. **Emplacements nommés** (`StoreNumber`, `StorePlayer`, `StoreCardName`, `ChoiceSlot`) pour les phrases « ce nombre », « cette créature », « un joueur choisi ».
3. **Événements d'action de mot-clé** (`EmitConnivedEvent`, `EmitDiscoveredEvent`, `EmitExploredEvent`, `EmitScriedEvent`, `EmitSurveiledEvent`, `EmitManifestedDreadEvent`…) : l'action émet un événement que les déclencheurs « chaque fois que vous conniviez / découvrez » écoutent. **À prévoir dans chaque lot d'actions**, sinon les nombreux déclencheurs associés restent non lus.
4. **Remplacements en chaîne et priorité** (`DamageReplacementChain`, `ReplacementPriorityGroup`) : indispensable avant les lots 5 (pose de marqueurs, pioche) et pour l'écart 615.
5. **Mana typé** (`ManaRestriction`, `ManaSpellRider`, `ManaExpiry`) : à étudier pour « dépensez ce mana uniquement… ».

## 6. Proposition de lots de PR

Estimation du gain : « touche » = cartes ayant au moins une phrase non lue couverte par le lot ; « passent en full » = cartes dont toutes les phrases non lues sont couvertes (**borne haute**, ligne reconnue ≠ toutes ses variantes). Les lots se recoupent un peu ; le cumul est donné à part.

| Lot | Effort | PR proposées | Cartes touchées | Passent en full (borne haute) | Cumul full |
|---|---|---|---|---|---|
| Lot 1 — Actions simples | S | 1 PR (ou 2) | 442 | 303 | 303 |
| Lot 2 — Actions récentes avec état | M | 2 PR | 378 | 217 | 519 |
| Lot 3 — Hasard et choix multi-joueurs | M | 1 à 2 PR | 231 | 102 | 620 |
| Lot 4 — Désignations et états de partie | L | 3 PR (donjon + initiative ; Anneau ; jour/nuit + vitesse + radiation + monarque) | 276 | 188 | 811 |
| Lot 5 — Pile et cibles | M | 2 PR | 313 | 179 | 990 |
| Lot 6 — Coûts alternatifs et mots-clés de lancer | M | 3 PR (alternatifs de main ; de cimetière / exil ; coûts additionnels) | 811 | 389 | 1386 |
| Lot 7 — Mots-clés de permanent | S à M | 2 PR | 497 | 259 | 1655 |
| Lot 8 — Transformation et fusion | L | 3 PR (faces doubles + transformer ; meld/reconfigure/saddle/craft/station ; mutate seul) | 728 | 318 | 1974 |
| Lot 9 — Prise de contrôle de joueur et rares | L | fait (PR 273) | 11 | 7 | 1982 |

Au total, les lots 1 à 9 couvrent **3551 cartes touchées dont 1982 passeraient en « full »** (borne haute), soit de 10 750 à ≈ 12 700 cartes gérées (de 32,9 % à ≈ 38,9 %).

### Contenu de chaque lot

**Lot 1 — Actions simples** (S, 1 PR (ou 2))
Enquêter, apprendre, peupler, renforcer, soutenir, adapter, fourrager, endurer, détenir, échanger/fixer la vie, bénédiction de la cité, exiler/renvoyer un sort, compléter amasser et explorer. Chaque action = un motif + un `case` court, sans nouvel état.
Mécaniques : Enquêter (Clue), Apprendre, Peupler, Renforcer, Soutenir, Adapter, Fourrager, Endurer, Détenir, Échanger les totaux de vie, Fixer le total de vie, Bénédiction de la cité (ascend), Exiler un sort de la pile, Renvoyer un sort en main / bibliothèque, Amasser, Explorer.

**Lot 2 — Actions récentes avec état** (M, 2 PR)
Conniver, découvrir, suspecter, collecter des preuves, contempler, camoufler/manifester terreur, incuber, voyager dans le temps ; compléter proliférer et provoquer. Besoin : événements (« a conni », « a découvert »), drapeau « suspecté », marqueur sur le jeton Incubateur.
Mécaniques : Conniver, Découvrir X, Suspecter, Collecter des preuves, Contempler (behold), Manifester / camoufler (cloak) / terreur, Incuber, Voyager dans le temps, Proliférer, Provoquer (goad).

**Lot 3 — Hasard et choix multi-joueurs** (M, 1 à 2 PR)
Voter, pile ou face, dés, affronter, choix secret, deux piles, enchère. Besoin d'un tirage reproductible (graine de la partie) et d'un flux « chaque joueur choisit » dans le protocole (menus, bots, réseau).
Mécaniques : Voter (conseil, dilemme du conseil), Pile ou face, Lancer de dés, Affronter (clash), Choix secret simultané, Séparer en deux piles, Enchère de vie.

**Lot 4 — Désignations et états de partie** (L, 3 PR (donjon + initiative ; Anneau ; jour/nuit + vitesse + radiation + monarque))
État par joueur (donjon, Anneau, vitesse, rad), données des donjons, états globaux (jour/nuit), vue filtrée et interface pour chacun.
Mécaniques : Entrer dans un donjon, Initiative, L'Anneau vous tente, Jour / nuit (daybound, nightbound), Vitesse (start your engines!, max speed), Monarque, Radiation.

**Lot 5 — Pile et cibles** (M, 2 PR)
Changer la cible, contrecarrer une capacité, copier une capacité/« pour chaque autre cible », remplacer une pioche, modificateur de pose de marqueurs (Hardened Scales). Touche `resolveTop`, le moteur de remplacements et la pile : relecture soignée requise (règles 614, 616, 707).
Mécaniques : Changer la cible d'un sort / capacité, Contrecarrer une capacité, Copier un sort / une capacité, Remplacer une pioche, Modificateur de pose de marqueurs.

**Lot 6 — Coûts alternatifs et mots-clés de lancer** (M, 3 PR (alternatifs de main ; de cimetière / exil ; coûts additionnels))
Madness, unearth, bestow, ninjutsu, escape, delve, emerge, dash, blitz, aftermath, splice, plot, prototype, replicate, casualty, offspring… Chacun est un coût ou une zone de lancement alternatifs ; regrouper par mécanisme commun (lancement depuis le cimetière, coût d'objet exilé, copie à la résolution).
Mécaniques : Madness, Unearth, Bestow, Ninjutsu, Escape, Delve, Emerge, Dash, Blitz, Aftermath, Splice, Plot, Prototype, Sneak, Replicate, Casualty, Squad, Offspring, Embalm, Eternalize, Mayhem, Bargain, Miracle, Flashback, Foretell, Buyback, Retrace, Jump-start, Surge, Spectacle, Prowl, Freerunning, Warp, Assist, Transmute, Hideaway.

**Lot 7 — Mots-clés de permanent** (S à M, 2 PR)
Toxic, modular, evolve, devour, renown, vanishing, fading, mentor, riot, unleash, banding, soulbond, sunburst, training, afflict, amplify, rampage… Surtout des déclencheurs et des marqueurs : le gabarit « mot-clé → déclencheur synthétique » existe déjà (voir `parsePermanentAbilities`).
Mécaniques : Toxic, Modular, Evolve, Devour, Renown, Vanishing, Fading, Mentor, Riot, Unleash, Banding, Soulbond, Sunburst, Ravenous, Training, Tribute, Afflict, Amplify, Rampage, Increment, Cumulative upkeep, Champion, Enlist, Dethrone, Battle Cry, Outlast, Graft, Reinforce, Afterlife, Backup, Living weapon, Scavenge.

**Lot 8 — Transformation et fusion** (L, 3 PR (faces doubles + transformer ; meld/reconfigure/saddle/craft/station ; mutate seul))
État de face d'une permanente, `transform`, jour/nuit en dépendance, fusion, muter (pile de cartes fusionnées, règle 725), pièces d'une salle (Room), niveaux de classe, copie « sauf que ».
Mécaniques : Transformer (faces doubles), Fusion (meld), Muter, Reconfigure, Saddle, Craft, Daybound, Station, Level Up, Arriver comme copie (clone), Changer le type / mot du texte, Perdre toutes les capacités / types, Salles (Room), Classes (niveaux).

**Lot 9 — Prise de contrôle de joueur et rares** (fait dans la PR 273 : contrôle du tour, règle 722)
Contrôler le tour d'un autre joueur (Mindslaver) et « finir le tour » : 11 cartes ; coût élevé (vue, réseau, priorité) pour un gain minime. À faire en dernier, ou jamais.
Mécaniques : Contrôler un joueur pendant son tour, Finir le tour.

### Ordre conseillé

1. **Lot 1** d'abord : le meilleur rapport gain / effort (≈ 300 cartes en full), aucun état nouveau, et il fixe le patron « action de mot-clé → événement ».
2. **Lot 2** ensuite (mêmes patrons, plus d'états). **Lots 6 et 7** peuvent avancer en parallèle de 2 et 3 : ils touchent `cast` / `parsePermanentAbilities`, pas la pile.
3. **Lot 4** et **lot 8** sont les gros chantiers (nouveaux états visibles côté client) : à découper en PR de bout en bout (moteur, vue, interface, test) et à valider un à un.
4. **Lot 5** touche les remplacements : à faire après la relecture de l'écart 615 (#231).
5. **Lot 9** : fait (PR 273).

### Contraintes du dépôt à respecter dans chaque PR

- Un fichier de test avec l'Oracle exact de chaque carte ; une ligne mise à jour dans `docs/regles.md` ; une ligne ajoutée à #231 pour toute approximation ; une règle `classifyGap` (et un cas dans `engine-prompt.test.ts`) pour chaque famille nouvelle ; ne pas faire régresser les tests de deck « full ».
- Beaucoup de ces mécaniques ont des **choix du joueur** (conniver, découvrir, voter, deux piles, pile ou face) : le moteur doit demander, jamais choisir à sa place (exigence du user).
- Plusieurs PR ouvertes d'un coup : comme la branche de push est unique par fil, publier un lot à la fois (voir la mémoire du projet sur le workflow en lots).

## 7. Annexes

- Données de cette étude (reproductibles) : `/mnt/project-files/etudes/argentum-ecarts-donnees.json` (une ligne par mécanique : motif, cartes, lignes non lues, seules).
- Fichiers argentum utiles pour s'inspirer (lecture seule, MIT) : `scripting/effects/LibraryEffects.kt` (cascade, découvrir), `ConniveEffect.kt`, `VoteEffect.kt`, `PipelineEffects.kt`, `scripting/dungeons/Dungeons.kt`, `rules-engine/mechanics/{dungeon,initiative,daynight,speed,monarch}/`, `docs/architecture-principles.md`, `docs/continuous-effect-dependency-system.md`.

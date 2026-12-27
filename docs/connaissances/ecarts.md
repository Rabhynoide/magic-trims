# Écarts aux règles officielles : synthèse par famille

**Point d'entrée pour traiter les écarts.** Un fil prend **une famille entière** ici, sans relire #231 ni tout `docs/regles.md`. État au 2026-12-11 : **73 entrées ouvertes** (famille 4 recomptée le 24/12 : 25 → 13) (une entrée = une ligne ci-dessous, certaines regroupent plusieurs cartes ; dans #231 : 51 cases ouvertes, 57 cochées, la liste de #231 étant plus fine par PR d'origine). Depuis le 06/12 sont comblés : transformation retardée (592), pactes (598), rachat « Sacrifice a land » (603), émeute / déchaînement, vitesse maximale et mutation (601, 607), Fusion et Station (595), départ d'un joueur (590), copies de sorts et de capacités (623, 625). #231 et `regles.md` ne répètent plus le détail : ils pointent ici.

**Tenue à jour (obligatoire)** : un nouvel écart s'ajoute ici (une ligne dans sa famille : carte ou mécanique, règle, actuel → attendu, PR d'origine) et la case est cochée dans #231 en un lien. Un écart comblé : le retirer d'ici, cocher #231, mettre à jour la ligne de `regles.md`, ajuster les chiffres de la table ci-dessous.

Gravité : **G** = peut fausser une partie réelle ; **d** = détail (cas rare ou même résultat). Coût : S ≈ une PR courte (< 1 fil), M ≈ un fil, L ≈ plusieurs fils. « Cartes » = cartes citées dans les écarts (ordre de grandeur : la plupart sont des cas isolés, jamais plus de quelques cartes par ligne, sauf mention).

| # | Famille | Écarts | Gravité | Coût | Priorité |
|---|---|---|---|---|---|
| 1 | Remplacements, prévention, redirections, dernière information | 4 | G | L | 1 |
| 2 | Choix et cibles faits au mauvais moment | 5 | d | S | 4 |
| 3 | Mots-clés et coûts alternatifs partiels | 9 | d | L | 3 |
| 4 | Déclencheurs retardés, conditions « si », marqueurs | 12 | G/d | M | 2 |
| 5 | Multijoueur : joueur parti, équipes, contrôle du tour | 5 | d | M | 4 |
| 6 | Mécaniques à moitié lues (Anneau, hors de la partie, relance…) | 6 | d | M | 4 |
| 7 | Mana, coûts, réserve | 9 | d | S | 4 |
| 8 | Interface et face cachée | 4 | d | S | 5 |
| 9 | Divers (cartes isolées) | 20 | d | S | 5 |

Ordre conseillé : 1, puis 2 et 4 (même mécanisme : moment de la résolution), puis 3 par morceaux, le reste à la demande. Aucune de ces familles ne bloque un deck « full ».

---

## 1. Remplacements, prévention, redirections, dernière information (G, L)
Cause commune : les remplacements 614/615 sont appliqués par motifs directs, sans l'étape de choix 616.1. Dernière information connue de la source d'une capacité (608.2h, 113.7a) : brique `CardInstance.lastKnown` / `StackAbility.sourceMoves` / `sourceLastKnown` (PR 378), à réutiliser. Piste : étude `docs/etudes/moteurs-ouverts.md` (couches de remplacement façon Forge). Lire `regles.md` sections « Remplacement, prévention, couches ».
- 615 prévention, formes non lues (les statiques générales « If … would deal damage to …, prevent … » avec leur suite, « of the chosen color », « When damage is prevented this way », Serra's Hymn, Spirit of Resistance : lues, PR 927) : Pollen Remedy kické (« prevent the next 6 damage this way instead », nombre d'emplacements qui dépend du kicker), Magma Pummeler (« When one or more counters are removed this way »), Immortal Coil (cartes à exiler au choix), Battletide Alchemist (« you may prevent X of that damage »), Judgment of Alexander, « Any player may activate » (Glittering Lion, Samite Sanctuary), paiement pendant le remplacement (Heroism, Rhystic Circle). d, S. Autres formes de la famille lues par la PR 949.
- 615.7 bouclier « the next N damage » touché par plusieurs sources en même temps : il s'applique dans l'ordre où le moteur inflige les blessures → le joueur devrait choisir quelles blessures il prévient. d, M.
- 614.6 / 603.10 remplacement porté par une créature qui quitte le champ de bataille en même temps que l'objet remplacé (Valgavoth, Terror Eater et The Darkness Crystal sous une destruction de masse) : les départs sont traités l'un après l'autre, le remplacement ne s'applique pas toujours aux autres créatures détruites en même temps (attendu : il s'applique à tout l'événement) (PR 801).
- 613.1c New Blood : types proposés = ceux des cartes de la partie (la règle permet tout type de créature ; un type absent ne change rien aujourd'hui) (PR 208).

## 2. Choix et cibles faits au mauvais moment (d, S)
Cause commune : choix du joueur pris au début de la résolution ou à la mise sur la pile alors que la règle le place plus tard (ou l'inverse). Souvent même résultat ; faux seulement si l'état change entre-temps. Code : `spell-exec/`, `reducer.ts` (`resolveTop`, `startCardChoice`).
Faits (PR 930) : `CardInstance.pause` interrompt la résolution avant chaque choix (Field of Ruin, Formidable Speaker, Augusta, Ugin −10, Your Mistake Is My Triumph, surveillance et regard au milieu d'un texte), déclencheurs et actions d'état après la résolution (Rishkar's Expertise), Power Without Equal, Calamity (608.2i). Vérifiés, conformes : Armix (603.12), « any number of target » des capacités activées (115.1), 707.10c, Wyll's Reversal, Radiant Performer (707.10d : cibles vues depuis l'original).
- 603.12 « When you do » : coûts « one or more », mana + autre chose non lus (PR 260, 679).
- Résolution qui revient en arrière (relancer un dé 706.3c, « repeat this process ») : pas d'interruption, ses choix se font encore au début ; un regard au milieu d'un tel texte reste non lu.
- 707.10d Radiant Performer : l'ordre des copies sur la pile n'est pas demandé à leur contrôleur (même résultat le plus souvent).
- 800.4g Torment of Hailfire : le joueur interrogé abandonne pendant son choix : un autre joueur est interrogé à sa place (sans effet), au lieu de passer au suivant.
- 701.25 Eye of Duskmantle (jouer depuis le cimetière les cartes surveillées ce tour) non gérée.

## 3. Mots-clés et coûts alternatifs partiels (d, L)
Cause commune : seuls certains coûts sont lus pour les mots-clés à coût. Lire la ligne du mot-clé dans `regles.md` section « Mots-clés ». Un mot-clé = un motif (`moteur-motif`). Comblés (moteur 214) : mots-clés déclenchés donnés par un effet (persist, undying, prowess, exalted, flanking, melee, battle cry, toxic N, afterlife N…), coûts de mue (renvoyer, sacrifier, défausser une carte d'un type, révéler), révélation des cartes face cachée en fin de partie, rachat sans mana, éternisation avec défausse, aide, imminence, selle, rétrospective donnée en plus de l'imprimée.
- 700.2 Inscriptions kickées (« choose any number instead ») : au moins un mode reste obligatoire ; choisir zéro mode devrait être permis (lot kicker 2).
- 601.2d « divided … among any number of target …, where X is Q [as you cast] » (Ureni, Undergrowth, Seers de blessures) : le nombre maximal de cibles est fixé au ciblage, mais la quantité Q est relue à la résolution au lieu d'être figée au lancement (lot « any number of » 2, PR 957).
- 702.33 kicker, effets encore non lus (54 cartes au 24/12, souvent à cause d'une autre ligne) : « if its mana value is N or less » au sort (Overload, Prohibit), « choose another target for each time » (Comet Storm, Strength of the Tajuru), « choose both instead » d'un déclencheur au lancement (Depth Defiler), « As ~ enters … mill » (Monstrous War-Leech, Urborg Lhurgoyf), Dralnu's Pet, Pollen Remedy.
- 702.52 Dredge (lot mots-clés 1) : la question « dredge ? » se pose à chaque pioche tant qu'une carte à Dredge N est au cimetière avec assez de cartes en bibliothèque (réponse par défaut des bots : piocher normalement, ils ne dredgent jamais).
- 702.39 Provoke (lot mots-clés 1) : le « you may » est le choix de la cible (cible facultative, comme Fighter Class) ; la créature provoquée est dégagée puis doit bloquer si elle le peut ce combat.
- 702.72 Champion (lot mots-clés 1) : le champion et la carte exilée sont liés par `exiledWith` ; le bot ne choisit jamais d'exiler (il sacrifie le champion).
- Firebending X (4 cartes : X = force, nombre de créatures, marqueurs d'expérience) non lu ; Firebending N lu (mana rouge gardé jusqu'à la fin du combat, `PlayerState.manaCombat`).
- 702.33 kicker : « Spend only colored mana on X » (Emblazoned Golem) : le paiement ne sait pas imposer des couleurs différentes pour X.
- 702.34 rétrospective donnée : l'appli ne propose qu'un des deux coûts quand ils sont identiques (même résultat).
- 702.37 morph : « turn face down » et les hausses de coût de mue (Exiled Doomsayer, Backslide) non lus.
- 118.9 coût alternatif composé en cartes (Gush, Sunscour, Snag, Fireblast…, PR 977) : le bot ne les propose pas (aucun choix de cartes à payer) ; Security Rhox (« Spend only mana produced by Treasures to cast it this way ») reste non lu.
- 702.160 prototype : combiné seulement avec « sans payer son coût », pas avec un autre coût alternatif (PR 265).
- 702.119 émergence : refusée si le sort demande déjà un sacrifice en coût supplémentaire.
- 702.132 aide : proposée avant le lancer et valable pour le tour, au lieu d'être décidée pendant le lancer.
- 702.94 miracle : carte révélable jusqu'à la prochaine action, pas seulement à l'instant de la pioche.
- 701.27f Transformer : capacité retardée comptée depuis sa mise sur la pile, pas depuis sa création (PR 592) ; carte transformable reconnue par sa face arrière sans coût (pas de `layout` Scryfall dans `CardData`).
- 702 mot-clé non déclenché donné par un effet et non lu (ex. storm, cascade « they gain cascade ») ; « Flying, persist » sur une seule ligne non lue (aucune carte aujourd'hui). Berserk : combat supplémentaire après la 2e phase principale non pris en compte ; créature qui quitte puis revient attaquant le même tour pourrait être détruite.

## 4. Déclencheurs retardés, conditions « si », marqueurs (G/d, M)
Piste d'architecture : étude retardés dans `moteurs-ouverts.md` (`{condition, effets, durée, unique|répété, propriétaire}`).
Faits (PR 928) : objets désignés par l'effet précédent (« dealt damage this way », « that fought this way »), Reincarnation, copies « until your next turn », « si » en tête du corps vérifié au déclenchement et à la résolution, dernière information connue, marqueurs d'arrivée et de coût, blessures ou marqueurs successifs d'une même résolution, force « * » d'un sort.
- 603.7 objets hors jetons / exil : cartes remises en jeu depuis le cimetière par l'effet précédent ; « until your next turn » sur des déclencheurs liés à des objets autres que ciblés ou incités (Kardur).
- 509.1b Rikku, Asura Seer : « can't be blocked by creatures your opponents control » lu « ne peut pas être bloquée » (même résultat tant que seuls des adversaires bloquent ; différent seulement avec un coéquipier attaqué) (PR 787).
- Amped Raptor : « if you cast it from your hand » lu dans l'historique du tour (cas quasi impossible) (PR 372).
- « {E} you've paid or lost this turn » : seule l'énergie payée comptée (aucun effet du moteur n'en fait perdre) (PR 372).
- Notion Thief : pioche déjà volée non revolée par le même voleur (garde-fou) (PR 263).
- 701.19 Opposition Agent : seules les recherches des effets « search » et `topSearch` (PR 917) sont détournées, pas les recherches particulières de `spell-exec/bibliotheque.ts` (PR 215).
- Zimone's Hypothesis : impair ou pair choisi avec le marqueur, avant la résolution (même résultat) (PR 377).
- Ingenious Prodigy : « If you do » après le retrait facultatif d'un marqueur repose sur la condition revérifiée (PR 377).
- 722 préparé : la copie du sort réutilise l'identifiant de la carte (face 1) au lieu d'un objet propre (PR 377).

- 603.4 / 608.2 « sacrifice it unless {G} was spent to cast it » (Plaxmanta, famille des Gustcloak) : la condition de mana dépensé est testée au déclenchement, non à la résolution (même résultat, la mana dépensée ne change pas) (PR 920).
- 701.20 / 603.7 « put up to X +1/+1 counters on ~ » (Clockwork Steed, famille des Horloges) : choix réel du joueur (`askReplacementChoice`), le bot prend le maximum ; la limite « can't cause the total number of counters to be greater than N » est lue (PR 920).
- 603.7 « its controller » en corps de déclencheur lu comme le joueur de l'événement (Poisonbelly Ogre, Corrupted Roots) ; « look at target opponent's hand » n'est visible que du lanceur, affichage non vérifié à l'écran (PR 920).

## 5. Multijoueur : joueur parti, équipes, contrôle du tour (d, M)
- 805.9 tour partagé : « the active player » d'une capacité d'étape déclenchée une seule fois = le premier joueur de l'équipe active encore en jeu ; attendu : au choix du contrôleur de la capacité (PR 904).
- 722 contrôle du tour (Mindslaver, Worst Fears, Sorin Markov, Emrakul) : bibliothèque du joueur contrôlé non visible, actions manuelles du contrôlé refusées, décision non « attendue » non transmise ; non essayé en appli réelle (PR 273, 276).
- 800.4 / 801 portée d'influence : voir `regles.md`.

- 704.6e / 904.8 Archenemy (PR 892) : une machination non « Ongoing » attend seulement son « When you set this scheme in motion » avant de retourner sous la pioche (pas un déclencheur en attente d'une autre machination) ; seules certaines sortes de statiques jouent depuis la zone de commandement (les autres laissent la machination « partielle »).

## 6. Mécaniques à moitié lues (d, M)
- 400.11 / 903.11 Karn, the Great Creator −2 : seulement la carte d'artefact en exil, rien hors de la partie (pas de réserve) (PR 725).
- 727 Karn Liberated −14 (relance de partie) : instances recréées, PV/main/mulligan refaits ; non traités : sous-parties (725), initiative, plan de jeu (PR en cours, fil Prismatic Bridge simples).
- 701.48 apprendre : aucune Leçon hors de la partie. 701.23 affrontement : seuls pioche et meule écrits avant sont appliqués avant la révélation.
- Psychic Paper : nom choisi en texte libre, attendu un nom de carte réel (PR 368).
- 113.6 Jocasta / Deathmist Raptor : voir `regles.md`.

## 7. Mana, coûts, réserve (d, S)
- 106.6 Brotherhood Headquarters : le mana réservé paie les sorts d'Assassin, pas « a spell that has freerunning » ni les capacités des Assassins (PR 992).
- Réductions de coût filtrées, lot 1 (PR 972) : « Spells you cast that target … » (Killian, Esior) ne regarde que les cibles sur le champ de bataille (pas un sort sur la pile) ; « ~ costs {R} more » (hausse colorée du sort lui-même) pas lue ; « the next spell » : la réduction est retirée au lancer du premier sort qui correspond, même s'il est ensuite contrecarré (conforme).
- Opal Palace, Study Hall : « scry X » de Study Hall mis directement sur la pile (PR 377).
- Channel : payer 1 PV pour {C} seulement par le bouton de la réserve, jamais pendant le paiement automatique (PR 377).
- 106.12 mana réservé (Immortus) : réserve distincte de l'ordinaire, interface non essayée (PR 218).
- Paradigme / power-up : absents des CR d'avril 2025, implémentés d'après le texte de rappel ; paradigme limité aux sorts sans cible ; {3} de Malevolent Hermit payé automatiquement (PR 226).
- 118 coûts « pay {E} » : voir famille 2.
- Hierophant Bio-Titan : le retrait de marqueurs pour réduire le coût n'est qu'une action (`counterCost`), sans choix dans l'interface ni par le bot.
- 601.2h choix du mana dépensé (`choix-mana.ts`, PR 939) : {W/P} et {2/W} gardent le paiement automatique (la couleur si elle est là, sinon les PV ou deux génériques) ; un hybride peut manquer une répartition rare ; au-delà de 1 000 répartitions, paiement automatique sans question.
- 601.2h source du mana dépensé (Trésor, artefact, créature, Désert, Caverne ; PR 953) : quand la réserve contient du mana de plusieurs sources, le moteur compte comme dépensé en priorité celui qui fait compter la condition (le choix du joueur n'a pas de question pour la source) ; Rain of Riches, Vazi et Devour Intellect restent non lus.
- Transcendent Archaic, Uncover the Moon-Letters (« you may draw X cards … If you draw one or more cards this way, discard two cards ») : la défausse a lieu même si X vaut 0 (attendu : aucune défausse si aucune carte n'est piochée) ; Converge compte 0 couleur si seul du mana incolore est dépensé (PR du lot Converge).
- Carpet of Flowers (« if you haven't added mana with this ability this turn ») : la mémoire est par carte (`manaAddedTurn`), pas par capacité ; sans effet pour cette carte, qui n'a qu'une capacité (fil Azusa, cartes simples).
- Doubling Cube (701.10f, PR 950) : seul le mana ordinaire de la réserve est doublé ; le mana à usage restreint (Primal Beyond…) et le mana de source neige ne le sont pas (attendu : même restriction sur le mana ajouté).
- Draugr Necromancer (PR 771) : avec deux Draugr de joueurs différents, la première permission posée sur une carte exilée l'emporte (au lieu de laisser chacun la lancer).

## 8. Interface et face cachée (d, S)
- 708 face cachée : pas de zoom au survol d'une créature adverse face cachée (PR 230).
- 708 face cachée : Yedora annonce au journal le nom de la carte remise face cachée (elle était déjà publique au cimetière) (PR 423).
- 510.2 Khârn : changement de contrôle aux actions d'état suivant les blessures, pas à la prévention (PR 225).
- 106 / 401 : voir `regles.md` pour les affichages liés.

## 9. Divers (cartes isolées, d, S)
- 702.19b deux piétineurs bloqués par la même créature : la règle vérifie la répartition des deux ensemble ; ici le joueur les répartit l'un après l'autre, le second compte les blessures déjà attribuées par le premier. Le total infligé au joueur est le même, mais on ne peut pas compter sur un attaquant pas encore réparti (PR 997).
- 205.3m type de créature choisi pendant la partie (`choixType`, PR 948) : la liste ne propose que les types présents dans la partie, alors que la règle permet n'importe quel type ; un type absent ne changerait presque jamais rien.
- 613.1d « creature cards you own that aren't on the battlefield » (Conspiracy, Arcane Adaptation, Leyline of Transformation, Rukarumel, Maskwood Nexus ; Biotransference, Encroaching Mycosynth, Roshan, PR 1010) : les créatures en jeu et les sorts lancés ont le type, pas les cartes en main, bibliothèque, cimetière ou exil (PR 948).
- 613.1f capacité statique donnée entre guillemets par un effet ponctuel : appliquée au combat, aux défaites et aux remplacements, mais pas si elle agit elle-même dans les couches (un seigneur donné à une créature) ; aucune carte « full » connue dans ce cas (PR 1012).
- 613.1d Wickerwing Effigy (« Whenever you cast a creature spell …, it becomes a black Bird ») : le permanent arrive déjà changé, mais le sort garde ses types et couleurs d'origine tant qu'il est sur la pile (PR 1010).
- 608.2d sort qui commence par « Choose a creature type » (Distant Melody, Kindred Summons) : le type est choisi en lançant le sort, au lieu de sa résolution (antérieur à la PR 948).
- 608.2h Mana Echoes : si la créature arrivée a quitté le jeu avant la résolution et n'existe plus (jeton), le décompte vaut 0 au lieu de ses derniers types connus (PR 948).
- Holy Frazzle-Cannon : équipée sur la créature d'un adversaire, elle ne touche que vos créatures du même type (PR 948).
- 603.2c Ob Nixilis, Captive Kingpin : « one or more opponents each lose exactly 1 life » ne déclenche qu'une fois par passage de déclencheurs ; deux pertes de 1 PV du même adversaire dans des passages distincts déclenchent deux fois, et des pertes simultanées de plusieurs adversaires une seule fois (PR du deck Nekusar, cartes simples).
- 701.66b Terrapliage : l'événement « whenever a player earthbends » n'est pas émis (aucune carte du deck Toph ne le lit) ; la capacité retardée de retour de 701.66a est lue (PR du deck Toph, cartes simples).
- 510.3 / 117.3 étape des blessures de combat : après les dernières blessures, les adversaires du joueur actif n'ont pas d'arrêt possible (seulement entre les deux étapes de l'initiative, avec l'arrêt « Bloqueurs », ou si une capacité se déclenche) ; même limite que 117.4 (`regles/priorite-et-pile.md`) pour la fin du combat et les phases principales (PR 935).
- Gideon Jura +2 : une créature qui ne peut attaquer Gideon qu'en payant une taxe n'est pas obligée d'attaquer (508.1d, conforme) ; « l'attaque la plus obligée » est contrôlée seulement avec « une seule créature peut attaquer » (#570), pas quand Gideon et une provocation se disputent la même créature sans cette limite (PR 375).
- 611.2c restriction de combat donnée à un groupe pour le tour (Dread Charge, Predatory Rampage, Incite War, Legion Loyalist ; `grantAll`, comme les effets « creatures can't block this turn » déjà lus) : seules les créatures présentes à la résolution la reçoivent → une restriction qui ne change pas les caractéristiques touche aussi celles qui arrivent ensuite, sauf quand la phrase donne aussi une capacité (PR 1008).
- 701.23i recherches de chaque joueur (`topSearch`, « each player may search ») : posées l'une après l'autre dans l'ordre APNAP, chacun choisit avant que le suivant regarde → les bibliothèques se regardent en même temps, puis chacun choisit dans l'ordre (PR 917).
- Les autres cas isolés sont rattachés à leur famille ci-dessus. Les mots-clés non lus (prowess, flashback…) relèvent des issues `effet`, pas de ce fichier.
- Deck Hail, Caesar (PR 480) : V.A.T.S., l'endurance égale des cibles n'est vérifiée qu'au choix des cibles  ; Mr. House, seul le mana des Trésors engagés pendant le paiement de l'activation compte (pas un mana de Trésor déjà en réserve).
- Deck Child of Alara (PR 462) : Animate Dead / Necromancy, « loses "enchant creature card in a graveyard" and gains "enchant creature put onto the battlefield with this Aura" » est un lien vers la créature ramenée (`CardInstance.reanimated`), pas un vrai changement du texte de l'Aura (303.4, 613.1c).
- Deck Blast from the Past (PR 429) : The Second Doctor, l'interdiction d'attaquer dure jusqu'au prochain tour du contrôleur au lieu du prochain tour de chaque adversaire qui a pioché ; lecture anticipée donnée (Barbara Wright) : chapitre choisi au lancement au lieu de l'arrivée (714.3b) ; The Curse of Fenric : nouveau nom appliqué avec la couche 3 ; The Fourth Doctor : l'appli ne propose la carte du dessus que si le joueur la voit déjà (aucune action « jouer à l'aveugle »).
- Deck Delina (PR 409) : Shatterskull Smashing « twice X » répartit les blessures doublées par paquets de 2 (107.1b) ; Aspiring Champion : « If you do » après l'auto-sacrifice est approché si la créature a déjà quitté le champ ; hideaway : jouer la carte cachée exige le joueur actif avec une action de terrain libre ; Port Razer s'appuie sur l'identifiant du défenseur.
- Fins de familles (PR 529) : Watcher of Hours, « Whenever you remove a time counter from this card while it's exiled » se déclenche pour tout marqueur de temps retiré en exil, même par l'effet d'un adversaire (en pratique, seul son propriétaire en retire, 702.62a) ; Enhanced Surveillance, les deux cartes en plus sont toujours regardées (le « may » n'est pas proposé ; on peut les remettre dessus dans le même ordre, sans effet sur la partie).

- Ashling, the Limitless (moteur 60) : « if {X}{X} was spent to cast it » n'est vérifié qu'à la mise sur la pile du déclencheur (603.4 demande aussi la vérification à la résolution) ; Muldrotha : le type consommé est choisi au moment de jouer la carte (601.2) ; interface « behold » non testée dans l'appli.
- Pantlaza, cartes simples (moteur 62) : Belligerent Yearling lit la force du Dinosaure arrivé à la résolution (sans dernière information s'il est parti) .
- Mutant Menace, cartes simples (moteur 81) : Strong, le remplacement ne couvre que la perte de PV de la radiation (pas de choix d'ordre 616.1 avec un autre remplacement de PV) ; Jason Bright compare à la force imprimée (une force `*` n'est pas comparée) ; Harold and Bob, la restriction « enchant Forest you control » n'est vérifiée qu'à l'arrivée ; Mariposa Military Base, le choix « engagé + radiation » passe par le bouton de `playLand` (`untap: true`) ; Young Deathclaws, le menu de l'appli ne liste pas encore la récupération gagnée d'une carte du cimetière ; Raul ne joue pas les terrains meulés (« cast a spell »).
- Grand Larceny, cartes simples (moteur 84) : chiffrement (Arcane Heist, 702.99), un déclencheur par créature porteuse et non un par carte encodée ; Void Attendant ne propose que les cartes exilées face visible ; `whoOf("owner")` lit désormais le propriétaire de la carte de l'événement avant celui de la source.
- 608.2d Selective Obliteration, « each player chooses a color » (`chooseColorExileOthers`, PR 759) : les choix de couleur se font dans l'ordre du tour au lieu d'être simultanés et secrets les uns pour les autres ; l'exil est ensuite séquentiel.
- Deck Baldin, cartes délicates (moteur 135) : Continue? et Marshal's Anthem (`graveyardCards` vers le champ de bataille), les cartes reviennent l'une après l'autre au lieu de simultanément (603.6a : une capacité « whenever another creature enters » de la première voit les suivantes, pas l'inverse).
- Deck Rograkh & Ardenn, cartes simples (moteur 112, PR 789) : Sunforger, la carte trouvée reste dans la bibliothèque et se lance après le mélange (si elle n'est pas lancée, elle y reste, déjà mélangée) ; Akiri / Brass Squire, une Aura « Enchant player » n'est attachée à un joueur que par Ardenn (pas de ciblage d'Aura par joueur ailleurs).
- Emblèmes (cardSupport) : le texte entre guillemets d'un « You get an emblem with "…" » n'est pas vérifié par `cardSupport` (un emblème illisible laisse la carte « full » : Tezzeret, Liliana the Last Hope, Wrenn and Six, Elspeth Knight-Errant…) ; attendu : carte partielle si une capacité de l'emblème n'est pas lue. Essayé : vérifier le texte avec `cardSupport` d'un type « Emblem » donne 18 cartes Commander full → partielles à trier une à une (certains seigneurs d'emblème fonctionnent par les couches) ; à traiter à part, mesure sans baisse impossible tant que ce tri n'est pas fait (PR de la mise à jour du Prompt moteur).
- Cimetière d'un autre joueur, lot 2 (moteur 238) : Misinformation, « in any order » n'est pas proposé au propriétaire (les cartes passent dans l'ordre des cibles, 401.4) ; « put two cards … from exile into their owners' graveyards » (Ulamog's Nullifier) est tout ou rien ; Grafdigger's Cage et consorts n'interdisent pas d'activer les capacités des cartes d'un cimetière (Ashes of the Abhorrent non lue) ; « If you do » après un exil ne revérifie que le fait qu'une carte a bougé.
- « Exiled / discarded / sacrificed this way » (moteur 244, PR 962) : Specter of Mortality, « you may exile one or more creature cards » est lu comme « any number » (zéro carte est permis, la capacité réflexe « when you do » est alors posée avec X = 0 : sans effet visible) ; Mind Maggots, Indominus Rex : seules les cartes du type demandé sont proposées (`discardChoose.onlyType`).

## Undead Unleashed (cartes simples)

- Gorex, Prowling Geistcatcher (400.7) : le lien « exilée avec » repose sur l'instance de la source, non réinitialisé au changement de zone (même approximation que `beholdExile`). PR 793.
- Stitcher Geralf (608.2) : la puissance totale des cartes exilées utilise la puissance imprimée. PR 793.
- Aetherspouts (401.4) : l'ordre des cartes est demandé carte par carte. PR 793.
- Deck Toph, cartes délicates (moteur 123, PR 805) : Gogo, Mysterious Mime, « If you do » n'est pas revérifié si Gogo a quitté le champ de bataille avant la résolution (la copie n'a pas lieu mais l'autre créature reçoit quand même +2/+0, la célérité et l'obligation d'attaquer).
- Deck Baldin, cartes simples (moteur 136) : Baldin, « up to one hundred target creatures » est lu « any number of target creatures » (équivalent sauf plus de cent créatures) ; Herald of Eternal Dawn, « your opponents can't win the game » ne joue que contre un effet qui désigne un gagnant ; Grand Abolisher, le paiement automatique d'un coût avec le mana d'un artefact ou d'une créature n'est pas refusé pendant ton tour ; Assemble the Players, une force imprimée « * » n'est jamais acceptée ; l'évaluation du bot compte encore la force, pas l'endurance, pour les blessures de combat.
- Deck Blech, cartes simples (moteur 145) : Pest Rescuer, « if you don't control a Pest creature token » est vérifié à la résolution seulement (pas aussi au déclenchement, 603.4) ; Mirkwood Bats, « you create a token » = un jeton arrive sous ton contrôle (un jeton créé par toi mais contrôlé par un autre ne compte pas) ; Immoral Bargain, le bot ne lance pas le sort (il ne choisit pas X d'un coût supplémentaire).
- Deck Rin and Seri, cartes simples (moteur 147) : Maskwood Nexus, « creature cards you own that aren't on the battlefield » : seuls les sorts de créature lancés (pile) et les créatures du champ de bataille sont de tous les types ; les cartes de main, de bibliothèque, de cimetière et d'exil gardent leurs types imprimés (205.3m, 702.73). Kaheera, Compagnon (702.139a) : non joué depuis l'extérieur de la partie.
- Deck Kaalia of the Vast, cartes simples (moteur 153, PR 842) : Master of Cruelties, « assigns no combat damage this combat » est lu « jusqu'à la fin du tour » (une seconde phase de combat du même tour n'assigne rien non plus) ; Firemane Angel, « if ~ is in your graveyard or on the battlefield » (603.4) n'est pas revérifié à la résolution.
- « any number of », lot 4 (moteur 251, PR 974) : Slaughter Games, Memoricide, Lost Legacy, Infinite Obliteration, Stain the Mind, Necromentia (701.23) : le nom se choisit dans la liste des cartes de la partie, pas parmi toutes les cartes de Magic ; nommer une carte absente de la partie n'exilerait rien de toute façon, seul le choix est restreint. Orca, Living Inferno : les créatures visées infligent leurs blessures à la source en un seul événement, mais leur force est lue à la résolution (pas figée au lancement).
- Coûts supplémentaires facultatifs (PR du lot, moteur 260) : « or controlled a Dragon as you cast this spell » compte même si le coût n'est pas payé (voulu, 601.2b) ; le bot ne paie jamais un coût supplémentaire facultatif ; pour un coût « any number » (série des March), il paie avec une carte au plus.
- Maîtrise de l'eau, flétrir, preuves en coût (PR 1007, moteur 263) : pendant une résolution (garde, « you may waterbend »), les permanents à engager se choisissent un par un avant le paiement, et les capacités de mana ne s'activent pas à ce moment-là (605.3a : payées automatiquement) ; le bot engage le moins utile et exile le moins de cartes possible, sans chercher mieux.
- Deck Kambal (moteur 270) : World Queller ne propose que les types de permanent ; le bot ne sacrifie jamais pour Damping Engine et choisit le nom de Nevermore / Phyrexian Revoker par défaut (commandant adverse, sinon permanent non-terrain adverse) ; Portcullis « two or more other creatures » est lue comme « trois créatures ou plus » (équivalent) ; « search … two cards » cherche « jusqu'à » deux ; la révélation de Chancellor of the Annex est acceptée par défaut en simulation ; Karmic Justice ne voit que les destructions passant par `destroy()` (sorts et capacités). PR du lot.
- Deck Sephiroth (moteur 271) : seules les capacités ∞ déclenchées sont lues (The Soul Stone) et « Harness » ne vise que la source elle-même ; le texte de l'emblème Super Nova n'est pas validé à la lecture ; les jetons « créés avec cet enchantement » (Tombstone Stairwell) sont liés par l'identifiant de la source ; les bots ne se servent pas du dessus de la bibliothèque de Gwenom et sacrifient par défaut pour Braids. PR du lot.
- Deck Witherbloom (moteur 272) : « Destroy all … you don't control and all … you don't control » (In Garruk's Wake) détruit un groupe puis l'autre dans la même résolution, pas strictement ensemble ; le bot prend la première carte de chaque cimetière pour Breach the Multiverse. PR du lot.
- Deck Giada, Font of Hope (moteur 273) : Angel of Jubilation interdit PV et sacrifices de créatures seulement pour lancer et activer (le bot ne le sait pas et se fait refuser l'action) ; Halo Fountain n'est pas activée par le bot ; Sanctuary Warden : le bot accepte toujours de retirer un marqueur (il peut retirer un bouclier). PR du lot.
- Deck Sephiroth, 2e liste (moteur 274) : Plague of Vermin propose 0 à 40 PV par choix (plafond d'interface) et le bot ne paie jamais de PV ; le déclencheur « seven or more Thrulls » d'Endrek Sahr est un déclencheur d'état lu comme celui de Merchant Ship. PR du lot.
- Deck Atraxa, Planeswalker (moteur 275) : Compléaté / symboles phyrexiens, les PV ne sont payés que faute de mana de la couleur (le joueur ne peut pas choisir de payer des PV, 107.4f) ; Vraska −2 garde les sous-types non créature du permanent (205.3d) ; Urza's Sylex, les six terrains se choisissent à tour de rôle et non en secret ; Kasmina ne donne que les lignes de loyauté imprimées. PR du lot.
- Deck Kaalia of the Vast V2 (moteur 276) : Offrande (702.48) : un symbole hybride ou phyrexien du permanent sacrifié compte pour {1} générique (au lieu du choix du joueur), le bot ne l'utilise pas ; protection d'un joueur contre une couleur (Faith's Shield) : ciblage et blessures seulement ; Rakdos : le joueur ciblé choisit à la résolution, sans question « combien » avant de sacrifier ; Terror of the Peaks : les PV en plus se paient sans choix (le sort est refusé s'ils manquent). PR du lot.

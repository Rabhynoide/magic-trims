# Écarts aux règles officielles : synthèse par famille

**Point d'entrée pour traiter les écarts.** Un fil prend **une famille entière** ici, sans relire #231 ni tout `docs/regles.md`. État au 2026-12-11 : **78 entrées ouvertes** (une entrée = une ligne ci-dessous, certaines regroupent plusieurs cartes ; dans #231 : 51 cases ouvertes, 57 cochées, la liste de #231 étant plus fine par PR d'origine). Depuis le 06/12 sont comblés : transformation retardée (592), pactes (598), rachat « Sacrifice a land » (603), émeute / déchaînement, vitesse maximale et mutation (601, 607), Fusion et Station (595), départ d'un joueur (590), copies de sorts et de capacités (623, 625). #231 et `regles.md` ne répètent plus le détail : ils pointent ici.

**Tenue à jour (obligatoire)** : un nouvel écart s'ajoute ici (une ligne dans sa famille : carte ou mécanique, règle, actuel → attendu, PR d'origine) et la case est cochée dans #231 en un lien. Un écart comblé : le retirer d'ici, cocher #231, mettre à jour la ligne de `regles.md`, ajuster les chiffres de la table ci-dessous.

Gravité : **G** = peut fausser une partie réelle ; **d** = détail (cas rare ou même résultat). Coût : S ≈ une PR courte (< 1 fil), M ≈ un fil, L ≈ plusieurs fils. « Cartes » = cartes citées dans les écarts (ordre de grandeur : la plupart sont des cas isolés, jamais plus de quelques cartes par ligne, sauf mention).

| # | Famille | Écarts | Gravité | Coût | Priorité |
|---|---|---|---|---|---|
| 1 | Remplacements, prévention, redirections, dernière information | 3 | G | L | 1 |
| 2 | Choix et cibles faits au mauvais moment | 12 | G/d | M | 2 |
| 3 | Mots-clés et coûts alternatifs partiels | 11 | d (G pour kicker, morph) | L | 3 |
| 4 | Déclencheurs retardés, conditions « si », marqueurs | 11 | G/d | M | 2 |
| 5 | Multijoueur : joueur parti, équipes, contrôle du tour | 4 | d | M | 4 |
| 6 | Mécaniques à moitié lues (vote, Anneau, donjons, Salles…) | 11 | d | M | 4 |
| 7 | Mana, coûts, réserve | 6 | d | S | 4 |
| 8 | Interface et face cachée | 4 | d | S | 5 |
| 9 | Divers (cartes isolées) | 12 | d | S | 5 |

Ordre conseillé : 1, puis 2 et 4 (même mécanisme : moment de la résolution), puis 3 par morceaux, le reste à la demande. Aucune de ces familles ne bloque un deck « full ».

---

## 1. Remplacements, prévention, redirections, dernière information (G, L)
Cause commune : les remplacements 614/615 sont appliqués par motifs directs, sans l'étape de choix 616.1. Dernière information connue de la source d'une capacité (608.2h, 113.7a) : brique `CardInstance.lastKnown` / `StackAbility.sourceMoves` / `sourceLastKnown` (PR 378), à réutiliser. Piste : étude `docs/etudes/moteurs-ouverts.md` (couches de remplacement façon Forge). Lire `regles.md` sections « Remplacement, prévention, couches ».
- 614.9 / 616.1 redirections de blessures (Heroic Sacrifice, Pariah, en-Kor, Kor Chant, Beacon of Destiny) : ordre redirection / autres effets choisi par le joueur touché (PR 689) ; reste : le choix « les autres effets d'abord » applique d'un coup tous ceux du destinataire actuel (dans l'ordre choisi par le joueur), sans pouvoir en garder un pour après la redirection ; « the next N » d'une redirection compte les blessures au moment où elle s'applique (PR 284, 343, 689).
- 615 prévention, formes non lues (déjà lues : « prevent the next N damage », « a source of your choice », « for each 1 damage prevented », suites 615.5, 615.8, 615.12) : boucliers répartis entre cibles (Embolden, Remedy, Angel of Salvation : lus, PR 689 ; restent Serra's Hymn « where X is », Pollen Remedy kické), « of the color of your choice » (Prismatic Strands, Avacyn : lus, PR 689), « of the chosen color » (Story Circle, Prismatic Circle, Harsh Judgment), suites en capacité déclenchée (« When / Whenever damage is prevented this way » : New Way Forward, Samite Ministration), suites des statiques (Phyrexian Hydra, Swans of Bryn Argoll), « Create a … token for each 1 damage prevented this way » d'un statique (Hostility) ; préventions conditionnelles « As long as … / During your turn, prevent … » lues (PR 685), restent « a permanent of each color » (Spirit of Resistance), « has an ice counter … and it has defender » (Woolly Razorback) (PR 258, 336, 337).
- 614.6 / 603.10 remplacement porté par une créature qui quitte le champ de bataille en même temps que l'objet remplacé (Valgavoth, Terror Eater et The Darkness Crystal sous une destruction de masse) : les départs sont traités l'un après l'autre, le remplacement ne s'applique pas toujours aux autres créatures détruites en même temps (attendu : il s'applique à tout l'événement) (PR 801).
- 111.1 / 614.1a jetons de l'Encore (702.141) et de la Myriade (702.116) : créés sans passer par les remplacements de création de jetons (doublement, Divine Visitation, Jinnie Fay) ; les autres créations (jetons décrits, prédéfinis, de terrain, Rôles, copies) y passent (PR 834).
- 614.1a / 401.4 Library of Leng : plusieurs cartes défaussées en même temps (« discard your hand ») sont mises sur la bibliothèque une à une, dans l'ordre de la défausse (une question par carte) ; attendu : le joueur choisit librement l'ordre de celles qu'il met dessus (PR 839).
- 613.1c New Blood : types proposés = ceux des cartes de la partie (la règle permet tout type de créature ; un type absent ne change rien aujourd'hui) (PR 208).
- 701.8 / 614 « destroyed this way » (Kaya's Wrath, Deadly Tempest, Ceaseless Conflict, PR 913) : une créature détruite mais exilée à la place (Rest in Peace) n'est pas comptée → elle a bien été détruite, elle devrait l'être. d, S.
- 608.2c « discard a card for each card drawn this way » (Ancient Excavation, PR 914) : le nombre est celui de la pioche demandée, pas des cartes vraiment piochées (bibliothèque trop courte, pioche remplacée). d, S.
- 607.2a « the exiled card » (Bishop of Binding, PR 914) : si la source a exilé plusieurs cartes (déclencheur doublé), la plus grande force est prise. d, S.

## 2. Choix et cibles faits au mauvais moment (G/d, M)
Cause commune : choix du joueur pris au début de la résolution ou à la mise sur la pile alors que la règle le place plus tard (ou l'inverse). Souvent même résultat ; faux seulement si l'état change entre-temps. Code : `spell-exec/`, `reducer.ts` (`resolveTop`, `startCardChoice`).
- 608.2g Rishkar's Expertise : cibles des capacités déclenchées choisies avant le lancer (PR 355).
- 603.12 « When you do » : coûts facultatifs payés à la résolution lus (`mayPayCost`, PR 679 : engager, sacrifier, exiler du cimetière, défausser, retirer des marqueurs, PV ; sorts et capacités activées comprises, Grist −2) ; Lockjaw, Ace et l'épuisement (« Whenever ~ is exerted ») étaient déjà des capacités réflexes. Reste : « you may discard a card. When you do » (Armix, `discardChoose`) choisit la carte avant la résolution ; coûts « collect evidence », « blight », « one or more », mana + autre chose (PR 260).
- 115.1 « any number of target » (The Thing) : choix à la résolution pour les capacités activées ; interface plafonnée au nombre d'objets de la table (PR 221, 222).
- 707.10c copie de capacité « choisir de nouvelles cibles » : le contrôleur choisit (peut reprendre les mêmes) ; pas d'échappée / rétrospective donnée par un effet (PR 219).
- 701.25 surveillance non gérée au milieu d'un texte ; modes de sort surveillant sans être le premier : fait à la fin (PR 237) ; Enhanced Surveillance, Eye of Duskmantle, River Song, Dream Eater, B'Elanna Torres, Search for Azcanta non gérés.
- Field of Ruin, Formidable Speaker : la carte cherchée est choisie au début de la résolution (avant la destruction ou la défausse), même résultat sauf si l'effet précédent change la bibliothèque (PR 423).
- Augusta, Dean of Order : « then tap any number of creatures you control » choisi au début de la résolution, avant le dégagement (options calculées après celui-ci, même résultat) (PR 400).
- Wyll's Reversal 15+ : les nouvelles cibles du sort d'origine sont choisies après la résolution (comme Redirect), donc la copie part des anciennes cibles avant d'en choisir de nouvelles ; même résultat, la copie pouvant tout viser (PR 407).
- Radiant Performer : les autres cibles possibles sont évaluées du point de vue du contrôleur de l'original (« could target ») ; une cible « opponent » donnerait un autre ensemble vu par le contrôleur des copies (PR 407).
- Calamity, Galloping Inferno : seules les créatures qui l'ont sellée et sont encore sur le champ de bataille sont proposées ; à vérifier si une créature partie doit pouvoir être choisie (copie selon sa dernière information connue) (PR 407).
- 601.2c « any number of target » suivi d'une autre cible (Fiery Justice, Waste Management, Cease // Desist, Filigree Vector ; vu en traitant Know Evil) : le premier groupe ne reçoit qu'une cible, ni zéro ni plusieurs → développer les emplacements avant de numéroter les cibles des effets (`rangsFiables`). Coût M.
- Power Without Equal (PR 898) : les trois sorts à lancer gratuitement sont choisis ensemble avant le premier lancer, au lieu de l'un après l'autre (608.2g) ; même résultat sauf si un sort lancé change la main. Your Mistake Is My Triumph (PR 897) : la carte est choisie parmi celles qui vont être meulées, juste avant la meule.
- Ugin, the Spirit Dragon −10 : les sept cartes sont piochées au moment du choix des permanents, juste avant le gain de 7 PV au lieu de juste après ; même résultat sauf effet qui dépend du total de PV pendant la pioche (PR 762).

## 3. Mots-clés et coûts alternatifs partiels (d, G pour kicker et morph, L)
Cause commune : seuls les coûts en mana sont lus pour les mots-clés à coût. Lire la ligne du mot-clé dans `regles.md` section « Mots-clés ». Un mot-clé = un motif (`moteur-motif`).
- 702.33 kicker : « Spend only colored mana on X » (Emblazoned Golem).
- 702.37 morph : coût « sacrifier » ou à plusieurs cartes ; révélation des cartes face cachée en fin de partie.
- 702.34 rétrospective donnée (Lier, Snapcaster Mage, Past in Flames) : une carte qui a déjà sa propre rétrospective ne propose que le coût imprimé, pas le coût de mana donné (PR 871).
- 702.176 imminence : à ton étape de fin, le marqueur temps est retiré même quand il n'en reste plus (sans effet) (PR 423).
- 702.27 rachat, 702.177 épuisement, 702.129 éternisation : seulement les coûts en mana (PR 263) ; rachat « Sacrifice a land » lu (PR 603).
- 702.160 prototype : combiné seulement avec « sans payer son coût », pas avec un autre coût alternatif (PR 265).
- 702.119 émergence : refusée si le sort demande déjà un sacrifice en coût supplémentaire.
- 702.132 aide : proposée avant le lancer et valable pour le tour, au lieu d'être décidée pendant le lancer.
- 702.94 miracle : carte révélable jusqu'à la prochaine action, pas seulement à l'instant de la pioche.
- 702.171 Seller : coût repris de l'équipage, bonus « crews as though its power were greater » compté aussi.
- 701.27f Transformer : capacité retardée comptée depuis sa mise sur la pile, pas depuis sa création (PR 592) ; carte transformable reconnue par sa face arrière sans coût (pas de `layout` Scryfall dans `CardData`).
- 702 mot-clé donné par un effet (« gains persist until end of turn ») non lu ; ligne mêlant plusieurs mots-clés (« Flying, persist ») non lue (PR 236). 702.xx Berserk : combat supplémentaire après la 2e phase principale non pris en compte ; créature qui quitte puis revient attaquant le même tour pourrait être détruite.

## 4. Déclencheurs retardés, conditions « si », marqueurs (G/d, M)
Piste d'architecture : étude retardés dans `moteurs-ouverts.md` (`{condition, effets, durée, unique|répété, propriétaire}`).
- 603.7 déclencheurs retardés : « your next upkeep » lu (pactes et corps autonomes, PR 598 ; retour différé d'un objet exilé, Vanish into Memory, PR 659 ; « you may return it … at the beginning of your next upkeep » d'une créature qui meurt, Breathkeeper Seraph, PR 660) ; reste : objets hors jetons / exil (cartes remises en jeu depuis le cimetière). « Dies this turn » : la créature ciblée ou choisie (« When target creature dies this turn », « Choose another target … ») et « Whenever a creature dies this turn » lus (PR 657) ; restent les objets désignés par l'effet précédent (Ghired's Belligerence « dealt damage this way », T'Pring « that fought this way ») et Reincarnation (« a creature card from its owner's graveyard »). « Until your next turn » : statiques d'un emblème temporaire (PR 655), objets ciblés ou incités (PR 657) ; restent copies (Volrath, Shapesharer, Crystalline Resonance), déclencheurs liés à des objets (Tamiyo, Vraska, Kang Dynasty), coût réduit d'un joueur ciblé (Will Kenrith −2), Kardur, Eon Frolicker, Perch Protection, Innocuous Researcher, Kros (déclencheur non lu).
- 208.2 « a creature spell with power 4 or greater » (Monstrous Vortex) : la force lue est celle imprimée ; une force « * » ne compte jamais (PR 919).
- 603.2c « that much damage » / « one or more … dealt damage » (`triggers-evenements.ts`) : deux blessures infligées l'une après l'autre dans une même résolution par la même source comptent comme un seul événement, avec le total (PR 919).
- 603.4 Damia, Sage of Stone / Kozilek : « if you have fewer than seven cards in hand, draw cards equal to the difference » est lu comme une pioche de « 7 − main » ; la capacité se déclenche aussi avec sept cartes ou plus (elle pioche 0) (PR 871).
- 122.6 marqueur posé juste après l'arrivée, pas comme remplacement d'arrivée (PR 236). 122.6 Captain Marvel, Apex Avenger : « you put » = contrôleur de l'effet en résolution ; marqueurs d'un coût ou posés à l'arrivée ne déclenchent pas (PR 284). 122.6 / 603 « when the tenth +1/+1 counter is put on ».
- 701.27 Ripples of Potential : choix des permanents mis hors phase avant la prolifération ; permanent sans marqueur possible reste proposé (PR 284).
- Amped Raptor : « if you cast it from your hand » lu dans l'historique du tour (cas quasi impossible) (PR 372).
- « {E} you've paid or lost this turn » : seule l'énergie payée comptée (aucun effet du moteur n'en fait perdre) (PR 372).
- Notion Thief : pioche déjà volée non revolée par le même voleur (garde-fou) (PR 263).
- 701.19 Opposition Agent : seules les recherches des effets « search » et `topSearch` (PR 917) sont détournées, pas les recherches particulières de `spell-exec/bibliotheque.ts` (PR 215).
- 701.34 « Proliferate X times » (Expansion Algorithm) : les X choix sont demandés avant d'appliquer les proliférations ; un permanent qui reçoit son premier marqueur à la première n'est pas proposé à la deuxième (PR 377).
- 608.2c « draw a card and proliferate » (Tidus) : le choix de prolifération est demandé avant que la pioche ait lieu (vu avec l'issue #882, PR 925).
- 603.4 / 608.2h Hulkling et « if » sur l'objet de l'événement (`triggers-si.ts`) : si cet objet a quitté le champ de bataille avant la résolution, la condition vérifiée au déclenchement est gardée → la comparer avec sa dernière information connue et l'état actuel de la source (PR 918).
- 603.4 Norn's Decree (deck Atraxa, Praetors' Voice) : « if one or more players being attacked are poisoned » n'est vérifié qu'au déclenchement, pas de nouveau à la résolution (un marqueur poison perdu entre-temps ne l'annule pas).
- 603.4 Desert Warfare : « if you control five or more Deserts » au début du combat est lu comme une condition de l'effet (vérifiée à la résolution seulement) : la capacité va sur la pile même avec moins de cinq Déserts et ne fait rien (PR 826).
- 603.10a Scrap Trawler : un artefact jeton parti au cimetière a cessé d'exister ; sa valeur de mana n'est plus connue et le déclencheur n'a pas de cible (une copie-jeton de valeur de mana non nulle ne rend rien ; un Trésor, valeur 0, ne rendrait rien de toute façon) (PR 828).
- Zimone's Hypothesis : impair ou pair choisi avec le marqueur, avant la résolution (même résultat) (PR 377).
- Ingenious Prodigy : « If you do » après le retrait facultatif d'un marqueur repose sur la condition revérifiée (PR 377).
- 722 préparé : la copie du sort réutilise l'identifiant de la carte (face 1) au lieu d'un objet propre (PR 377).

- Rikku, Asura Seer : « can't be blocked by creatures your opponents control » lu « ne peut pas être bloquée » (la précision est ignorée) ; « one or more counters » se déclenche une fois par sorte de marqueur posée (PR 787).
- 603.4 / 608.2 « sacrifice it unless {G} was spent to cast it » (Plaxmanta, famille des Gustcloak) : la condition de mana dépensé est testée au déclenchement, non à la résolution (même résultat, la mana dépensée ne change pas) (PR 920).
- 701.20 / 603.7 « put up to X +1/+1 counters on ~ » (Clockwork Steed, famille des Horloges) : choix réel du joueur (`askReplacementChoice`), le bot prend le maximum ; la limite « can't cause the total number of counters to be greater than N » est lue (PR 920).
- 603.7 « its controller » en corps de déclencheur lu comme le joueur de l'événement (Poisonbelly Ogre, Corrupted Roots) ; « look at target opponent's hand » n'est visible que du lanceur, affichage non vérifié à l'écran (PR 920).

## 5. Multijoueur : joueur parti, équipes, contrôle du tour (d, M)
- 805.9 tour partagé : « the active player » d'une capacité d'étape déclenchée une seule fois = le premier joueur de l'équipe active encore en jeu ; attendu : au choix du contrôleur de la capacité (PR 904).
- 800 équipes : « During your turn » ne compte pas le tour d'un coéquipier ; « an opponent's graveyard » compte un coéquipier comme adversaire (PR 285).
- 722 contrôle du tour (Mindslaver, Worst Fears, Sorin Markov, Emrakul) : bibliothèque du joueur contrôlé non visible, actions manuelles du contrôlé refusées, décision non « attendue » non transmise ; non essayé en appli réelle (PR 273, 276).
- 800.4 / 801 portée d'influence : voir `regles.md`.
- 800.4g Bladegriff Prototype (joueur blessé éliminé) : le premier autre adversaire du contrôleur choisit les cibles à sa place, au lieu que le contrôleur désigne qui (campagne 1163682609).
- 509.1 Tide of War (« whenever one or more creatures block ») : en multijoueur, chaque défenseur déclare ses bloqueurs séparément ; le déclencheur se produit une fois par défenseur, au lieu d'une fois pour tous les bloqueurs (cette PR).
- 608.2d Desecration Demon (« any opponent may sacrifice a creature… if a player does ») : chaque adversaire qui sacrifie tape le Démon et lui ajoute un marqueur ; les adversaires répondent dans l'ordre du tour à partir du joueur actif (cette PR).

- 704.6e / 904.8 Archenemy (PR 892) : une machination non « Ongoing » attend seulement son « When you set this scheme in motion » avant de retourner sous la pioche (pas un déclencheur en attente d'une autre machination) ; seules certaines sortes de statiques jouent depuis la zone de commandement (les autres laissent la machination « partielle »).

## 6. Mécaniques à moitié lues (d, M)
- 706 dés : une instruction lance toujours un seul dé (pas de « roll two d6 ») ; « whenever you roll a die » est lu comme « one or more dice » (PR 407).
- 701.38 vote : seulement des options en mots (pas de vote d'objet ou de joueur, secret ou supplémentaire) (PR 263).
- 701.54 l'Anneau : niveaux 2 à 4 donnés au porteur, pas portés par un emblème.
- 309 donjons : salles non lues (Twisted Caverns, Runestone Caverns, Mad Wizard's Lair, Veils of Fear, Sandfall Cell, Oubliette, Throne of the Dead Three).
- 709.5 Salles : sans porte déverrouillée garde le nom de la carte ; « When you unlock this door », verrouiller (709.5g) non lus ; copie de Salle non traitée (PR 363).
- 400.11 / 903.11 Karn, the Great Creator −2 : seulement la carte d'artefact en exil, rien hors de la partie (pas de réserve) (PR 725).
- 727 Karn Liberated −14 (relance de partie) : instances recréées, PV/main/mulligan refaits ; non traités : sous-parties (725), initiative, monarque (conservé à tort), plan de jeu (PR en cours, fil Prismatic Bridge simples).
- 701.48 apprendre : aucune Leçon hors de la partie. 701.23 affrontement : seuls pioche et meule écrits avant sont appliqués avant la révélation.
- Psychic Paper : nom choisi en texte libre, attendu un nom de carte réel (PR 368).
- Fear of Sleep Paralysis : seul le retrait par le dégagement bloqué ; retrait manuel non bloqué (PR 363).
- Aminatou −6 : « left / right » = sens de l'ordre du tour, pas de sièges réels (PR 362).
- 603.4 Fathom Fleet Captain : le coût facultatif {2} se paie avant la revérification de la condition à la résolution (PR 634). Icon of Ancestry : la carte prise n'est pas annoncée aux adversaires (PR 636). Zara : le défenseur de la créature mise en jeu est celui que Zara attaque, sans choix (PR 638).
- 113 Umbral Mantle : capacité donnée portée par l'équipement et non la créature équipée (PR 249). 113.6 Jocasta / Deathmist Raptor : voir `regles.md`.

## 7. Mana, coûts, réserve (d, S)
- 118.9d / 601.2f sort lancé sans payer son coût de mana (ou à un coût alternatif « if you control a commander ») : les hausses de coût (Thalia : « cost {1} more ») ne s'appliquent pas (`noReduction`, `reducer-actions-lancer.ts`) ; attendu : elles s'ajoutent au coût alternatif, même nul. Coût S.
- Opal Palace, Study Hall : le mana porteur est suivi par couleur (dépensé d'abord pour le commandant, gardé sinon tant qu'il reste du mana de cette couleur), sans demander au joueur ; « scry X » de Study Hall mis directement sur la pile (PR 377).
- Channel : payer 1 PV pour {C} seulement par le bouton de la réserve, jamais pendant le paiement automatique (PR 377).
- 106.12 mana réservé (Immortus) : réserve distincte de l'ordinaire, interface non essayée (PR 218).
- 122.1 Solemnity : ajustements manuels de marqueurs refusés en partie (jeu manuel retiré) ; Reflecting Pool absente du paiement automatique sans autre terrain définissant un type (PR 224).
- Paradigme / power-up : absents des CR d'avril 2025, implémentés d'après le texte de rappel ; paradigme limité aux sorts sans cible ; {3} de Malevolent Hermit payé automatiquement (PR 226).
- 118 coûts « pay {E} » : voir famille 2.
- 508.1h / 509.1d taxes d'attaque et de blocage (Qal Sisma Behemoth, Phyrexian Marauder, Brainwash, Cowed by Wisdom, Elephant Grass, Collective Restraint, Archangel of Tithes, Nils, Sivitri, Heat Wave) : payées d'office à la déclaration (mana du joueur, ou PV), sans choisir quelles créatures paient : une taxe impayable refuse toute la déclaration ; les bots n'attaquent ni ne bloquent jamais avec une créature taxée (jamais obligatoire, 508.1d) (cette PR).
- Hierophant Bio-Titan : le retrait de marqueurs pour réduire le coût n'est qu'une action (`counterCost`), sans choix dans l'interface ni par le bot. Biophagus / Nexos : le mana porteur n'est pas choisi par le joueur (fil Tyranid Swarm, simples).
- Carpet of Flowers (« if you haven't added mana with this ability this turn ») : la mémoire est par carte (`manaAddedTurn`), pas par capacité ; sans effet pour cette carte, qui n'a qu'une capacité (fil Azusa, cartes simples).
- Draugr Necromancer (PR 771) : le mana de source neige paie un symbole coloré manquant, mais pas un symbole hybride ; avec deux Draugr de joueurs différents, la première permission posée sur une carte exilée l'emporte (au lieu de laisser chacun la lancer).

## 8. Interface et face cachée (d, S)
- 708 face cachée : pas de zoom au survol d'une créature adverse face cachée ; morph sans parade garde le dos de carte mais affiche 2/2 (PR 230).
- 708 face cachée : Yedora annonce au journal le nom de la carte remise face cachée (elle était déjà publique au cimetière) ; « can't attack you or planeswalkers you control » (Sandwurm Convergence) ne protège pas les batailles (PR 423).
- 510.2 Khârn : changement de contrôle aux actions d'état suivant les blessures, pas à la prévention (PR 225).
- 106 / 401 : voir `regles.md` pour les affichages liés.

## 9. Divers (cartes isolées, d, S)
- 603.2c Ob Nixilis, Captive Kingpin : « one or more opponents each lose exactly 1 life » ne déclenche qu'une fois par passage de déclencheurs ; deux pertes de 1 PV du même adversaire dans des passages distincts déclenchent deux fois, et des pertes simultanées de plusieurs adversaires une seule fois (PR du deck Nekusar, cartes simples).
- 701.66b Terrapliage : l'événement « whenever a player earthbends » n'est pas émis (aucune carte du deck Toph ne le lit) ; la capacité retardée de retour de 701.66a est lue (PR du deck Toph, cartes simples).
- 702.95e âme liée : les dons « as long as ~ is paired … » (filtre `PermFilter.paired`) ne revérifient pas, pendant les couches, que les deux permanents sont encore des créatures ; actuel : le don reste si l'une cesse d'être une créature en restant appariée ; attendu : l'appariement prend fin (PR 660).
- Initiative (702.7) : entre le passage de blessures de l'initiative et le passage normal, seules les créatures mortellement blessées sont traitées (`destroyLethal`) ; les autres actions d'état (défaite d'un joueur, planeswalker sans loyauté…) attendent la fin des blessures de combat, au lieu d'avoir lieu avant le second passage (510.4) (PR 416, écart existant relevé).
- Sarkhan the Masterless : les blessures de chaque Dragon sont infligées l'une après l'autre au lieu de simultanément (PR 375).
- Shaile, Dean of Radiance : « entered the battlefield under your control this turn » lu « arrivée ce tour et contrôlée par toi » (une créature arrivée chez un autre puis volée compte à tort) (PR 400).
- Gideon Jura +2 : une créature qui ne peut attaquer Gideon qu'en payant une taxe n'est pas obligée d'attaquer (508.1d, conforme) ; « l'attaque la plus obligée » est contrôlée seulement avec « une seule créature peut attaquer » (#570), pas quand Gideon et une provocation se disputent la même créature sans cette limite (PR 375).
- 701.23i recherches de chaque joueur (`topSearch`, « each player may search ») : posées l'une après l'autre dans l'ordre APNAP, chacun choisit avant que le suivant regarde → les bibliothèques se regardent en même temps, puis chacun choisit dans l'ordre (PR 917).
- 701.23d ancien effet `search` (« Search your library for a card » : Demonic Tutor) : le joueur peut ne rien prendre → une simple quantité de cartes doit être trouvée si possible (conforme avec la brique `topSearch`) (relevé PR 917).
- 701.23 Boseiju : recherche de l'adversaire facultative, peut ne rien prendre (conforme au « may », à vérifier avec l'équilibrage) (PR 244).
- Les autres cas isolés sont rattachés à leur famille ci-dessus. Les mots-clés non lus (prowess, flashback…) relèvent des issues `effet`, pas de ce fichier.
- Deck Hail, Caesar (PR 480) : V.A.T.S., l'endurance égale des cibles n'est vérifiée qu'au choix des cibles  ; Mr. House, seul le mana des Trésors engagés pendant le paiement de l'activation compte (pas un mana de Trésor déjà en réserve).
- Deck Child of Alara (PR 462) : Animate Dead / Necromancy, « loses "enchant creature card in a graveyard" and gains "enchant creature put onto the battlefield with this Aura" » est un lien vers la créature ramenée (`CardInstance.reanimated`), pas un vrai changement du texte de l'Aura (303.4, 613.1c).
- Deck Blast from the Past (PR 429) : The Second Doctor, l'interdiction d'attaquer dure jusqu'au prochain tour du contrôleur au lieu du prochain tour de chaque adversaire qui a pioché ; lecture anticipée donnée (Barbara Wright) : chapitre choisi au lancement au lieu de l'arrivée (714.3b) ; The Curse of Fenric : nouveau nom appliqué avec la couche 3 ; The Fourth Doctor : l'appli ne propose la carte du dessus que si le joueur la voit déjà (aucune action « jouer à l'aveugle »).
- Deck Delina (PR 409) : Shatterskull Smashing « twice X » répartit les blessures doublées par paquets de 2 (107.1b) ; Aspiring Champion : « If you do » après l'auto-sacrifice est approché si la créature a déjà quitté le champ ; hideaway : jouer la carte cachée exige le joueur actif avec une action de terrain libre ; Arena of Glory : le joueur ne choisit pas quel mana il dépense pour obtenir la célérité (celui qui la donne sert d'abord pour un sort de créature) ; Port Razer s'appuie sur l'identifiant du défenseur.
- Fins de familles (PR 529) : Watcher of Hours, « Whenever you remove a time counter from this card while it's exiled » se déclenche pour tout marqueur de temps retiré en exil, même par l'effet d'un adversaire (en pratique, seul son propriétaire en retire, 702.62a) ; Enhanced Surveillance, les deux cartes en plus sont toujours regardées (le « may » n'est pas proposé ; on peut les remettre dessus dans le même ordre, sans effet sur la partie).

- Ashling, the Limitless (moteur 60) : « if {X}{X} was spent to cast it » n'est vérifié qu'à la mise sur la pile du déclencheur (603.4 demande aussi la vérification à la résolution) ; Muldrotha : le type consommé est choisi au moment de jouer la carte (601.2) ; interface « behold » non testée dans l'appli.
- Pantlaza, cartes simples (moteur 62) : Belligerent Yearling lit la force du Dinosaure arrivé à la résolution (sans dernière information s'il est parti) ; Regal Behemoth pose la question de la couleur à chaque engagement, y compris pendant un paiement automatique ; Descendants' Path met dessous toute carte non lancée, même si la condition (créature partageant un type) n'est pas remplie (lecture littérale de « If you don't cast it »).
- Mutant Menace, cartes simples (moteur 81) : Strong, le remplacement ne couvre que la perte de PV de la radiation (pas de choix d'ordre 616.1 avec un autre remplacement de PV) ; Jason Bright compare à la force imprimée (une force `*` n'est pas comparée) ; Harold and Bob, la restriction « enchant Forest you control » n'est vérifiée qu'à l'arrivée ; Mariposa Military Base, le choix « engagé + radiation » passe par le bouton de `playLand` (`untap: true`) ; Young Deathclaws, le menu de l'appli ne liste pas encore la récupération gagnée d'une carte du cimetière ; Raul ne joue pas les terrains meulés (« cast a spell »).
- Grand Larceny, cartes simples (moteur 84) : chiffrement (Arcane Heist, 702.99), un déclencheur par créature porteuse et non un par carte encodée ; Void Attendant ne propose que les cartes exilées face visible ; `whoOf("owner")` lit désormais le propriétaire de la carte de l'événement avant celui de la source.
- 701.17 / 701.8 All Is Dust, « Each player sacrifices all X they control » (`sacrificeAll`, PR 759) : le moteur sacrifie les cartes une par une (la liste est figée au départ) au lieu de toutes ensemble ; seuls les déclencheurs « dies » voient un ordre différent.
- 608.2d Selective Obliteration, « each player chooses a color » (`chooseColorExileOthers`, PR 759) : les choix de couleur se font dans l'ordre du tour au lieu d'être simultanés et secrets les uns pour les autres ; l'exil est ensuite séquentiel.
- Deck Baldin, cartes délicates (moteur 135) : Continue? et Marshal's Anthem (`graveyardCards` vers le champ de bataille), les cartes reviennent l'une après l'autre au lieu de simultanément (603.6a : une capacité « whenever another creature enters » de la première voit les suivantes, pas l'inverse).
- Deck Rograkh & Ardenn, cartes simples (moteur 112, PR 789) : Sunforger, la carte trouvée reste dans la bibliothèque et se lance après le mélange (si elle n'est pas lancée, elle y reste, déjà mélangée) ; Akiri / Brass Squire, une Aura « Enchant player » n'est attachée à un joueur que par Ardenn (pas de ciblage d'Aura par joueur ailleurs).
- Emblèmes (cardSupport) : le texte entre guillemets d'un « You get an emblem with "…" » n'est pas vérifié par `cardSupport` (un emblème illisible laisse la carte « full » : Tezzeret, Liliana the Last Hope, Wrenn and Six, Elspeth Knight-Errant…) ; attendu : carte partielle si une capacité de l'emblème n'est pas lue. Essayé : vérifier le texte avec `cardSupport` d'un type « Emblem » donne 18 cartes Commander full → partielles à trier une à une (certains seigneurs d'emblème fonctionnent par les couches) ; à traiter à part, mesure sans baisse impossible tant que ce tri n'est pas fait (PR de la mise à jour du Prompt moteur).

## Undead Unleashed (cartes simples)

- Gorex, Prowling Geistcatcher (400.7) : le lien « exilée avec » repose sur l'instance de la source, non réinitialisé au changement de zone (même approximation que `beholdExile`). PR 793.
- Stitcher Geralf (608.2) : la puissance totale des cartes exilées utilise la puissance imprimée. PR 793.
- Aetherspouts (401.4) : l'ordre des cartes est demandé carte par carte. PR 793.
- Deck Toph, cartes délicates (moteur 123, PR 805) : Gogo, Mysterious Mime, « If you do » n'est pas revérifié si Gogo a quitté le champ de bataille avant la résolution (la copie n'a pas lieu mais l'autre créature reçoit quand même +2/+0, la célérité et l'obligation d'attaquer).
- Deck Baldin, cartes simples (moteur 136) : Baldin, « up to one hundred target creatures » est lu « any number of target creatures » (équivalent sauf plus de cent créatures) ; Herald of Eternal Dawn, « your opponents can't win the game » ne joue que contre un effet qui désigne un gagnant ; Grand Abolisher, le paiement automatique d'un coût avec le mana d'un artefact ou d'une créature n'est pas refusé pendant ton tour ; Assemble the Players, une force imprimée « * » n'est jamais acceptée ; l'évaluation du bot compte encore la force, pas l'endurance, pour les blessures de combat.
- Deck Blech, cartes simples (moteur 145) : Pest Rescuer, « if you don't control a Pest creature token » est vérifié à la résolution seulement (pas aussi au déclenchement, 603.4) ; Mirkwood Bats, « you create a token » = un jeton arrive sous ton contrôle (un jeton créé par toi mais contrôlé par un autre ne compte pas) ; Immoral Bargain, le bot ne lance pas le sort (il ne choisit pas X d'un coût supplémentaire).
- Deck Rin and Seri, cartes simples (moteur 147) : Maskwood Nexus, « creature cards you own that aren't on the battlefield » : seuls les sorts de créature lancés (pile) et les créatures du champ de bataille sont de tous les types ; les cartes de main, de bibliothèque, de cimetière et d'exil gardent leurs types imprimés (205.3m, 702.73). Kaheera, Compagnon (702.139a) : non joué depuis l'extérieur de la partie.
- Deck Kaalia of the Vast, cartes simples (moteur 153, PR 842) : Master of Cruelties, « assigns no combat damage this combat » est lu « jusqu'à la fin du tour » (une seconde phase de combat du même tour n'assigne rien non plus) ; Firemane Angel, « if ~ is in your graveyard or on the battlefield » (603.4) n'est pas revérifié à la résolution.

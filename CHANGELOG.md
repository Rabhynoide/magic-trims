# Journal des versions

Historique de Magic Trims, orienté joueur. Chaque fusion sur `main` publie une version `0.1.<n>` (installateur Windows, mises à jour automatiques) ; le numéro `<n>` est celui de l'exécution de la CI, donc ce journal est classé par date et par numéro de PR plutôt que par version. Les dernières versions sont sur la page [Releases](https://github.com/Rabhynoide/magic-trims/releases).

Format : une section par jour de fusion, les changements récents d'abord. **À tenir à jour à chaque PR** (voir `CLAUDE.md`).

## Non publié

### Règles et cartes
- Auras de blocage : « Enchanted creature/permanent can't attack or block, and its activated abilities can't be activated (unless they're mana abilities) » (Faith's Fetters, Lawmage's Binding, Gelid Shackles, Arrest…), et « Enchanted permanent gets +N/+N and has … ». **+20 cartes Commander « full »** (15 616 → 15 636), aucune baisse (PR 310).
- Seigneurs à filtre : « creatures you control **with flying** / without flying or reach » (Thunderclap Wyvern, Favorable Winds), « **multicolored** creatures you control » (Maze Glider), « **Each** creature you control with a +1/+1 counter on it » (Zegana) et « with counters on them » (Tesak). **+54 cartes Commander « full »** (15 562 → 15 616), aucune baisse (PR 309).
- Bonus temporaires, première tranche de la traîne : « loses flying / defender… until end of turn » (cible, soi-même, groupe, « gains … and loses … »), « it gets +1/-2 » sur une créature de l'événement, Infusion (« as long as you gained life this turn »), « Untap that creature / it » et « They gain haste » qui complètent l'effet précédent, « can't be regenerated this turn », « can attack this turn as though it didn't have defender » (le défenseur ne bloque plus l'attaque), « Activate no more than twice each turn ». **+90 cartes Commander « full »** (15 472 → 15 562), aucune baisse (PR 308).
- Comptage honnête des seigneurs : 23 cartes Commander (24 en comptant Nadu, hors Commander) qui donnent une capacité entre guillemets que le moteur ne lit pas (Kira, Nadu, Tabernacle, Slivers, « Commander creatures you own »…) ne sont plus comptées « gérées » : 15 495 → 15 468 Commander « full » (liste et reste à faire dans `docs/regles.md`).
- Variantes de jetons : jetons prédéfinis Gold, Powerstone, Map, Junk, Lander, Mutagen et Shard (111.10), jetons « legendary » ou « named … » (Cadet, Spark Elemental), et la phrase « It has / They have … » qui donne mots-clés et capacités au jeton créé (Eldrazi Scion et Spawn qui se sacrifient pour {C}, Incubator Drone, Kozilek's Predator, Sparkspitter). **+108 cartes Commander « full »** (15 387 → 15 495), aucune baisse (PR 304).
- Nouveaux décomptes partagés par les statiques, les coûts et les effets : groupe, dévotion, marqueurs d'expérience ou de poison, vie gagnée ce tour, créatures mortes ce tour, Auras et Équipements attachés, terrains de noms différents… Les créatures qui arrivent « with a +1/+1 counter on it for each … » (Golgari Grave-Troll, Stag Beetle, Squad Captain), les forces « égales au nombre de … » (Sharpshooter Elf), les phrases « equal to … » et les sources sacrifiées (Time Bomb) sont lues. Les quantités « … this way » sont comptées : Fumigate (« for each creature destroyed this way »), Syphon Mind, Gerrard's Verdict, Psychic Miasma (« If a land card is discarded this way »). **+167 cartes Commander « full »** (15 220 → 15 387), aucune baisse (PR 303).
- Quantités en facteur : « … for each … » et « …, where X is … » se combinent avec tous les effets dont le nombre peut varier (pioche, PV, blessures, jetons, meule, marqueurs sur une cible ou sur la source). Une phrase qu'un motif plus général refusait est aussi relue entière. Par exemple Krenko, Mob Boss, Gerrard's Wisdom, Chain Reaction, Immaculate Magistrate, Cephalid Vandal, Descent into Avernus, Huatli, Radiant Champion. Les sous-types qui ne sont pas des types de créature (Shrine, Locus, Equipment, Food, Gate…) comptent désormais les bons permanents. **+68 cartes Commander « full »** (15 152 → 15 220), aucune baisse (PR 303).
- Restrictions de combat : « can't be blocked by / except by » (couleur, type, vol, portée, force inférieure), « can't be blocked except by three or more creatures », « can't be blocked by more than one creature », « can block only creatures with flying », « can't attack alone », « can't attack unless defending player controls an Island », auras « Enchanted creature can't attack or block / attacks each combat if able » et effets du tour « Target creature can't block this turn ». **+234 cartes Commander « full »** (14 918 → 15 152), aucune baisse (PR 302).
- Mots-clés de combat donnés par un effet : ombre, intimidation, cavalerie, traversées (« gains mountainwalk until end of turn »), protection contre une couleur (« gains protection from red ») ou contre la couleur de ton choix, choisie à la résolution (Mother of Runes, Gods Willing). Par exemple River Merfolk, Dauthi Embrace, Nature's Cloak, Crimson Acolyte, Hideous Visage. **+61 cartes Commander « full »** (14 857 → 14 918), aucune baisse (PR 306).
- Blessures réparties : « deals X damage divided as you choose among any number of target creatures » (Fire Covenant, Mythos of Vadrok, Conflagrate) et « among one, two, or three targets » (Electrolyze, Arc Lightning), une cible par blessure. **+33 cartes Commander « full »** (14 812 → 14 845), aucune baisse (PR 305).
- Morsure étendue : « Target creature you control deals damage equal to its power to any target » (Flesh // Blood), « twice its power » (Punishing Punch), « to another target creature » (Fall of the Hammer), « target Dinosaur you control » (Huatli). **+12 cartes Commander « full »** (14 845 → 14 857), aucune baisse (PR 305).
- Retour depuis le cimetière lu par un seul lecteur (`effects-graveyard.ts`) : nombre de cibles (« two target », « up to one target »), destination (main, champ de bataille, dessus / dessous de la bibliothèque), « tapped », « tapped and attacking », « under your control », « with two (additional) +1/+1 counters on it », « return all enchantment cards from your graveyard to the battlefield », « from all graveyards », filtres « noncreature, nonland », « Aura or Equipment », « another target ». Une carte prise dans un autre cimetière arrive désormais sous le contrôle de son propriétaire sauf « under your control » (110.2). Par exemple Death's Duet, Evil Reawakened, Replenish, Yore-Tiller Nephilim, Retrofitted Transmogrant. **+66 cartes Commander « full »** (14 746 → 14 812), aucune baisse (PR 300).
- Capacités données entre guillemets : « Enchanted creature has "{T}: Draw a card." » (Ocular Halo), « Enchanted land has "…" » (Squirrel Nest, Caustic Tar), « Equipped creature gets +1/+1 and has "Whenever this creature attacks, …" » (Diamond Pick-Axe), « All Slivers have "…" » (Telekinetic Sliver). La capacité appartient à la créature ou au terrain qui la reçoit : c'est son contrôleur qui l'active. **+132 cartes Commander « full »** (14 614 → 14 746), aucune baisse (PR 301).
- Quantités partagées par tous les effets : « for each creature blocking it » (Elvish Berserker, Rabid Elephant), domaine (Gaea's Might, Planar Despair) et tous les décomptes déjà connus des effets statiques (« other creature you control », « opponent you have »…). Les bonus « Domain — … » sont lus. **+81 cartes Commander « full »** (14 533 → 14 614), aucune baisse (PR 299).
- Bonus temporaires lus par un seul lecteur général (`effects-pump.ts`) : le sujet (la créature elle-même, une ou plusieurs cibles, « any number of target creatures each », un groupe, « creatures target player controls »), le bonus (nombres ou X payé), les mots-clés gagnés, « can't be blocked / must be blocked this turn », la durée en tête ou en fin et les quantités « for each … » / « where X is … » se combinent. Par exemple Death Wind, Pedal to the Metal, Desperate Stand, Wail of War, Mutilate, Twigwalker. **+95 cartes Commander « full »** (14 438 → 14 533), aucune baisse (PR 298).
- Dépenser N (« Whenever you expend 4 », Bark-Knuckle Boxer, Junkblade Bruiser) et capacités retardées jusqu'à la fin du tour (« When that creature dies this turn », Blessed Defiance, A Good Day to Die ; « Whenever a creature dies this turn », Death Frenzy, Gnawing Crescendo). **+20 cartes Commander « full »** (14 418 → 14 438), aucune baisse (PR 297).
- Déclencheurs du cimetière : « Whenever one or more (creature) cards leave your graveyard » (Desecrated Tomb, Quintorius, Sela, Tormod), une seule fois pour les cartes qui partent ensemble ; « a land card is put into your graveyard from anywhere » (Skola Grovedancer). **+30 cartes Commander « full »** (14 388 → 14 418), aucune baisse (PR 297).
- Déclencheurs de blessures : « Whenever ~ deals damage » (Mourning Thrull, Exalted Angel), « enchanted creature deals damage » (Armadillo Cloak, Vampiric Link), « equipped creature deals combat damage » (Umezawa's Jitte), « deals combat damage to a creature » (Voracious Cobra), « to a player or planeswalker » (Guildpact Informant), « is dealt combat damage » (Wall of Essence), « an opponent is dealt noncombat damage » (Chandra's Spitfire), Tamanoa. Une seule fois pour des blessures simultanées (avec le total), même si la créature meurt de ces blessures. **+50 cartes Commander « full »** (14 338 → 14 388), aucune baisse (PR 296).
- Déclencheurs : recycler ou défausser une carte (un seul déclenchement par recyclage), défausser une carte d'un type (Waste Not), gagner ou perdre des PV « pour la première fois ce tour » (Vanguard Seraph), marqueurs +1/+1 mis sur la créature, marqueurs -1/-1 que vous mettez (Nest of Scarabs), « devient monstrueux » (Ember Swallower), entretien du contrôleur de la créature enchantée (Unstable Mutation, Cursed Land). **+59 cartes Commander « full »** (14 277 → 14 336), aucune baisse (PR 295).
- Déclencheurs sur les sorts lancés : avec kicker, depuis le cimetière ou l'exil, qui visent une de vos créatures ou un adversaire, avec cascade ou convocation, à aventure, non rouges, hors-la-loi, « instant, sorcery, or Wizard » ; deux conditions au même effet (« When you cast or cycle ~ », « a blue spell or an Island you control enters », « At the beginning of your upkeep and whenever… »). Par exemple Roost of Drakes, Danitha, Firespitter Whelp, Secrets of the Dead, les bâtons des Magus. **+65 cartes Commander « full »** (14 212 → 14 277), aucune baisse (PR 294).
- Vocabulaire du filtre d'objets, partagé par les effets et les déclencheurs : « nontoken » avec un contrôleur (« another nontoken creature you control »), « multicolored », « monocolored », « colorless », « historic », « basic land », « creature token you control », « with defender / shadow / double strike… », « with flying or reach », « with flying and haste », « Elf with flying ». Aussi les sorts lancés (« nonlegendary », « monocolored », « with mana value 3 or less ») et les cibles du cimetière (« nonlegendary creature card », « multicolored card », « with power 4 or greater »). Par exemple Ravnica at War, Clear a Path, Perimeter Captain, Vent Sentinel. **+69 cartes Commander « full »** (14 143 → 14 212), aucune baisse (PR 293).
- Conditions de déclenchement lues en pièces (`trigger-pieces.ts`) : moment (« during your turn »), sujet (« another creature you control with power 2 or less », « enchanted land », « one or more nontoken Vampires »), verbe et acteur se combinent librement. Par exemple Blight, Military Intelligence, Mayhem Devil, Abyssal Nightstalker, Cowardice. **+231 cartes Commander « full »** (13 912 → 14 143), aucune baisse (PR 292).
- Synonymes du parseur (`effects-synonyms.ts`) : les tournures équivalentes (« When ~ enters or dies » = deux déclencheurs, « one or two » = « up to two », « that card / that creature / those cards » = « it / them ») sont ramenées à la forme que les motifs lisent. **+79 cartes Commander « full »** (13 833 → 13 912), aucune baisse (PR 291).

### Outils
- Le bulk Scryfall (Oracle Cards) est gardé en cache dans `/mnt/project-files/donnees/` : les scripts de mesure ne le retéléchargent plus ; nouveau script `candidats-synonymes.mts` (PR 291).

## 2026-12-01 (PR 262 à 289)

Le moteur gère environ **13 700 cartes Commander en « full »** (lecture complète du texte Oracle) après la PR 285.

### Parties et interface
- « Voir la table », choix au clic, deux tas, vote, donjon et bande centrale (étape du tour au centre), contour lumineux des cartes jouables (PR 261, 270).
- Journal local des parties contre des bots, hors historique du groupe, pour relire et analyser les parties (PR 271).
- Journal de partie plus lisible : tour, noms de cartes, main du bot, texte Oracle (PR 280).
- Sylvan Library : étapes 1/2 et 2/2 dans les fenêtres de choix (PR 279).
- Spellskite : on peut changer la cible d'un sort à plusieurs cibles (PR 277).
- Contrôle du tour : le contrôleur garde la vue de sa propre main (PR 276).
- Bot : ne se fige plus face à une taxe d'attaque ni sur un blocage refusé (PR 278).
- Prompt moteur : commit, notions transverses, comptes Commander, effets uniques (PR 282, 283).

### Règles et cartes
- Normalisation de la lecture du texte Oracle : sujet joueur normalisé (PR 266-268), phrases découpées en condition et actions, nombres jusqu'à vingt (PR 288). Cinq familles d'effets en plus : +389 cartes (PR 285).
- Effets repris d'argentum-engine : mutation, station, fabrication, fusion, miracle, ninjutsu, grâce, complot, vitesse, copies de capacités (PR 263-265, 272, 273).
- Initiative, radiation, vitesse et capacités retardées sur la pile ; provocation de ses propres créatures ; ordre APNAP des effets « chaque joueur » (PR 274, 275).
- Marqueurs : charge, shield, étourdissement ; « tap all » / « untap all » (PR 269).
- Mal d'invocation : une créature qui l'a ne peut pas s'engager pour du mana (PR 286).
- Deck Captain America : toutes les cartes passent en « full » (PR 281, 284).
- Comprehensive Rules disponibles en local dans `docs/cr` (PR 287).

### Outils
- CI : la release « latest » est toujours la plus haute version (PR 262) ; `CLAUDE.md` documente le pipeline de lecture et la mesure sur toutes les cartes (PR 289).

## 2026-11-30 (PR 235 à 261)

- Le deck Lathril est entièrement géré (PR 247-249) ; les cartes du deck Fynn v2 le sont aussi (PR 238-244).
- Kicker et multikicker, commandant remplacé en main ou en bibliothèque (903.9b), mots-clés simples (prowess, exalted, bushido, écho, tempête…), surveillance, résurrection et persistance (PR 236, 237, 250, 251, 253).
- Bonus statiques conditionnels « as long as… », coûts supplémentaires, réductions de coût, actions retardées à la fin du tour, blessures de zone, préventions de blessures (PR 254-258).
- Capacité réflexe après un coût (603.12) (PR 260).
- Couches : calcul unique partagé entre les vues (PR 246) ; `reducer.ts` et `effects.ts` découpés par familles d'effets (PR 245).
- Import de deck : catégories « Creatures », « Lands »… reconnues (PR 239) ; couleurs réelles du Verger Exotique et de la Tour de commandement (PR 235).
- CI : l'installateur Windows n'est produit que sur `main` (PR 242).

## 2026-11-29 (PR 228 à 234)

- Correctifs : gel du jeu à l'arrivée de Jodah (PR 232), blessures d'Ancient Tomb et des capacités de mana avec effet (PR 228), affichage des capacités traduites, déguisement et rebond (PR 230).
- Khârn : obligation d'attaquer (508.1d) (PR 229).
- Journal : coût en PV des terrains, message de victoire, libellé des modes (PR 233).

## Avant le 2026-11-29

Voir l'historique Git et la page Releases.

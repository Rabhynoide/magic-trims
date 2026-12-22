# Morceaux manquants des cinq grosses familles (2026-12-20, moteur 167)

Classement produit par `scripts/outils/morceaux/classer.mts` (préconstruits de l'appli, `precon-oracle.json`). Relancer après chaque lot : `npx tsx scripts/outils/morceaux/classer.mts` (environ 30 s ; `--bulk` pour les cartes Commander du bulk Scryfall, `--familles a,b` pour d'autres familles, `--json` pour le détail par carte et par phrase).

## Lire le tableau

- **Seul** : cartes dont c'est le seul morceau manquant (elles passent « full » quand le morceau est écrit, pour les quantités c'est vérifié par substitution ; pour les autres morceaux, un morceau peut demander plusieurs motifs).
- **Part** : somme de 1 / (nombre de morceaux de la carte), pour classer les morceaux qui partagent leurs cartes avec d'autres.
- **Touchées** : toutes les cartes où le morceau apparaît.
- Les morceaux `q-…` sont trouvés par substitution : la quantité de la phrase est remplacée par « creature you control » (que le moteur lit) ; si la phrase devient lue, la quantité seule bloque, rangée par genre (« … this way », joueurs, historique du tour…). Sinon la phrase est rangée par sa structure (« any number of », « for each opponent, … that player », seuil variable…).
- Les règles des autres morceaux sont des expressions régulières (`MORCEAUX` du script), dans l'ordre : une phrase va au premier morceau qui correspond. Le classement est une estimation pour choisir les lots, pas une mesure ; la mesure reste `moteur-mesure`.

## Classement

521 cartes non « full » touchées (quantite-pour-chaque 174, quantite-egal-a 92, retour-cimetiere 109, modif-cout 72, dessus-bibliotheque 98).

| # | Morceau | Seul | Part | Touchées | Exemples |
|---|---|---|---|---|---|
| 1 | « any number of » : nombre libre de cibles ou de choix (`q-n-importe-combien`) | 31 | 36 | 43 | Aetherborn Marauder, Angelic Aberration, Armory Automaton, Boltbender |
| 2 | cimetière d'un autre joueur ou de tous (« from graveyards », « target player's graveyard », « each player returns … their graveyard ») (`gy-autre-joueur`) | 23 | 30 | 39 | Cairn Wanderer, Crypt Incursion, Endless Detour, Extract from Darkness |
| 3 | quantité d'un objet de l'événement ou désigné (« deals damage equal to its power to », « that spell's mana value ») (`q-objet-evenement`) | 16 | 16,3 | 17 | Alchemist's Talent, Dead Before Sunrise, Duskmantle Seer, Enchanter's Bane |
| 4 | lancer gratuitement une carte exilée, révélée ou d'un autre cimetière (« you may cast it / the exiled card without paying ») (`cout-gratuit-exil`) | 13 | 15,4 | 19 | Commander Spock, Djinn of Wishes, Evercoat Ursine, Intet, the Dreamer |
| 5 | bibliothèque : « reveal cards until … » (X cartes, type partagé, carte d'un type choisi) (`lib-jusqu-a`) | 13 | 15,3 | 18 | Bag of Tricks, Clifftop Lookout, Dack Fayden, Helping Hand, Fireflux Squad |
| 6 | filtre à seuil variable (« mana value less than or equal to Q », « power greater than Q », « total power X or less ») (`q-seuil`) | 13 | 14,3 | 16 | Betor, Ancestor's Voice, Dimension X Pizzasaur, Drown in the Loch, Hammerhead Tyrant |
| 7 | bibliothèque : meule puis reprise (« mill N … you may put … from among them », « then return … from your graveyard ») (`lib-meule-reprise`) | 13 | 14,3 | 16 | Barrowgoyf, Leyline Dowser, Lost Monarch of Ifnir, Millikin |
| 8 | quantité : joueurs comptés ou décompte chez un autre joueur (« opponent who … », « that player controls ») (`q-joueurs`) | 12 | 14,2 | 17 | Archfiend of Despair, Biomantic Mastery, Birth of the Imperium, Estinien Varlineau |
| 9 | quantité lue mais structure de phrase non lue (sujet, déclencheur, effet) (`q-autre`) | 11 | 13,3 | 16 | Alibou, Ancient Witness, Ancient Cornucopia, Animal Friend, Bribe Taker |
| 10 | cimetière : cibles multiples de types différents, filtre non lu (« target X card and up to one target Y card ») (`gy-cibles-multiples`) | 11 | 13,3 | 16 | Arden Angel, Haven of the Spirit Dragon, Ironsoul Enforcer, Jailbreak |
| 11 | décompte de l'effet précédent dans une autre structure (Parley « for each nonland card revealed this way », « for each of those tokens », « counters removed this way ») (`q-decompte-effet`) | 11 | 13,3 | 16 | Ambassador K'Ehleyr, Anowon, the Ruin Thief, Catti-brie of Mithral Hall, Cutthroat Negotiator |
| 12 | bibliothèque : dessus d'une carte révélé (« if it's a … card, put it onto the battlefield, otherwise … », « you may reveal it if ») (`lib-dessus-carte`) | 11 | 12 | 13 | Aid from the Cowl, Augury Adept, Coiling Oracle, Druidic Satchel |
| 13 | bibliothèque : prise parmi les cartes regardées (liste mixte, type partagé, total N or less, « tapped and attacking », suite) (`lib-prise`) | 10 | 11 | 12 | Acclaimed Contender, Ao, the Dawn Sky, Armored Skyhunter, Arthur, Marigold Knight |
| 14 | choix « at random » (carte, joueur ou adversaire au hasard) (`aleatoire`) | 10 | 10,5 | 11 | Arcane Bombardment, Chaos Defiler, Deadbridge Chant, Maddening Hex |
| 15 | cimetière : cartes mises au cimetière ce tour (« put there from the battlefield this turn », « left your graveyard this turn ») (`gy-ce-tour`) | 9 | 9,8 | 11 | Assimilate the Wounded, Captain N'ghathrod, Fell Shepherd, Gau, Feral Youth |
| 16 | bibliothèque : « top X cards » (quantité variable) et prises « X or less » (`lib-top-x`) | 9 | 9 | 9 | Belisarius Cawl, Emergent Woodwurm, Genesis Hydra, Jar of Eyeballs |
| 17 | quantité : filtre de permanents ou de cartes non lu (« artifact and/or enchantment », « Crabs, Oozes, and/or Horrors ») (`q-filtre`) | 8 | 11,8 | 16 | All That Glitters, Bighorner Rancher, Cradle of Vitality, Nettlecyst |
| 18 | quantité : objets ou valeurs de l'effet (« … this way ») (`q-this-way`) | 8 | 10,2 | 13 | Audacious Reshapers, Blood Tyrant, Ceaseless Conflict, Celeborn the Wise |
| 19 | choix fait par un autre joueur (« an opponent chooses », « of an opponent's choice », votes) (`choix-autre-joueur`) | 8 | 9,8 | 12 | Custodi Squire, Dawnbreak Reclaimer, Grave Sifter, Master of Ceremonies |
| 20 | coût des capacités activées (équiper, cyclage, boast, capacités d'un type de permanent ou du cimetière) (`cout-activees`) | 8 | 8,5 | 9 | Convergence of Dominion, Crown of Gondor, Dragonkin Berserker, Fluctuator |
| 21 | coût d'un mot-clé égal au coût de mana ou payer de la vie à la place (« The madness cost is equal to its mana cost », « pay life equal to … rather than ») (`q-cout-mana`) | 7 | 7,5 | 8 | Anrakyr the Traveller, Djinn Illuminatus, Falkenrath Gorger, K'rrik, Son of Yawgmoth |
| 22 | cimetière : mot-clé ou capacité donnés aux cartes du cimetière (unearth, retrace, flashback, « play lands from your graveyard », capacités activées) (`gy-mot-cle`) | 7 | 7,5 | 8 | Deeproot Historian, Ghost Ark, Lunar Hatchling, Solemn Doomguide |
| 23 | réduction ou hausse selon la cible du sort ou de la capacité (« spells that target a creature », « if it targets ») (`cout-cible`) | 6 | 8,5 | 11 | Helitrooper, Jubilant Skybonder, Killian, Ink Duelist, Kopala, Warden of Waves |
| 24 | marqueurs en nombre variable (« a number of +1/+1 counters … equal to », « distribute », « double the number », déplacer) (`q-marqueurs`) | 6 | 7,8 | 10 | Biogenic Upgrade, Canopy Gargantuan, First Responder, Grey Host Reinforcements |
| 25 | quantité : historique du tour ou de la partie (« this turn », « this game ») (`q-historique`) | 6 | 7,8 | 10 | Gyome, Master Chef, Impending Flux, Insatiable Hemophage, Lock and Load |
| 26 | cimetière : cartes de l'effet (« put into a graveyard this way », « revealed this way … into your graveyard ») (`gy-this-way`) | 5 | 9,6 | 17 | Augusta, Order Returned, Captain Kirk, Boldly Going, Consuming Aberration, Deadly Brew |
| 27 | quantité : valeur d'un objet désigné (« that card's mana value », « its base power », « the sacrificed permanent ») (`q-objet`) | 5 | 6,6 | 9 | Industrial Advancement, Jaws of Defeat, Mirkwood Elk, Shadow, Mysterious Assassin |
| 28 | bibliothèque d'un autre joueur ou de chacun (« each opponent's library », « target opponent exiles cards from the top ») (`lib-autre-joueur`) | 5 | 6,5 | 8 | Extractor Demon, Keen Duelist, Mindleecher, Pako, Arcane Retriever |
| 29 | cimetière : capacité de la carte depuis le cimetière (« return this card from your graveyard », « if ~ is in your graveyard ») (`gy-soi`) | 4 | 5,5 | 7 | Interceptor, Shadow's Hound, Jarad, Golgari Lich Lord, Master of Death, Skyfire Phoenix |
| 30 | décompte chez le joueur défenseur ou un autre joueur (« artifact defending player controls », « that player adds {C} for each artifact they control ») (`q-autre-joueur`) | 4 | 5 | 6 | Barret Wallace, Blinkmoth Urn, Killmonger, Ruthless Usurper, Mirrorwing Dragon |
| 31 | kicker ou mutation comptés (« for each time ~ was kicked », « times this creature has mutated ») (`q-kicker-mutation`) | 4 | 4,8 | 6 | Archipelagore, Auspicious Starrix, Batroc the Leaper, Orim's Thunder |
| 32 | bonus variable à un sujet composé ou à un groupe (« ~ and Drakes you control each get +X/+X », « each creature gets +1/+1 for each other creature that shares … ») (`q-groupe`) | 4 | 4,5 | 5 | Alandra, Sky Dreamer, Coat of Arms, Eidolon of Countless Battles, Nighthowler |
| 33 | « assign its combat damage as though it weren't blocked » et autres effets de combat (`q-sans-blocage`) | 4 | 4,5 | 5 | Bebop, Skull & Crossbones, Gollum, Obsessed Stalker, Siege Behemoth, Tymna the Weaver |
| 34 | « for each opponent / player, … that player » : une cible ou un choix par joueur (`q-par-joueur`) | 3 | 9,2 | 17 | Highcliff Felidar, Incite Rebellion, Sepulchral Primordial, Afterlife from the Loam |
| 35 | cimetière : condition ou déclencheur sur le cimetière (« N or more cards in your graveyard », « entered from a graveyard ») (`gy-condition`) | 3 | 4 | 5 | Case of the Shifting Visage, Desecrator Hag, Mission Briefing, Bygone Marvels |
| 36 | réduction filtrée non lue (face cachée, « with power 4 or greater », condition « if … ») (`cout-filtre`) | 3 | 3,8 | 5 | Avenge, Goreclaw, Terror of Qal Sisma, Valiant Changeling, Obscuring Aether |
| 37 | réduction du prochain ou du premier sort (« the next spell you cast this turn », « the first … each turn ») (`cout-prochain`) | 3 | 3,5 | 4 | Kadena, Slinking Sorcerer, Kaza, Roil Chaser, Spellbinding Soprano, Panoptic Projektor |
| 38 | nombre de cibles variable (« up to X target … », « for each of up to X targets ») (`q-x-cibles`) | 3 | 3,5 | 4 | Martok, Hero of the Empire, Midnight Arsonist, Rot Hulk, Smoke Spirits' Aid |
| 39 | « for each opponent who does / player who chose … » : effet par joueur selon son choix (`q-joueur-qui`) | 2 | 5,2 | 9 | Braids, Arisen Nightmare, Tempting Contract, Seize the Spotlight, Tempt with Bunnies |
| 40 | « for each … this way, its controller … » : effet par objet touché, fait par son contrôleur (`q-objet-controleur`) | 2 | 4,2 | 7 | Terastodon, Unexplained Absence, Chaos Mutation, Disorienting Choice |
| 41 | quantité : mana dépensé ou non dépensé (« {S} spent », « unspent mana ») (`q-mana`) | 2 | 3 | 4 | Cataclysmic Prospecting, Muzzio, Visionary Architect, Omnath, Locus of the Void, Search for Glory |
| 42 | cimetière : « from your hand or graveyard », « library and/or graveyard » (`gy-main-ou-cimetiere`) | 2 | 3 | 4 | Dread Tiller, Riveteers Confluence, Nahiri, the Lithomancer, Unification |
| 43 | coût lié au commandant ou à la zone de commandement (eminence, « for each time it's been cast ») (`cout-commandant`) | 2 | 3 | 4 | The Ur-Dragon, Visions of Glory, Myth Unbound, The Ur-Sphinx |
| 44 | « the difference » : écart entre joueurs ou valeurs (`q-difference`) | 2 | 2 | 2 | Boreas Charger, Tales of the Ancestors |
| 45 | quantité : calcul (« plus », « minus », « the difference », « whichever is greater ») (`q-calcul`) | 2 | 2 | 2 | Crackling Drake, Prophet of the Scarab |
| 46 | quantité : couleurs d'un sort ou d'une carte (« of its colors ») (`q-couleurs`) | 2 | 2 | 2 | Knight of New Alara, Ramos, Dragon Engine |
| 47 | dé ou pièce (« roll a d6 … equal to the result », « for each flip ») (`q-de`) | 1 | 3,5 | 7 | Bucknard's Everfull Purse, Arcane Endeavor, Grave Endeavor, Reckless Endeavor |
| 48 | lancer gratuitement sous un seuil de valeur de mana (« with mana value X or less », « lesser mana value », « total mana value N or less ») (`cout-gratuit-seuil`) | 1 | 2,7 | 5 | Bloodthirsty Adversary, Finale of Promise, Primeval Spawn, Rod of Absorption |
| 49 | lancer gratuitement « any number of spells » ou plusieurs cartes exilées (`cout-gratuit-n`) | 1 | 2,3 | 4 | Ignite the Future, Aetherflux Conduit, Extract Power, Fevered Suspicion |
| 50 | lancer gratuitement une copie (« cast the copy », « copy each card exiled ») (`cout-gratuit-copie`) | 1 | 2,2 | 4 | Flawless Forgery, Psionic Ritual, Spelltwine, Surge to Victory |
| 51 | blessures réparties (« divided as you choose among … targets ») (`q-repartition`) | 1 | 1 | 1 | Ravenous Gigantotherium |
| 52 | bibliothèque : phrase de tête seule, la suite non lue est dans une autre phrase (« Reveal the top four cards of your library. ») (`lib-tete-seule`) | 0 | 4,8 | 13 | Aethermage's Touch, Creative Technique, For the Ancestors, Genesis Wave |
| 53 | bibliothèque : exil face cachée, piles, « as many times as you choose » (`lib-face-cachee`) | 0 | 2,1 | 5 | Abstract Performance, Dance with Calamity, Expert-Level Safe, Kayla's Music Box |

Phrases d'autres familles sur les mêmes cartes (elles bloquent aussi) : autre 33, exil 13, quantite-x 10, actions-motscles 9, pioche-pv-variantes 9, capacites-conferees 8, jetons-variantes 8, remplacement-prevention 7….

## Brique « quantité » unique (« pour chaque », « égal à », « X, où X est »)

- Phrases dont la quantité est le seul morceau manquant (test par substitution) : 133 (pour chaque 51, égal à 44, où X est 37, le nombre de 1).
- Cartes débloquées si toutes ces quantités étaient lues : **81**, dont 35 hors des familles visées (Academy Elite, All That Glitters, Arbor Adherent, Archfiend of Despair, Ascendant Acolyte, Audacious Reshapers, Bighorner Rancher, Biomantic Mastery, Birth of the Imperium, Blood Tyrant, Bloodtithe Harvester, Boss's Chauffeur…).
- Dont cartes dont chaque quantité est déjà lue par un autre lecteur (fusion seule, sans nouveau décompte) : **5** (All That Glitters, Bighorner Rancher, Eumidian Hatchery, Nettlecyst, Renewed Solidarity).
- Genres de quantités à écrire : objets ou valeurs de l'effet (« … this way ») 19 ; résultat d'un dé (« that result », « the other result ») 7 ; valeur d'un objet désigné (« that card's mana value », « its base power », « the sacrificed permanent ») 15 ; joueurs comptés ou décompte chez un autre joueur (« opponent who … », « that player controls ») 20 ; historique du tour ou de la partie (« this turn », « this game ») 14 ; mana dépensé ou non dépensé (« {S} spent », « unspent mana ») 13 ; couleurs d'un sort ou d'une carte (« of its colors ») 2 ; calcul (« plus », « minus », « the difference », « whichever is greater ») 5 ; filtre de permanents ou de cartes non lu (« artifact and/or enchantment », « Crabs, Oozes, and/or Horrors ») 38.
- Phrases des familles visées où la quantité ne se lit pas non plus hors contexte, en plus d'un autre morceau (indication, souvent « its power » sans cible) : 122.

## À retenir (lots conseillés, par gain)

1. **Lancer gratuitement** (`cout-gratuit-*`) : lot 1 fait (brique `castFree`, moteur 167 : 38 → 16 cartes seules). Restes : « play » (terrains compris : Djinn of Wishes, Evercoat Ursine), permissions durables (« for as long as it remains exiled » : Kheru Spellsnatcher, Intet), « If you do, … » après le lancer (Smuggler's Buggy), « total mana value N or less » (Primeval Spawn, Rod of Absorption), copies lancées (Flawless Forgery, Spelltwine), chaque adversaire exile « until » (Fevered Suspicion).
2. **Quantités à écrire** (`q-joueurs`, `q-this-way`, `q-filtre`, `q-historique`, `q-objet`, `q-mana`…, 81 cartes dont toutes les phrases ne bloquent que par leur quantité, 35 hors des cinq familles) : la brique « quantité » unique ne vaut que si elle apporte de nouveaux décomptes ; la fusion seule des lecteurs (`countOf`, `quantityOf`, `parseXValue`, `parseCount`) n'en débloque que 5. **Lot 1 fait (moteur 195, PR 913, +214 Commander)** : tout nombre tiré de l'état de la partie (zones, joueurs, historique du tour, maximum, moitié, « minus »…) passe par `parseNombre` (`statics-decomptes.ts`) ; restent 26 cartes des préconstruits et 204 du bulk bloquées par leur seule quantité, presque toutes sur un **objet de la résolution** : « that card's / artifact's mana value » d'une cible précédente (Hoard-Smelter Dragon, Disaster Radius), blessures en excès, « tapped / revealed / devoured this way », résultat de dé, carte exilée. Lot 2 proposé : ces valeurs, dans `spell-exec/context.ts`.
3. **Dessus de la bibliothèque** (`lib-*`, 62 cartes seules ; lot 2 fait, moteur 168 : 61 → 36 seules) : « reveal cards until … », meule puis reprise, dessus d’une carte révélé, prises mixtes, « top X cards », bibliothèque d’un autre joueur.
4. **« any number of »** (31 seules, 43 touchées) : nombre libre de cibles ou de choix. Lot 1 fait (moteur 169, +18 Commander) ; restes : flicker multiple, Auras et Équipements attachés en nombre, « with different powers », répartitions « up to that many ».
5. **Cimetière d'un autre joueur ou de tous** (23 seules, 39 touchées ; lot 1 fait, moteur 170 : 23 → 15 seules, +15 Commander ; restes : suite « If it's a … card » sur la carte choisie, terrain pris dans un cimetière, deux cibles du même cimetière), puis cibles multiples de types différents (11).
6. **Quantité d'un objet de l'événement** (« deals damage equal to its power to », 16) et **seuils variables** (« mana value less than or equal to Q », 13). Lot 1 fait (moteur 171, +16 Commander : brique `threshold` du filtre ; 16 → 12 et 13 → 8 seules) ; restes : seuil des cartes de cimetière, quantités relatives à la cible (« its controller's graveyard »), « If you return a nonland card … this way », sommes « plus », « choose another target player ».

# État du moteur et des chantiers

Dernière mise à jour : 2026-12-17. **20 027 cartes Commander « full »** (moteur 105, deck Jorn lot 2 ; bulk du 11/12 et suivants, mesuré par la CI à chaque PR). Les totaux et le détail de chaque lot (puces d'une à cinq lignes du 08 au 17/12) sont dans [`archives/reprises-2026-12-08-a-17.md`](archives/reprises-2026-12-08-a-17.md) ; les PR et `changelog.d/` les redisent.

**Règle de mise à jour : une PR ajoute UNE ligne (≤ 300 caractères) au tableau ci-dessous** (qui, quand, moteur, PR, total « Commander full » avant → après, reste éventuel) ; le détail va dans la PR et `changelog.d/`, pas ici. Quand le tableau dépasse ~12 lignes, déplacer les plus anciennes en bas de l'archive.

## Derniers lots

| Date | Lot | Moteur | Total full | Reste notable |
|---|---|---|---|---|
| 19/12 | Récap de fin de partie + stats par joueur/deck dans l'historique (Sonnet) : `core/src/recap.ts` (compteurs de blessures aux joueurs, auteur de l'élimination = dernier joueur qui l'a blessé, plus gros tour, carte MVP) ; aucune règle changée | 130 | inchangé | idées suivantes de Rémi : revanche, replay, table précon aléatoire |
| 18/12 | Baldin, simples (Sonnet) : blessures de combat selon l'endurance (Baldin, Bark of Doran, Bill the Pony), « can't lose the game » (Platinum Angel, Herald), Tataru Taru, Cut a Deal, Conformer Shuriken, Brave the Elements, Grand Abolisher, Claim Jumper, Archaeomancer's Map, Assemble the Players ; couleur en tête de phrase corrigée (13 cartes relues) | 136 | 20 492 → 20 529 | campagne Baldin à relancer sur le PC du user |
| 18/12 | Baldin, délicates (Opus, PR 818) : Anti-Venom (« if he was cast », blessures → marqueurs sur lui, 615.5/615.12), Continue? (jusqu'à 4 cartes mortes ce tour), Rolling Stones (seigneur « can attack as though … defender ») | 135 | 20 488 → 20 492 | 15 cartes simples dans un autre fil |
| 18/12 | Restes simples de #73 #75 #77 (Sonnet) : « counter that spell or ability unless its controller pays » (Frost Titan, Diffusion Sliver), « put it on the bottom / third from the top » à la mort (Murderous Rider, Enigma Sphinx), « put that card onto the battlefield » (Disa, The Reaper, It That Betrays), Cloud (Équipement à l'arrivée) | 134 | 20 475 → 20 489 (+14) | Avacyn / Marchesa / Resurrection Orb / Desert Warfare (retour « à la prochaine étape de fin » : fil Opus), Unsettled Mariner (« you » ciblé), Colossal Grave-Reaver, Heralds, Next of Kin |
| 18/12 | Toph, the First Metalbender, cartes simples (Sonnet) : terrapliage (earthbend, 701.66), tuteurs (Brightglass, Moonsilver Key, Scapeshift, Urza's Saga), Winter Orb (502.3), Voice of Victory, Ethersworn Canonist, Bumi Unleashed (combat en plus), crime (700.13) ; 20 / 20 full | 133 | 20 473 Commander full (+63) | « whenever a player earthbends » (701.66b) non émis |
| 18/12 | Surveil #93 (Sonnet) : B'Elanna Torres, Scrapper (« Surveil 2, then you may reveal… draw / marqueurs ») ; reste River Song | 132 | +1 (PR 814) | suite : restes de #73 #75 #77 #94 |
| 18/12 | Mort / quitte le champ et autres conditions, restes de #73 et #75 (Sonnet, PR 812) : « dies or is put into exile », cartes mises au cimetière « from anywhere », propriétaire autre, activations d'adversaire, permanents retournés ; correctif : départ en exil d'un permanent avec « leaves » | 131 | 20 386 → 20 411 | #73 : Avacyn, Hateful Eidolon, Slurrk, Reyhan, Cass, Gerrard, Scrap Trawler, Disa, Desert Warfare… ; #75 : Klaw / Prosper (jouer depuis l'exil), jetons créés, combat, ciblage |
| 18/12 | Écarts #231 (Opus, PR 813) : 502.3 « you may choose not to untap » décidé pendant l'étape de dégagement (question au contrôleur, menu = réponse d'avance) | 130 | inchangé | suite de #231 dans le même fil |
| 18/12 | Écarts #231 (Opus, PR 811) : Norn's Annex, {W/P} de la taxe d'attaque payé en PV au choix du joueur (sélecteur du panneau d'attaque, 107.4f) | 129 | inchangé | suite de #231 dans le même fil |
| 18/12 | Arrivée, restes de l'issue #77 (Sonnet, PR 808) : « enters from a graveyard », Linvala (plus de vie / plus de créatures), Garna, Bladewing (« Dragon permanent card »), Alharu | 128 | 20 371 → 20 383 | #77 : Kang et Rendmaw (goad durable), Tri-Sentinel, Elena, Ferrafor, Setzer (jeton Véhicule), U.S.S. Defiant, Cloud, Frenzied Fugue… |
| 18/12 | Écarts #231 (Opus, PR 810) : « you may search … then shuffle » refusable sans mélange quand la bibliothèque a une carte connue (Demolition Field, Path to Exile, 701.23) | 127 | 20 374 → 20 374 | suite de #231 dans le même fil |
| 18/12 | Écarts #231 (Opus, PR 809) : « another target » après une première cible (115.3) refuse un objet déjà ciblé (sorts à deux cibles, morsure « to another target creature ») | 126 | sans changement (8 lectures changées) | suite de #231 dans le même fil |
| 18/12 | Écarts #231 (Opus, PR 807) : réductions de coût colorées (118.7, 601.2f) : Morophon sur les hybrides, Edgewalker, « cost {R} less » qui retombe sur le générique | 125 | +3 (mesure CI) | suite des écarts de #231 dans le même fil |
| 18/12 | Monarque, restes de l'issue #94 (Sonnet, PR 806) : « whenever you / an opponent becomes the monarch », Archivist of Gondor, Ginger (Gingerbrute), Loot Dispute, Forth Eorlingas!, Fall from Favor, Regal Sliver, Knights of the Black Rose | 124 | 20 363 → 20 371 | Tamiyo Upriser Crowned, Champions of Minas Tirith, Archon of Coronation, Fealty to the Realm, Coin of Fate, Hama Pashar (#94 ouverte) |
| 18/12 | Toph, délicates (Opus, PR 805) : Liquimetal Torque (« becomes an artifact in addition », couche 4, aussi Memnarch, Argent Mutation…), Roaming Throne (type choisi en plus, déclenchement de plus), Gogo (copie « If you do », « each get … and attack this turn if able ») | 123 | 20 353 → 20 362 | 20 cartes simples du deck dans un autre fil |
| 18/12 | Signalements Discord #796-#799 (Sonnet) : couleurs des cartes à double face sans `colors` (Jorn, Boreal Outrider), Ugin's Labyrinth {C}{C} avec empreinte ; #798 et #799 = comportement correct | 122 | 20 319 → 20 319 | aucun |
| 18/12 | Rakdos, délicates, lot 2 (Opus, PR 801) : Ardyn, Abyssal Harvester, Mirror March (copies), The Darkness Crystal, Valgavoth (exil au lieu du cimetière, cartes liées jouables en PV), Captive Audience, Krark, Impulsive Maneuvers | 121 | 20 308 → 20 319 | 9 cartes délicates « full » ; cartes simples dans un autre fil ; remplacement d'une source détruite en même temps (`ecarts.md`) |
| 18/12 | Rakdos, délicates, lot 1 (Opus, PR 800) : brique pile ou face `pile-ou-face.ts` (Krark's Thumb, déclencheur « whenever you win a coin flip ») | 119 | 20 306 → 20 308 | 8 cartes délicates du deck dans la PR suivante ; cartes simples dans un autre fil |
| 18/12 | Deck Rakdos, the Showstopper, cartes simples (Sonnet) : pile ou face (pièce par créature, jusqu'à perdre, trois pièces, Planar Chaos), seigneur par liste de sous-types, castWhen + réduction par PV perdus, Kardur (provocation de groupe), Desecration Demon, Tide of War | 120 | 20 308 → 20 342 | deck 100 % avec le fil délicat (PR 800 + suivante) |
| 18/12 | Elas il-Kor, simples (Sonnet, PR 795) : « can't be regenerated » (82 cartes relues), Damn, Fell the Mighty, Dark Confidant, recyclage d'un rituel, Deathbringer Liege, Starseer Mentor, Moira, Lurrus, Priest of Forgotten Gods, Defiler of Faith | 117 | 20 273 → 20 307 | Ocelot Pride et Teysa Karlov (Opus, autre fil) ; campagne 40 parties à lancer sur le PC |
| 18/12 | Deck Elas il-Kor, cartes délicates (Opus, PR 794) : Teysa Karlov (déclenchement de plus sur une mort, Teysa morte en même temps comprise), Ocelot Pride (« if you have the city's blessing », bénédiction dès le 10e permanent, copies des jetons arrivés ce tour) | 117 | 20 266 → 20 273 | 10 cartes simples du deck dans un autre fil |
| 18/12 | Undead Unleashed, simples (Sonnet) : quantités « cartes du cimetière du joueur ciblé », moitié arrondie, Aetherspouts (haut/bas), retour au hasard, réduction de coût par exil (Gorex), Gisa and Geralf, exil « this way », Curse of Unbinding, Ghouls' Night Out | 116 | 20 243 → 20 266 | deck Undead Unleashed 100 % ; campagne 40 parties à lancer sur le PC |
| 18/12 | Undead Unleashed, délicates (Opus, PR 792) : Zombie noir « in addition », exil de X cibles + copies 4/4, blessures de combat → meule (614.1a), « from their library », Shadow Kin | 115 | 20 236 → 20 243 | 13 cartes simples dans un autre fil |
| 18/12 | Deck Wilhelt, cartes simples (Sonnet) : délabrement, seigneurs « Other Zombie », terrains aux noms différents (comptage corrigé), Gravecrawler, Rooftop Storm, déclenchement par lot, Pièces, sacrifice de Zombies | 114 | 20 180 → 20 236 | deck 100 % une fois la PR 790 fusionnée |
| 18/12 | Deck Wilhelt, cartes délicates (Opus, PR 790) : copie « sauf 4/4 Zombie noir » (types de créature remplacés), copie de la carte ciblée exilée, copies de la créature sacrifiée, « and you scry X », Victimize | 113 | 20 176 → 20 180 | 17 cartes simples du deck dans un autre fil |
| 18/12 | Deck Rograkh & Ardenn, cartes simples (Sonnet) : Équipements attachés par effet, coûts et vitesse d'équipement, protection contre les créatures, recherche d'un Équipement, Sunforger, Akiri, Baird | 112 | 20 133 → 20 176 | deck Rograkh & Ardenn terminé à 100 % avec Andúril |
| 18/12 | Deck Rograkh & Ardenn, carte délicate (Opus) : Andúril, jetons « instead » engagés et attaquants si la créature équipée est légendaire | 111 | 20 132 → 20 133 | 20 cartes simples du deck dans un autre fil |
| 17/12 | Deck Tidus, cartes délicates (Opus) : proliférer deux fois, coût « remove N counters from among … », prévention → marqueurs, mana triple | 109 | 20 027 → 20 050 | cartes simples du deck dans un autre fil |
| 17/12 | Deck Tidus, cartes simples (Sonnet) : déclencheurs de marqueurs, mots-clés à la mort, coût alternatif par sacrifice, mana « prochain sort », verrou de points de vie | 110 | 20 050 → 20 131 | deck Tidus terminé à 100 % |
| 16/12 | Deck Jorn, God of Winter, cartes simples (Sonnet) | 105 | 20 004 → 20 027 | deck à 100 % avec le lot délicat |
| 16/12 | Deck Jorn, cartes délicates (Opus, PR 771) | 104 | 19 987 → 19 997 | — |
| 16/12 | Filtre neige (Opus, PR 766) | 103 | 19 963 → 19 986 | le mana {S} est payé comme du générique |
| 16/12 | Deck Thrun, Breaker of Silence (Sonnet, PR 765) | 101 | 19 937 → 19 963 | deck à 100 % |
| 16/12 | Deck Ulalek, Fused Atrocity, délicates (Opus, PR 758) et simples (Sonnet, PR 759) | 98-99 | 19 880 → 19 938 | deck à 100 % |
| 13/12 | Deck Tyranid Swarm (Opus PR 750 + Sonnet) | 95-96 | 19 830 → 19 879 | deck à 100 % |
| 13/12 | Deck Atraxa Plainswalker (Sonnet, PR 739) ; analyse partie de bots (PR 736) | 93-94 | 19 828 → 19 830 | — |
| 13/12 | Decks Commodore Guff, The Prismatic Bridge (simples + délicates, PR 725) | 89-92 | 19 726 → 19 824 | — |
| 13/12 | Copie sacrifiée (PR 723), capacités retardées d'une copie de sort (PR 722) | 87-88 | inchangé | — |
| 12/12 | Decks Grand Larceny, Mutant Menace, Sefris (simples + délicates) | 77-85 | 19 573 → 19 709 | voir l'archive |

## File de travail suivante (proposée, par rendement décroissant)
1. **Longue traîne « unless … pay »** (~100 cartes bloquées seules, 1 à 3 par motif) : rentable seulement par motif groupé (voir la section dédiée).
2. **Goad** : « for the rest of the game », « for as long as you control » (jetons de Rendmaw, Nettling Nuisance, Life of the Party), « Goaded creatures … can't block », « Whenever a goaded creature attacks ».
3. **Initiative / donjon** : variantes restantes (voir « Monarque et goad »).
4. **« can block an additional creature »** (~27 cartes) : demande un modèle à plusieurs attaquants par bloqueur dans `combat.blockers` (aujourd'hui `Record<bloqueur, attaquant>`).
5. **« assigns combat damage equal to its toughness »** (21) et **« as though it weren't blocked »** (15).
6. **« You may choose not to untap »** (~41, choix du joueur) et exert (~11).
7. Vérifier à l'écran (par le user) les badges d'effets temporaires (PR 324) et les menus (PR 322) ; corriger ce qui cloche.

**Jeu en ligne et signalement des bugs (terminés, 2026-12-10, PR 533 à 557 + nettoyage final)** : serveur maison Docker (central + 2 tables, bots pilotés par l'appli, vote, traductions, mises à jour par Watchtower, `/admin`), Cloudflare arrêté, bouton « Signaler un bug » → forum Discord → issues `a-verifier`. Tout (décisions, code, réglages, pièges, restes) : `docs/serveur-maison.md` et `docs/discord-forum.md`. À surveiller en usage réel ; le relais forum et le webhook des bugs n'avaient pas encore traité de vrai post au 2026-12-10.

**Hors file (Opus, avec le user)** : remplacement / prévention (suite ci-dessus), animer / couches, portes / Rooms. Avant de choisir, relire les « Restes » de chaque famille ci-dessous (une longue traîne signifie qu'il vaut mieux passer à autre chose) et mesurer (`CLAUDE.md`).

## Bots et vitesse du moteur (résumé ; détail : [`archives/bots-et-vitesse.md`](archives/bots-et-vitesse.md))
- Bots : `npm run bots` (bot contre bot, replays `.jsonl.gz`, `--ia simple|evalue|recherche|test`) ; niveaux facile / moyen / difficile / expert (`ia/niveaux.ts`, recherche `ia/recherche.ts`) ; campagne `scripts/bots/campagne.mts` (jamais complète par un Claude, voir `CLAUDE.md`).
- Vitesse (PR 414-418, #670) : un état passé au bot (`chooseBotAction`) est gelé, rien ne le modifie en place ; une portée de couches n'enveloppe que du code qui ne modifie rien que les couches lisent ; restes chiffrés (structuredClone ≈ 13 %, essais à blanc ≈ 7 %) dans l'archive.

## Mac (installateur .dmg non signé)

CI : job `installateur-mac` (macos-latest, après le job Windows) construit un .dmg universel non signé et l'ajoute à la release `v0.1.<n>`. Sur Mac l'appli ne se met pas à jour toute seule : `main/updater.ts` interroge l'API GitHub et le bandeau (`UpdateBanner`) ouvre la page de la release. Procédure joueur et vérifications pour un ami Mac : `docs/mac.md`. Jamais testé sur un vrai Mac (premier essai à faire par un ami). Reste possible : signature + notarisation (compte Apple 99 $/an) pour une vraie mise à jour auto.

## Synchronisation des decks avec un site (13/12)
- Lien gardé sur le deck (`SavedDeck.sourceUrl`) pour **Archidekt** (API publique) et **deckstats.net** (export texte `?export_txt=1`, lecture non vérifiée en réel : le site renvoyait 403 depuis le conteneur). Relecture au lancement (toast si changé) et bouton « Synchroniser » dans « Modifier », avec liste des ajouts/retraits (`core/src/deck/sync.ts`).
- **Moxfield** : pas d'API publique (accès sur demande, Cloudflare) ; on ne contourne pas, import par export texte. Reste : demander l'accès API à Moxfield (support@moxfield.com / leur Discord), puis ajouter un cas dans `fetchDeckFromLink`.

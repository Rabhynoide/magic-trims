# Règles officielles (Comprehensive Rules) : état du moteur

**Texte officiel en local** : les Comprehensive Rules complètes sont dans `docs/cr/` (une section par fichier : `docs/cr/603.md`). Ne lire que la section utile via `docs/cr/INDEX.md` ou `grep -rn "^616.1" docs/cr/`, plutôt que le web ou la mémoire. Mise à jour : `node scripts/regles-cr.mjs`.

Audit du 2026-11-29, `packages/core` sur `main` (2e passage après PR #210 : lignes de combat, batailles, ordre des déclencheurs et rebond remises à jour). **Exigence du user : tout ce qui est implémenté doit respecter les règles complètes actuelles.** Avant d'ajouter un effet, lire la ligne de la section concernée : elle dit où est le code et quel écart connu éviter d'aggraver.

**Écarts à traiter** : la liste des approximations ouvertes, regroupées par famille avec gravité et coût, est dans [`connaissances/ecarts.md`](connaissances/ecarts.md) ; la colonne « Écart » ci-dessous reste le détail par règle.

Statut : **R** respectée · **P** partielle · **A** absente. Une issue GitHub (`bug`, `area: engine`) existe pour chaque écart important (colonne Issue). Fichiers dans `packages/core/src/` ; `red.` = `reducer.ts` et ses modules `reducer-*.ts` (voir `reference.md` du skill `moteur-motif`).

Principe de conception à garder en tête : les actions hors timing sont toujours refusées (le réglage `enforceRules` et le jeu manuel ont été retirés, issue #468). Les choix du joueur sont parfois remplacés par un automatisme : c'est la source de la plupart des écarts.

## Sections (un fichier chacune : ne lire que la section utile)

| Section | Fichier | Lignes |
|---|---|---|
| Tours, phases, étapes (500 à 514) | `docs/regles/tours-phases-etapes.md` | 10 |
| Priorité et pile (117, 405, 601 à 608) | `docs/regles/priorite-et-pile.md` | 36 |
| Déclencheurs (603) | `docs/regles/declencheurs.md` | 33 |
| Actions d'état (704) | `docs/regles/actions-d-etat.md` | 12 |
| Combat (506 à 511) | `docs/regles/combat.md` | 53 |
| Mana et coûts (106, 107, 118, 202) | `docs/regles/mana-et-couts.md` | 51 |
| Remplacement, prévention, couches (613 à 616) | `docs/regles/remplacement-prevention-couches.md` | 16 |
| Zones (400 à 404, 110, 111, 400.7) | `docs/regles/zones.md` | 4 |
| Commander (903) et multijoueur (800) | `docs/regles/commander-et-multijoueur.md` | 10 |
| Mots-clés (702) : lus ou non (sondage du 2026-11-29) | `docs/regles/mots-cles.md` | 0 |
| Effets repris d'argentum-engine (PR #263) | `docs/archives/effets-repris-d-argentum-engine.md` (archivé) | 60 |
| Deck Captain America, Team Leader | `docs/regles/deck-captain-america-team-leader.md` | 24 |
| Deck Creative Energy (Satya, Aetherflux Genius, PR 372) | `docs/regles/deck-creative-energy.md` | 12 |
| Deck Ahoy Mateys (Admiral Brass, Unsinkable : cartes simples et délicates) | `docs/regles/deck-ahoy-mateys.md` | 26 |
| Deck Tyranid Swarm (The Swarmlord : cartes simples) | `docs/regles/deck-tyranid-swarm.md` | 6 |
| Deck Planeswalker Party (Commodore Guff, PR 375) | `docs/regles/deck-planeswalker-party.md` | 10 |
| Deck Quandrix Unlimited (Zimone, Infinite Analyst, PR 377) | `docs/regles/deck-quandrix-unlimited.md` | 9 |
| Deck From Cute to Brute (Esika, God of the Tree, PR 400) | `docs/regles/deck-from-cute-to-brute.md` | 10 |
| Deck Delina, Wild Mage (cartes simples, PR 409) | `docs/regles/deck-delina-wild-mage.md` | 10 |
| Deck Pantlaza, Sun-Favored (cartes simples) | `docs/regles/deck-pantlaza.md` | 10 |
| Deck Blast from the Past (Sarah Jane Smith et The Fourth Doctor, PR 429) | `docs/regles/deck-blast-from-the-past.md` | 11 |
| Deck Hail, Caesar (Caesar, Legion's Emperor, PR 461 et suivantes) | `docs/regles/deck-hail-caesar.md` | 17 |
| Deck Child of Alara (PR 462) | `docs/regles/deck-child-of-alara.md` | 8 |
| Deck Nekusar, the Mindrazer (cartes délicates, PR 839) | `docs/regles/deck-nekusar-delicates.md` | 4 |
| Deck Sefris of the Hidden Ways (cartes délicates) | `docs/regles/deck-sefris-delicates.md` | 5 |
| Deck Blech, Loafing Pest (cartes délicates : Pest Infestation) | `docs/regles/deck-blech-delicates.md` | 4 |
| Deck Blech, Loafing Pest (cartes simples : rejeton, dévorer, X en coût supplémentaire) | `docs/regles/deck-blech-simples.md` | 11 |
| Deck Baldin, Century Herdmaster (cartes délicates) | `docs/regles/deck-baldin-delicates.md` | 4 |
| Deck Baldin, Century Herdmaster (cartes simples) | `docs/regles/deck-baldin-simples.md` | 13 |
| Deck Toph, the First Metalbender (cartes simples : terrapliage 701.66) | `docs/regles/deck-toph-simples.md` | 14 |
| Deck Mutant Menace (cartes délicates) | `docs/regles/deck-mutant-menace-delicates.md` | 7 |
| Deck Commodore Guff (cartes simples) | `docs/regles/deck-commodore-guff-simples.md` | 10 |
| Deck Mutant Menace (cartes simples) | `docs/regles/deck-mutant-menace-simples.md` | 18 |
| Deck Grand Larceny (cartes simples) | `docs/regles/deck-grand-larceny-simples.md` | 11 |
| Deck Grand Larceny (cartes délicates) | `docs/regles/deck-grand-larceny-delicates.md` | 7 |
| Deck The Prismatic Bridge (cartes délicates) | `docs/regles/deck-prismatic-bridge-delicates.md` | 14 |
| Deck The Prismatic Bridge (cartes simples) | `docs/regles/deck-prismatic-bridge-simples.md` | 8 |
| Deck Rin and Seri, Inseparable (cartes simples) | `docs/regles/deck-rin-and-seri-simples.md` | 9 |
| Deck Ulalek, Fused Atrocity (cartes délicates) | `docs/regles/deck-ulalek-delicates.md` | 6 |
| Deck Ulalek, Fused Atrocity (cartes simples) | `docs/regles/deck-ulalek-simples.md` | 7 |
| Deck Thrun, Breaker of Silence | `docs/regles/deck-thrun.md` | 8 |
| Deck Jorn, God of Winter (cartes simples) | `docs/regles/deck-jorn-simples.md` | 1 |
| Deck Jorn, God of Winter (cartes délicates) | `docs/regles/deck-jorn-delicates.md` | 5 |
| Deck Tidus, Yuna's Guardian (cartes délicates) | `docs/regles/deck-tidus-delicates.md` | 4 |
| Deck Atraxa, Praetors' Voice (cartes simples : toxique, Norn's Decree, Skrelv) | `docs/regles/deck-atraxa-praetors-voice-simples.md` | 8 |
| Deck Tidus, Yuna's Guardian (cartes simples) | `docs/regles/deck-tidus-simples.md` | 7 |
| Deck Nekusar, the Mindrazer (cartes simples : Winds of Change, Wheel and Deal, Razorkin Needlehead, Kederekt Parasite, Valgavoth, Ob Nixilis, Crawlspace, Snapcaster Mage…) | `docs/regles/deck-nekusar-simples.md` | 10 |
| Deck Kaalia of the Vast (cartes simples : Master of Cruelties, Kaya's Guile, Dawn Charm, Crackling Doom, Geode Golem, Sephara…) | `docs/regles/deck-kaalia-simples.md` | 17 |
| Deck Kambal, Consul of Allocation (Orb of Dreams, Nevermore, World Queller, Lethal Vapors, Curse of the Cabal…) | `docs/regles/deck-kambal-consul.md` | 8 |
| Deck Witherbloom, the Balancer (Chatterfang, Biorhythm, Wrap in Vigor, Verdant Command, Life // Death…) | `docs/regles/deck-witherbloom-balancer.md` | 11 |
| Deck Giada, Font of Hope (Angel of Jubilation, Halo Fountain, Serra Paragon, Sigarda's Splendor, Sanctuary Warden, Battle Angels of Tyr…) | `docs/regles/deck-giada-font-of-hope.md` | 9 |
| Deck Kaalia of the Vast V2 (Blast-Furnace Hellkite, Angel of Serenity, Terror of the Peaks, Drakuseth, Demonlord Belzenlok, Rakdos Patron of Chaos, Faith's Shield, Subterranean Tremors) | `docs/regles/deck-kaalia-of-the-vast-v2.md` | 8 |
| Deck Haldan & Pako (Haldan, Pako, Run Away Together, Lost in the Maze, Tam, Spry and Mighty, Consuming Tide, Last Night Together, Dire-Strain Rampage, Veil of Secrecy, Sword Coast Sailor…) | `docs/regles/deck-haldan-pako.md` | 13 |
| Deck Najeela (Najeela, Derevi, Final Fortune, Intuition, Lion's Eye Diamond, Mindbreak Trap, Silence, Starting Town, Mockingbird, Chain of Vapor…) | `docs/regles/deck-najeela.md` | 12 |
| Deck Sauron (garde « sacrifie un légendaire », Shadowspear, Haakon, Mount Doom, The Black Gate, Riddles in the Dark, Afterlife from the Loam) | `docs/regles/deck-sauron.md` | 8 |
| Deck Be'lakor (Balor, Lord Xander, Patriarch's Bidding, Gyruda, Hall of Echoes, Prince of Thralls, Madame Null…) | `docs/regles/deck-belakor.md` | 7 |
| Deck Ashling V2 (Birthing Ritual, Grave Sifter, Semblance Anvil, Rottenmouth Viper) | `docs/regles/deck-ashling-v2.md` | 4 |
| Deck Atraxa, Planeswalker (Compléaté, Vraska, Kasmina, Urza's Sylex, Carth the Lion, Narset Transcendent, Kaya the Inexorable, Ashiok) | `docs/regles/deck-atraxa-planeswalker.md` | 13 |
| Deck Sephiroth, 2e liste (Endrek Sahr, Gisa, Plague of Vermin) | `docs/regles/deck-sephiroth-fabled-2.md` | 3 |
| Deck Sephiroth, Fabled SOLDIER (Timeline Culler, The Soul Stone, Braids, Gwenom, Mortuary, Tombstone Stairwell…) | `docs/regles/deck-sephiroth-fabled.md` | 10 |
| Deck Rograkh & Ardenn (cartes simples) | `docs/regles/deck-rograkh-ardenn.md` | 13 |
| Deck Rograkh & Ardenn (cartes délicates : Andúril) | `docs/regles/deck-rograkh-delicates.md` | 2 |
| Deck Wilhelt, the Rotcleaver (cartes simples) | `docs/regles/deck-wilhelt-simples.md` | 8 |
| Deck Wilhelt, the Rotcleaver (cartes délicates : The Scarab God, Cleaver Skaab, Victimize) | `docs/regles/deck-wilhelt-delicates.md` | 5 |
| Deck Undead Unleashed (cartes délicates : Liliana, Shadow Kin, Undead Alchemist, Hour of Eternity) | `docs/regles/deck-undead-unleashed-delicates.md` | 5 |
| Deck Undead Unleashed (cartes simples : Corpse Augur, Gorex, Aetherspouts, Ghouls' Night Out…) | `docs/regles/deck-undead-unleashed-simples.md` | 9 |
| Deck Elas il-Kor, Sadistic Pilgrim (cartes simples : Damn, Fell the Mighty, Dark Confidant, Defiler of Faith, Priest of Forgotten Gods…) | `docs/regles/deck-elas-il-kor-simples.md` | 10 |
| Deck Elas il-Kor, Sadistic Pilgrim (cartes délicates : Teysa Karlov, Ocelot Pride) | `docs/regles/deck-elas-il-kor-delicates.md` | 2 |
| Deck Rakdos, the Showstopper (cartes simples : Liliana's Contract, Chance Encounter, Tavern Scoundrel, Spawn of Mayhem, Fiery Gambit, Kardur…) | `docs/regles/deck-rakdos-simples.md` | 16 |
| Deck Rakdos, the Showstopper (cartes délicates : Krark's Thumb, copies, remplacements, exil lié) | `docs/regles/deck-rakdos-delicates.md` | 9 |
| Deck Toph, the First Metalbender (cartes délicates : Gogo, Liquimetal Torque, Roaming Throne) | `docs/regles/deck-toph-delicates.md` | 3 |
| Deck Rin and Seri, Inseparable (cartes délicates : Jinnie Fay, Mirror Entity, Skyknight Squire) | `docs/regles/deck-rin-seri-delicates.md` | 3 |
| Deck Atraxa, Praetors' Voice (cartes délicates : Might of Old Krosa, Bring the Ending, Ixhel) | `docs/regles/deck-atraxa-delicates.md` | 3 |
| Deck Urza, Lord High Artificer (cartes délicates : Narset's Reversal, Worldwalker Helm, Stridehangar Automaton, Tezzeret the Seeker, Portal to Phyrexia) | `docs/regles/deck-urza-delicates.md` | 4 |
| Deck Faldorn, Dread Wolf Herald (cartes simples : Escape to the Wilds, Tectonic Giant, Tlincalli Hunter, Vivien, Glimpse the Impossible, Ezuri's Predation, Impending Flux, Green Slime, The Foretold Soldier, Laelia, Eladamri, Xenagos…) | `docs/regles/deck-faldorn-simples.md` | 16 |
| Deck Faldorn, Dread Wolf Herald (cartes délicates : Delayed Blast Fireball, Nalfeshnee, River Song's Diary) | `docs/regles/deck-faldorn-delicates.md` | 3 |
| Deck Azusa, Lost but Seeking (cartes simples : Shared Summons, Woodland Bellower, Horizon of Progress, Mole Man, Nissa, Carpet of Flowers, City of Traitors, Arid Archway, Six, Legolas's Quick Reflexes, Nature's Rhythm, Gemstone Caverns) | `docs/regles/deck-azusa-simples.md` | 12 |
| Deck Azusa, Lost but Seeking (cartes délicates : Turn the Earth, Destiny Spinner, Frenzied Baloth, Springheart Nantuko, Shifting Woodland, Invasion of Ikoria, Walk-In Closet) | `docs/regles/deck-azusa-delicates.md` | 9 |
| Deck Urza, Lord High Artificer (cartes simples : Mox Opal, Karn, Radiant Lotus, Forensic Gadgeteer, Jin-Gitaxias, The Reality Chip, Liberator, Tezzeret Artifice Master, Fomori Vault…) | `docs/regles/deck-urza-simples.md` | 13 |
| Familles d'effets, cartes délicates (#73 #75 #77 #93 #94 : retours en fin de tour, Véhicule nommé, provocation durable, monarque, dernière information connue à la mort, historique, mise hors phase, jouer depuis l'exil, donjons) | `docs/regles/familles-delicates.md` | 35 |
| Cartes qui manquaient seules à un préconstruit (Grothama, Plumb the Forbidden, Nacatl War-Pride, Sliver Gravemother, Bell Borca…) | `docs/regles/cartes-seules.md` | 10 |
| Écarts connus hors tableau | `docs/regles/ecarts-connus-hors-tableau.md` | 1 |

## Comment s'en servir

1. Avant d'ajouter un effet qui touche une section : lire sa ligne dans le fichier de la section, ne pas copier un automatisme (légende, commandant, répartition de blessures) dans un nouveau code.
2. Si un travail comble un écart : changer le statut ici dans la même PR et citer l'issue (« Closes #N »).
3. Après avoir lu une règle dans les Comprehensive Rules, vérifier le **numéro** ici avant de le citer dans un commentaire de code.
| 602 / 122 « Remove any number of / X storage counters from ~ » (coût, X = nombre retiré) : Fountain of Cho, Blue Mana Battery, Saltcrusted Steppe, Hickory Woodlot | R | `ActivationCost.removeCounter.any`, action `activateAbility.x`, quantité « removed this way » = X (`countOf`) | la capacité de mana est jouée sans pile ; l'interface demande le nombre (`menus.ts`) | #62 |

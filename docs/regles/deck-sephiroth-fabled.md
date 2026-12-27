# Deck Sephiroth, Fabled SOLDIER // Sephiroth, One-Winged Angel

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 702.185 Distorsion à coût composé (« Warp—{B}, Pay 2 life. ») et depuis le cimetière (Timeline Culler) | R | `warpCost`, `warpFromGraveyard` (`statics-zones-de-jeu.ts`), `AltPart` `life` (`reducer-cout-alternatif.ts`) | menu de lancer non vérifié à l'écran | #52 |
| 701.64 / 702.186 Exploiter (« Harness ») et capacités ∞ (The Soul Stone) | P | `harness` (`spell-exec/jetons-marqueurs.ts`), `CardInstance.harnessed`, lecture « ∞ — » (`triggers-permanents.ts`) | seules les capacités ∞ déclenchées sont lues ; seul le permanent source s'exploite lui-même | #52 |
| 614.1c / 111 emblème obtenu en se transformant (Super Nova de Sephiroth) | R | `transformEmblem` (`statics-lecture.ts`), `giveEmblem` (`reducer-zones.ts`), `transformPermanent` | texte de l'emblème non validé à la lecture | #52 |
| 603.12 déclencheur réflexe « If you do, each opponent may sacrifice… » (Braids) | R | `sacrificeSharedOpponents` (`reducer-choix-sanctions.ts`) | le bot choisit le sacrifice par défaut | #52 |
| 700.2 / 701.17 « greatest mana value among … they control » (Flare of Malice) | R | `sacrificeMany.greatestMv` (`reducer-choix-chacun.ts`) | | #52 |
| 608.2 cibles « each have a different mana value » (Agadeem's Awakening) | R | `differentManaValues` (`effects-match.ts`) | | #52 |
| 111.10 / 603.7 jetons « created with this enchantment » (Tombstone Stairwell) | P | `CardInstance.createdBy`, `createdWithSource` (`effects-filters.ts`) | lien par l'identifiant de la source, pas par l'objet | #52 |
| 702.21 garde « Sacrifice a creature » (Vein Ripper) ; 702.16 protection contre un type de créature (Yawgmoth) | R | `parseWard` (`triggers-corps.ts`), `protectionFromCreatureType` (`effects-support.ts`) | | #52 |
| 401.5 / 117.9 jouer le dessus de la bibliothèque en payant des PV (Gwenom) | P | `playTopThisTurn`, `PlayerState.playTopTurn`, `topPlayOption` (`statics-zones-de-jeu.ts`) | le bot n'utilise pas cette permission | #52 |
| 603.10a / 700.4 « put into your graveyard from the battlefield » : une créature quelconque (Mortuary, Bridge from Below) | R | `triggers-lecture-conditions.ts` | corrige un déclencheur « a creature » qui ne se déclenchait pas pour les autres | #52 |

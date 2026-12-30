# État du moteur et des chantiers

Dernière mise à jour : 2026-12-30. **30 106 cartes Commander « full »** (moteur 333).

**Règle de mise à jour : une PR ajoute UNE ligne (≤ 300 caractères) au tableau ci-dessous** (date, lot, moteur, PR, total « Commander full » avant → après, reste éventuel) et remplace le total ci-dessus ; le détail va dans la PR et `changelog.d/`, pas ici. Au-delà d'une douzaine de lignes, supprimer les plus anciennes (les PR les gardent).

## Derniers lots

| Date | Lot | Moteur | Total full | Reste notable |
|---|---|---|---|---|
| 30/12 | Cartes seules des préconstruits, lot « simples » : 14 des 20 cartes (Grothama, Bell Borca, Nacatl War-Pride, Sliver Gravemother, Throne of Eldraine…) | 333 | 30 090 → 30 106 (+16) | Pour Opus : Master Warcraft, Berserker's Frenzy, Brutal Hordechief, Dune Chanter, Chorus of the Conclave, Havengul Lich |
| 30/12 | Cartes délicates seules manquantes d'un préconstruit (PR 1213) : Nihiloor, Elrond, Troi, Infinite Reflection, Tahngarth, Finale of Promise, Wayta ; 7 préconstruits à 100 % | 332 | 30 083 → 30 090 (+7) | |
| 30/12 | Cartes restantes des decks, lot 1 (PR 1211) : 103 des 135 cartes non gérées des decks du dépôt, lues par blocs de phrases ; cadeau sur un permanent, dé planaire ; bug #1207 (couches) | 331 | 29 968 → 30 083 (+115) | 32 cartes des decks, voir la file (x) |
| 30/12 | Capacités activées et de loyauté, lot 2 (PR 1210) : carte donnée pour le coût (`coutCartes`), « Only your opponents may activate », carte de valeur X à défausser, emblèmes qui laissent jouer du cimetière | 330 | 29 856 → 29 968 (+112) | ~250 isolées, voir la file (r) |
| 30/12 | Éphémères et rituels, lot 2 (PR 1209) : objets choisis à la résolution, offres tentantes, ami ou ennemi, « Tiered », deux cibles d'un même joueur, conditions en lançant, greffe sur tout sort | 329 | 29 696 → 29 856 (+160) | 883 sorts dispersés, voir la file (t) |
| 30/12 | Bugs #1198 et #1169 (PR 1208) : une créature qui arrive attaquante peut viser un planeswalker ou une bataille ; le bot de test n'essaie plus que la carte tirée | 328 | 29 697 (inchangé) | #1207 : portée de calcul et métallurgie (couches) |
| 30/12 | « Whenever … » aux événements rares, lot 1 (PR 1206) : exil, jetons, marqueurs, « first time each turn », blessures à la source ou au destinataire précis, Sagas, étapes du tour | 327 | 29 566 → 29 697 (+131) | ~200 isolées, voir la file (w) |
| 30/12 | Capacités statiques, lot 1 (PR 1205) : groupes et couches, protections particulières, mots-clés donnés aux sorts, déclenchements doublés ou empêchés, jouer du cimetière, de l'exil ou du dessus de la bibliothèque | 326 | 29 364 → 29 565 (+201) | ~410 isolées, voir la file (v) |
| 30/12 | « … dies / leaves the battlefield », lot 1 (PR 1204) : ce que l'objet était, Auras et cartes qui reviennent autrement, blessures reçues, déclencheurs d'état, seuils sur la créature morte | 325 | 29 253 → 29 364 (+111) | ~150 isolées, voir la file (u) |
| 30/12 | Éphémères et rituels, lot 1 (PR 1203) : phrases sur la cible (« If that creature was … »), « instead » et « you may … instead », objets attachés à la cible, main vers la bibliothèque, réductions selon la cible | 324 | 29 031 → 29 253 (+222) | ~770 sorts, voir la file (t) |
| 29/12 | Capacités d'arrivée « enters », lot 1 (PR 1202) : comment l'objet est arrivé, « Otherwise » et « instead », « As ~ enters, … », marqueurs selon l'arrivant, joueur qui accepte, attaque redirigée | 323 | 28 831 → 29 031 (+200) | ~230 isolées, voir la file (s) |
| 29/12 | Capacités activées et de loyauté, lot 1 (PR 1201) : corps redits (`REECRITURES`), animations, choix à la résolution, cibles au choix d'un adversaire, règle d'un tour, « another X or a Y » en coût | 322 | 28 608 → 28 831 (+223) | ~290 isolées, voir la file (r) |
| 29/12 | « … this way », lot 1 (PR 1200) : morts ou blessées ainsi, sorts et capacités contrecarrés, permissions « if you cast a spell this way », première carte piochée révélée, processus répétés, réflexes sur la carte déplacée | 321 | 28 508 → 28 608 (+100) | ~180 isolées, voir la file (q) |
| 29/12 | « Whenever … casts a spell », lot 1 (PR 1199) : filtres du sort (force, symboles, couleurs, rang du tour), mots-clés donnés au sort, exil en se résolvant, enchantements endormis, « choose up to one » sans mode | 320 | 28 405 → 28 508 (+103) | ~45 isolées, voir la file (p) |

Les lots plus anciens, et les restes détaillés par famille (lettres (a) à (w) des colonnes « Reste notable »), sont dans [`archives/etat-chantiers-au-2026-12-30.md`](archives/etat-chantiers-au-2026-12-30.md) puis [`archives/reprises-2026-12-08-a-19.md`](archives/reprises-2026-12-08-a-19.md).

## File de travail suivante

**Bilan après la PR 1209 (moteur 329)** : 2 789 cartes Commander restent (sorts 883, déclenchées 746, statiques et autres 728, activées 432), dont 1 929 à une seule phrase non lue. Plus aucune famille groupée : les tournures les plus fréquentes (« at the beginning of … », marqueurs, « where X is the number of … ») ne sont que le début de phrases toutes différentes. Un lot par famille rapporte encore ~150 cartes en traitant une à une des phrases isolées ; prendre de préférence les cartes des decks du user, puis des tranches de ~150 cartes à une seule phrase, tous types mêlés (`lireGesteSuite` pour une phrase, `lireBloc` pour plusieurs).

Tests d'un lot : générés après la mesure (`npx tsx scripts/outils/tests-lot/generer.mts --lot <famille>-<n>`, section de **moteur-mesure**).

## Bots et vitesse du moteur

Détail : [`archives/bots-et-vitesse.md`](archives/bots-et-vitesse.md) et l'archive du 30/12. `npm run bots` (parties bot contre bot), `scripts/bots/` (benchmark, duel, classement, profil). Un état passé au bot est gelé : rien ne le modifie en place.

## Mac (installateur .dmg non signé)

CI : job `installateur-mac` (macos-latest, après le job Windows) construit un .dmg universel non signé et l'ajoute à la release `v0.1.<n>`. Sur Mac l'appli ne se met pas à jour toute seule : `main/updater.ts` interroge l'API GitHub et le bandeau (`UpdateBanner`) ouvre la page de la release. Procédure joueur et vérifications pour un ami Mac : `docs/mac.md`. Jamais testé sur un vrai Mac (premier essai à faire par un ami). Reste possible : signature + notarisation (compte Apple 99 $/an) pour une vraie mise à jour auto.

## Synchronisation des decks avec un site (13/12)
- Lien gardé sur le deck (`SavedDeck.sourceUrl`) pour **Archidekt** (API publique) et **deckstats.net** (export texte `?export_txt=1`, lecture non vérifiée en réel : le site renvoyait 403 depuis le conteneur). Relecture au lancement (toast si changé) et bouton « Synchroniser » dans « Modifier », avec liste des ajouts/retraits (`core/src/deck/sync.ts`).
- **Moxfield** : pas d'API publique (accès sur demande, Cloudflare) ; on ne contourne pas, import par export texte. Reste : demander l'accès API à Moxfield (support@moxfield.com / leur Discord), puis ajouter un cas dans `fetchDeckFromLink`.

# État du moteur et des chantiers

Dernière mise à jour : 2026-12-02, après la PR « ne se dégage pas ». **16 204 cartes Commander « full » sur 32 634** (mesure `scripts/photo-moteur/`). Historique chiffré PR par PR : `CHANGELOG.md`. Chaque famille ci-dessous = une issue `effet:<slug>` ; une longue traîne (2 à 5 cartes par motif) signifie qu'il vaut mieux s'arrêter, sauf motif groupé.

## Jalons du parseur
- Pipeline et règle de mesure : `CLAUDE.md`. Objectif long terme : grammaire sujet / verbe / objet / quantité / durée.
- PR 266-268 : normalisation du sujet joueur (`effects-subject.ts`). PR 288 : découpage en propositions (`effects-clauses.ts`). Puis synonymes (`effects-synonyms.ts`).
- Écarts aux règles : issue #231 et `docs/regles.md`. Restent : autres choix du joueur (aide, miracle, déchaîner/émeute, « in any order », Beseech the Mirror), mana « Max speed », dessus de bibliothèque du joueur contrôlé, victime/réplique, thèmes 4 à 8, plus « maximum hand size » multiples (on prend le plus petit, pas l'horodatage).
- Restes hors famille : « Sacrifice any number of permanents » (Pitiless Carnage), « Ward—Pay life », capacités de mana « Max speed — {T}: Add », Fuse, portes / Rooms (non gérées du tout), « those cards » (Amzu).

## Bonus temporaires (#56) — en cours de traîne
PR 308 (+90). Restants : « where X is », pronoms, exert, « until end of combat ».

## Capacités conférées (#60) — traîne, s'arrêter
PR 301 (+132), 306 (+61), 309 (seigneurs à filtre, +54), 310 (Auras « can't be activated », +20). Les corps entre guillemets sont tous différents (1 à 3 cartes par motif).
Pistes chiffrées : « can't attack you or planeswalkers you control » (5), « is goaded » (4), « Enchanted land is an Island » (5, besoin d'un filtre « attaché »), « Creatures with KW get » sans contrôleur (4), « Creatures your opponents control lose KW and can't have or gain KW » (5), « your choice of flying, deathtouch, or lifelink » (~15 lignes : réutiliser le choix de `withChosenProtection` dans `reducer.ts` avec un test `knownKeyword(k)`), « protection from colorless / artifacts or from the color of your choice », pronoms « they gain », « ally creatures you control gain », exert « When you do, it gets … and gains », capacités de mana données et statiques entre guillemets non lues.
Attention : ~23 seigneurs qui donnent une capacité déclenchée non lue ont été retirés du « full » (PR 307, liste dans `docs/regles.md`). Ne pas normaliser « this token » en « ~ » dans un corps donné : ça casse 226 lectures.
Où reprendre : `quotedGrants` (`statics.ts`), `grantedTextsRead` (`triggers.ts`), `withChosenProtection` (`reducer.ts`).

## Retour depuis le cimetière (#52) — traîne, s'arrêter
PR 311 (+76) et 312 (+57). Restes (2 à 6 cartes par motif) : se renvoyer « attached to that creature » (6), « gains flashback » (4), « Return X target … » et « that share a creature type » (3+3), « Exile the top card of your graveyard » en coût (4), « pay {m}. If you do, return this card » avec conditions d'attaque / « while this card is in your graveyard » (4), Raid « you attacked this turn », coûts « Sacrifice a snow land » / « Blood tokens » / « a Swamp and a Forest », « Mill four cards ».
Où reprendre : `effects-graveyard.ts` (`parseGraveyardSet`, `parseGraveyardReturn`), `activated.ts` (`activateIf`, `exileFromGraveyard`).

## Défausse / main (#57) — traîne, s'arrêter
PR 313 (+71) et 314 (+32). Restes : « that player discards that many cards / those cards » (Mind Warp, Extortion, Abandon Hope), « you may have target opponent discard » (2), Raid « if you attacked this turn » (2), « discard any number of cards » (Last Rites…), « mana value X or less » pour la main, « Spirit or Arcane card », « nonlegendary, nonland », « Discard X cards at random », Equip/Eternalize/Buyback avec défausse en coût.

## Quantités « pour chaque » / « égal à » (#50, #54) — PR 303, +234
Briques à réutiliser : `effects-quantities.ts` (`parseFactoredQuantity` : « S for each T », « S, where X is Q », « equal to » ramené à « where X is » ; essayé en dernier recours et sur la phrase entière non lue, avant les synonymes ; liste fermée `AMOUNT_FIELD`) ; `CountSpec` (`statics.ts`) enrichi (party, playerCounters, devotion, lifeGainedThisTurn, lifeTotal, namedLands, drawnThisTurn, attached, opponentsHurt, diedThisTurn via `g.deathsThisTurn`) ; « this way » : `moveJournal` dans `moveCardTo`, `EffectState.moves`, `Quantity.thisWay`, `Effect.ifThisWay` ; les sous-types non-créature (Shrine, Locus, Food, Gate…) gardent leur type dans `parsePermanentFilter`.
Garde-fous à ne pas retirer : pronom dans la quantité + cible dans la phrase → pas lu ; phrase non première avec pronom renvoyant à une phrase d'avant → pas relue seule (sauf « it deals »).
Restes : converge (couleurs dépensées), « its mana value », « revealed this way », « it deals damage equal to its power », coûts « Remove any number of counters … for each removed this way », « For each opponent, … » distributif.

## Variantes de jetons (#58) — PR 304 (+108) et 317 (+165) — traîne, s'arrêter
PR 304 : Gold, Powerstone, Map, Junk, Lander, Mutagen, Shard ; jetons legendary / named ; « It has / They have … ».
PR 317 : jetons Rôle (`createRoleTokens`, effet `roleToken`, règle 303.7a `roleRule` ; Cursed = `basePT` de l'`attached` en couche 7b, Royal = Ward en `grantText`, Young Hero = `ifState.selfStat`), phrases de capacités entre guillemets non coupées (`splitSentencesOutsideQuotes`), intervening-if « you gained life this turn / N or more life / attacked this turn » (statistique joueur `attackedThisTurn`, `Player.attackedTurn`), sujet « that creature's controller / target opponent creates … with … » (`plainToken`), jeton créature-enchantement (`TokenSpec.enchantment`), filtre nu « token », `Quantity.manaValueOf`, nom court « X of Y » (`selfToTilde`).
Restes (longue traîne, 1 à 6 cartes par motif) : copies de jetons (famille #66 : Splinter Twin, Electroduplicate, Minion Reflector…), « Create a Treasure token » depuis la main en défaussant la carte (Magma Opus, sort), « Whenever you create a token » (nouvel événement), « If you would create one or more tokens … instead » (Xorn, Peregrin Took, Holo-Engineer), « Those tokens gain haste / Exile those tokens at the beginning of the next end step », « create four of those tokens instead » (kicker), « Remove a counter from a creature you control » en coût, « Creature tokens get -1/-1 » (sans « you control »), jetons terrain, « its owner creates », Role « when you do » (Curse of the Werefox), Role dans une capacité donnée entre guillemets (Giant Inheritance).
Famille suivante dans la file : marqueurs spéciaux, restrictions de combat (#63), sacrifice imposé (#70), flash, petits restes.

## Blessures (#76) — PR 296, 305, 316 (+73)
PR 316 : filtre « that was dealt damage this turn », « it deals that much damage », « blocks or becomes blocked by a creature, ~ deals N damage to that creature », « deals damage to itself equal to its power », « deals N damage to that creature's controller » (sans cible), kicker « it deals N damage instead », dégâts = cartes en main du joueur visé, « Sacrifice: It deals damage equal to its power ».
Restes (longue traîne, 1 à 8 cartes par motif) : « assign its combat damage as though it weren't blocked » (15, choix du joueur), « assigns combat damage equal to its toughness rather than its power » (21, statique de combat), « tap that creature and it doesn't untap during its controller's next untap step » après blessures (9), « If a creature dealt damage this way would die, exile it instead » (remplacement), « any player may have ~ deal N damage », « excess damage », dégâts = main de chaque adversaire.

## Ne se dégage pas (502.3) — PR de ce lot (+94)
Effet `noUntap` (`effects-types.ts`, exécuté dans `spell-exec/modifications.ts`) : drapeaux `skipUntap` (prochaine ou deux prochaines étapes de dégagement du contrôleur, consommées même si le permanent est dégagé) et `untapHold` (« for as long as you control ~ / ~ remains tapped ») sur la carte, lus à l'étape de dégagement (`reducer.ts`). Statiques : `noUntapGroup` (« Lands / Islands / Creatures with flying… don't untap »), `doesntUntap` avec condition (`when`). Terrains de mana « This land doesn't untap during your next untap step » (`ManaOption.noUntapNext`). Synonyme forcé `aura-ne-se-degage-pas` : l'ancienne lecture de « gets +2/+2 and <fin> » perdait la fin de la ligne **sans la signaler** (faux « full ») ; à surveiller sur d'autres auras.
Restes : « Creatures with power N or greater don't untap » (Meekstone, filtre sur la force absent de `PermFilter`), « Players can't untap more than N » (Winter Orb, Smoke, Static Orb), « You may choose not to untap » (~41, choix du joueur), exert (~11), « can't become untapped » (Spider-Woman), « creatures target opponent controls don't untap during that player's next untap step » (cibles joueur : Exhaustion, Icebreaker Kraken, Blinding Beam), « Enchanted permanent loses all abilities and doesn't untap » (~7), « if it attacked during its controller's last turn » (Tangle Kelp).

## Chantiers précédents (faits, pour mémoire)
- Argentum lots 1 à 9 : mutation, station, craft, meld, complot, prototype, émergence, rôder, miracle, ninjutsu, bestow, vitesse, contrôle du tour (règle 722, `turnControl` posé dans `startTurn`, `controlledToAct` dans `clock.ts`, `applyAction` remappe l'acteur, `viewFor` donne la vue du joueur contrôlé ; non testé dans l'appli réelle).
- PR 272 : sept familles en une PR, photo `cardSupport` +415, 0 baisse. PR 273 : `Amount.perPlayer`, « target player sacrifices », filtres nontoken, lot 9.
- Le user a validé une normalisation du sujet par famille (pioche, vie, défausse, meule, puis jetons/marqueurs) : faite dans les PR 266-268.

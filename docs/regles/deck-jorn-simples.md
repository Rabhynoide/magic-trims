# Deck Jorn, God of Winter // Kaldring, the Rimestaff (cartes simples)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Fil Sonnet ; les cartes délicates sont dans un autre fil.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 107.4h {S} payé par du mana de source neige ; « the amount of {S} spent to cast ~ » (Graven Lore) | R | voir `docs/regles/mana-et-couts.md` | approximation du choix du mana dépensé | |
| 700.2 / 608.2 « Then … » après la dernière puce d'un sort à modes (Blood on the Snow) : vaut pour chaque mode choisi | R | `parseSpellEffects` (`effects.ts`, bloc modal : ligne « Then … » commune ajoutée à chaque mode) | | |
| 701.19 / 701.20 « Look at the top card of your library. If it's a snow card, you may reveal it and put it into your hand » (Frost Augur, Scrying Sheets) | R | `lookTopChosen.snow` (`lecteurs/cimetiere-bibliotheque.ts`, `reducer-choix-cartes.ts`) | | |
| 701.20 « Reveal the top six cards … any number of snow permanent cards … into your hand. Put the rest into your graveyard » (Glacial Revelation) | R | `digTop.snowPermanent` | | |
| 601.2d / 608.2 « Distribute X +1/+1 counters among any number of creatures you control » sans cible (Blessing of Frost) | R | effet `distributeAmong` (`lecteurs/degats.ts`, `spell-exec/jetons-marqueurs.ts`, choix : `reducer-choix-cartes.ts`) | chaque marqueur est attribué un par un (le joueur peut tout mettre sur une créature) | |
| 400.7 / 608.2 « return a creature or planeswalker card with mana value X or less from your graveyard to the battlefield, where X is the amount of {S} spent » (Blood on the Snow) | R | `graveyardCardChoice` (`to: "battlefield"`, `maxMv`) | | |
| 701.19 « Search your library for a snow land card, put it onto the battlefield tapped » (Into the North) | R | `search.snow` (`lecteurs/recherche.ts`, `reducer-choix-cartes.ts`) | | |
| 603.7 / 510.2 « Whenever ~ deals damage to a creature, destroy that creature at end of combat » (Ohran Viper) | R | `destroyEvent.atEndOfCombat` → `g.endOfCombatDestroy` (`spell-exec/retrait.ts`, traité dans `reducer-etapes.ts`) ; indestructible respecté, remplacements de destruction appliqués | | |
| 614.1c / 502.3 Cone of Cold : « Tap all creatures your opponents control. Those creatures don't untap during their controllers' next untap steps » + « Until your next turn, creatures your opponents control enter tapped » | R | `noUntap {filter}` (`lecteurs/mana-suites.ts`), `playerUntilNextTurn.opponentsCreaturesEnterTapped` (`lecteurs/combat-controle.ts`, `entersTappedByOthers`) | | |
| 604 / 613 Narfi : « Other snow and Zombie creatures you control get +1/+1 » | R | `statics-filtres.ts` (liste « snow creatures, Zombie creatures ») | | |
| 302.6 / 611.3 Winter's Rest : « As long as you control another snow permanent, enchanted creature doesn't untap » | R | `doesntUntap {attached, when}` (`statics-lecture.ts`, `statics-couts-alternatifs.ts`) | | |
| 305.1 / 601.3 Kaldring : jouer un permanent de neige depuis le cimetière, il arrive engagé | R | effet `playFromGraveyardTurn` + `castPermission.entersTapped` / `entersTappedOnce` (`spell-exec/lancer-jouer.ts`, `reducer-zones.ts`) ; `GraveyardFilter.snow` | | |
| 502.3 Icebreaker Kraken : « Artifacts and creatures target player controls don't untap during that player's next untap step » ; affinité « snow lands » | R | `noUntap.on.filter.player` (`effects-trigger.ts`, `spell-exec/modifications.ts`) ; affinité `snow \w+` (`statics-lecture.ts`) | | |
| 608.2 Marit Lage's Slumber : « If you do » après le sacrifice de soi | R | `ifPaid` sur les effets suivants `sacrificeSelf` (`lecteurs/conditions.ts`) | | |
| 111.10 / 122 Replicating Ring : marqueur nuit à l'entretien, au huitième les retirer et créer huit jetons Replicated Ring de neige avec « {T}: Add one mana of any color » | R | `customArtifactToken` (`lecteurs/jetons-marqueurs.ts`) + « Then if it has N or more K counters » + `ifSelfCounters` (`lecteurs/compteurs-reflexes.ts`) | | |
| 603.4 / 614.1c Boreal Outrider : « if {S} of any of that spell's colors was spent to cast it, that creature enters with an additional +1/+1 counter » | R | `ifEventSnowColor` (`triggers-permanents.ts`, `reducer-declencheurs.ts`) + `eventSpellEntersCounter` (`spell-exec/jetons-marqueurs.ts`) | une couleur du sort doit coïncider avec une couleur de mana de neige dépensé | |
| 509.1b Rime Transfusion : « can't be blocked this turn except by snow creatures » (supertype) | R | préfixe `CANT_BE_BLOCKED_EXCEPT_TYPE_PREFIX` + `snow` (`effects-pump.ts`, `combat.ts`) | | |

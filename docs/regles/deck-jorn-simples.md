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

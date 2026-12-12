# Deck Grand Larceny (Gonti, Canny Acquisitor) : cartes simples

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Cartes simples (fil Sonnet) ; les cartes délicates (Brainstealer Dragon, Felix Five-Boots, The Mimeoplasm, Siphon Insight, Predators' Hour, Cunning Rhetoric) sont dans un autre fil.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 702.99 Chiffrement (Arcane Heist) : encoder la carte sur une créature, copie à chaque blessure de combat au joueur | P | `finishSpell` (`reducer-sorts.ts`, choix du chiffrement, `encodedOn`), `CIPHER_TEXT` (`reducer-instances.ts`), `castCopyEncoded` (`spell-exec/lancer-jouer.ts`) | Un déclencheur par créature qui porte le chiffrement, pas un par carte encodée | #61 |
| 601.2 / 608.2g « look at that player's hand … you may cast a spell from it without paying » (Silent-Blade Oni), choix d'un sort par l'adversaire (Extract Brain) | R | `castFromHandFree` (`lookOnly`, `fromChosen`), `opponentChoosesHand` (`reducer-choix-cartes.ts`) | | #61 |
| 406 / 701.13 exil jusqu'à un sort, lancement gratuit, reste sous la bibliothèque (Dazzling Sphinx) | R | `exileUntil` (`lecteurs/revelation-redirection.ts`, `spell-exec/bibliotheque.ts`) | | #61 |
| 608.2g « cast any number of spells from among them, total mana value X or less » (Villainous Wealth, Mind's Dilation) | R | `castAmongExiled` (`maxMvX`) | | #61 |
| 117.7 / 601.2f réductions de coût selon la zone d'origine (cimetière, exil) et le propriétaire (« but don't own ») | R | `statics-couts.ts` (`fromZone`, `notOwned`) | | #61 |
| 702.164 complot : « Plotting cards from your hand costs {2} less » (Doc Aurlock) ; présage d'un permanent (Sage of the Beyond) | R | `plotCostReduction` (`statics-couts.ts`), ligne Foretell (`effects-support.ts`) | | #61 |
| 115.7 / 603.3d la cible est choisie par un autre joueur (« of that player's choice », Bladegriff Prototype) | R | `TargetSpec.chosenByEvent`, `ability.targetChooser` (`reducer-cibles.ts`, `reducer-actions-divers.ts`, bot, interface) | | #61 |
| 701.34 manifestation de la carte du dessus de la bibliothèque d'un adversaire (Orochi Soul-Reaver, Thieving Amalgam) | R | `manifest.libraryOf` (`spell-exec/bibliotheque.ts`) | | #61 |
| 700.4 « a creature you control but don't own dies » (Thieving Amalgam) ; propriétaire de la créature de l'événement (`who: "owner"`) | R | `notOwned` (`triggers-conditions.ts`), `whoOf("owner")` (`spell-exec/context.ts`) | | #61 |
| 406.3 / 118.2 coût « put a card an opponent owns from exile into that player's graveyard » (Void Attendant) | P | `exileToGraveyard` (`activated.ts`, `reducer-activation.ts`) | Seules les cartes exilées face visible sont proposées | #61 |
| 106.12 mana de n'importe quel type pour lancer la carte jouée (Nashi) ; Plasm Capture « add X mana in any combination of colors » à la prochaine phase principale | R | `playOneExiledPayLife`, `delayedManaNextMain.anyColors` | | #61 |
| 406.6 / 601.2 « You may play that card for as long as it remains exiled » après un exil (Savvy Trader : carte de permanent du cimetière ; Heartless Conscription : « for each card exiled this way », mana de n'importe quel type ; Dream-Thief's Bandana : face cachée depuis la bibliothèque d'un adversaire) | R | `playExiledFree` (`lecteurs/recherche.ts`), `exileAll` et `exileGraveyardCard` alimentent `exiledThisWay` (`spell-exec/retrait.ts`), branche `triggers-corps.ts` | | #61 |

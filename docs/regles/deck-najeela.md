# Deck Najeela, the Blade-Blossom

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 508.4 « Whenever a Warrior attacks, you may have its controller create a … token that's tapped and attacking » (Najeela) : le contrôleur du Guerrier reçoit le jeton, celui de Najeela décide | R | `triggers-corps.ts`, `reducer-declencheurs.ts` |  | #56 |
| 602.5b « Activate only during combat » (Najeela, Jade Statue) | R | `onlyCombat` (`activated.ts`, `reducer-activation.ts`) |  | #58 |
| 605.3a / 602.5d « Activate only as an instant » (Lion's Eye Diamond) : la priorité est exigée, même pour une capacité de mana | R | `instantOnly` (`reducer-activation.ts`), jamais payé automatiquement | le bot ne s'en sert pas pour payer un sort | #231 |
| 113.6 capacité activée depuis la zone de commandement (Derevi) : sans lancer la carte ni taxe | R | `Ability.zone:"command"`, `putSelfFromHand.from` |  | #79 |
| 101.2 « Your opponents can't cast spells this turn » (Silence, Ranger-Captain of Eos, Orim's Chant) | R | `interdire` (`spell-exec/blessures-vie.ts`), `playerBans.turn` |  | #58 |
| 500.7 / 603.7 tour supplémentaire puis « at the beginning of that turn's end step, you lose the game » (Final Fortune, Warrior's Oath) : rien si ce tour est sauté | R | `extraTurn.endStep`, `delayedTriggers.extraTurn` (`reducer-tour.ts`) |  | #71 |
| 115.1 / 105.2 cible « blue spell », « nonblue », « multicolored » (Red Elemental Blast, Gainsay) | R | `SpellFilter.colors` (`effects-match.ts`), interface `screens/table/utils.tsx` |  | #70 |
| 701.13 « Exile any number of target spells » (Mindbreak Trap) | R | `spellToZone.each` (`spell-exec/jetons-marqueurs.ts`) |  | #70 |
| 701.23 / 608.2d recherche puis choix par un adversaire (Intuition, Gifts Ungiven, Murmurs from Beyond) | R | `topTake.chooser` (`lecteurs/dessus.ts`, `spell-exec/dessus.ts`) |  | #52 |
| 614.1d « enters tapped unless it's your first, second, or third turn of the game » (Starting Town) | R | `premiersTours`, `PlayerState.turnsBegun` |  | #87 |
| 707.9 copie en arrivant, valeur au plus égale au mana dépensé (Mockingbird) : 0 si elle n'est pas lancée | R | `enterAsCopyOptions` (`reducer-zones.ts`) |  | #231 |
| 707.10 « That player may … If the player does, they may copy this spell » (Chain of Vapor, Chain Lightning) | P | `mayPayCost.who`, `copyThisSpell.who` (`lecteurs/revelation-redirection.ts`) | mana payé automatiquement pendant la résolution | #231 |

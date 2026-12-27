# Deck Giada, Font of Hope

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 118.3 / 601.2h / 602.2b « Players can't pay life or sacrifice creatures to cast spells or activate abilities » (Angel of Jubilation) | R | `cantPayCosts` (`statics-lecture.ts`), `costPaymentBarred` (`statics-restrictions.ts`), `payLifeCost` / `sacrificeCost` (`reducer-permanents.ts`) | seuls les coûts de lancer et d'activation sont visés (pas les « unless you pay »), le bot n'en tient pas compte et se voit refuser l'action | #58 |
| 602.2b « {W}, {T}, Untap a tapped creature you control » (Halo Fountain : 1, 2 ou 15 créatures) | R | `ActivationCost.tapOthers.untap` (`activated.ts`, `reducer-activation.ts`) | le bot n'active pas ces capacités | #79 |
| 603.4 / 608.2c « three or more lands with the same name » (Endless Atlas) | R | `CountSpec.memeNom` (`statics-decomptes.ts`, `statics-conditions.ts`) | | #71 |
| 614.1c / 607 « As this enters, note your life total » puis « the last noted life total » (Sigarda's Splendor) | R | `noteLifeOnEnter` (`reducer-zones.ts`), `Effect noteLife`, `CardInstance.notedLife`, `stat lifeAboveNoted` | | #78 |
| 608.2d « you may remove a counter from a creature or planeswalker you control. If you do, … » (Sanctuary Warden) | R | `ResolutionCost.removeCounterFrom` (`spell-exec/cout-resolution.ts`, `activated.ts`) | le bot accepte toujours ; la sorte de marqueur est choisie par le joueur s'il y en a plusieurs | #58 |
| 608.2c « … if that player has more life / cards in hand / controls more lands than each other player » (Battle Angels of Tyr) | R | `Effect.ifEventPlayerMost` (`reducer-effets.ts`, `lecteurs/conditions.ts`) | | #58 |
| 120 / 119.1 « you and that player each gain that much life » ; « each player this creature attacked this turn loses the game » (Angel of Destiny) | R | `effects-trigger.ts`, `Who "attackedBySource"` (`spell-exec/context.ts`), `loseGame` multi-joueurs | | #56, #60 |
| 305.1 / 601.3 / 614.1c « play a land from your graveyard or cast a permanent spell with mana value 3 or less … it gains "When this permanent is put into a graveyard from the battlefield, exile it and you gain 2 life" » (Serra Paragon) | R | `playFromGraveyard.orLand` / `.gift` (`statics-zones-de-jeu.ts`), `CardInstance.graveyardGift` (`reducer-zones.ts`) | | |
| 903.3 / 613.7 « Lieutenant — As long as you control your commander, … and creatures you control have vigilance » (Angelic Field Marshal) | R | extension de la lecture Lieutenant (`statics-lecture.ts`) | | |

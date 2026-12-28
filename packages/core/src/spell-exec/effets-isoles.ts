import type { Effect } from "../effects.js";
import { askReplacementChoice } from "../replacement.js";
import { askOrderByChoice, cardName, log, moveCardTo, plural } from "../reducer.js";
import type { CardInstanceId } from "../types.js";
import type { EffectContext } from "./context.js";

/** Effets de `lecteurs/effets-isoles.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyEffetsIsoles(c: EffectContext, effect: Effect): boolean {
  const { g, whoOf, sourceName } = c;
  switch (effect.type) {
    case "mainVersDessus": {
      // 101.4 : chacun choisit dans l'ordre du tour, puis les cartes bougent en même temps ; sans assez de cartes, il en met autant qu'il peut (609.3).
      const choix = whoOf(effect.who).map((p) => {
        const pris: CardInstanceId[] = [];
        const n = Math.min(effect.count, p.zones.hand.length);
        while (pris.length < n) {
          const reste = p.zones.hand.filter((id) => !pris.includes(id));
          const conseil = [...reste].sort((a, b) => (g.cardData[g.cards[a]!.cardId]?.manaValue ?? 0) - (g.cardData[g.cards[b]!.cardId]?.manaValue ?? 0))[0]!;
          pris.push(reste.length === 1 ? reste[0]! : askReplacementChoice(p.id, `${sourceName} : quelle carte de ta main mettre sur ta bibliothèque ?`, reste.map((id) => ({ id, cardId: id, label: cardName(g, g.cards[id]!) })), conseil, true));
        }
        return { p, ids: pris.length > 1 ? askOrderByChoice(g, p.id, pris, `${sourceName} : cartes remises sur la bibliothèque`) : pris };
      });
      for (const { p, ids } of choix) {
        for (const id of [...ids].reverse()) moveCardTo(g, id, "library", "top");
        // La carte reste cachée : seul son nombre est annoncé.
        log(g, null, ids.length > 0 ? `${p.name} met ${plural(ids.length, "carte")} de sa main sur le dessus de sa bibliothèque.` : `${p.name} n'a aucune carte en main.`);
      }
      return true;
    }
    case "finDuTour": {
      const actif = g.players[g.turn.activePlayerId]!;
      if (effect.siVoulu && askReplacementChoice(actif.id, `${sourceName} : terminer le tour ?`, [{ id: "oui", label: "Terminer le tour" }, { id: "non", label: "Continuer le tour" }], "non") !== "oui") return true;
      // 724.1a : les capacités déclenchées qui n'étaient pas encore sur la pile cessent d'exister ; le reste a lieu à la fin de la résolution (`terminerLeTour`).
      delete g.events;
      delete g.declencheursEnAttente;
      g.finDuTour = true;
      return true;
    }
    default:
      return false;
  }
}

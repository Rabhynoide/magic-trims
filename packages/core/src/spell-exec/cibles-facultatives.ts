import type { Effect } from "../effects.js";
import { rangsDepuis } from "../effects-types.js";
import { editCardOf } from "../etat-copie.js";
import { transformPermanent } from "../reducer-divers.js";
import { addCounters, cardName, log } from "../reducer.js";
import { counterLabel } from "../counters.js";
import { choisir } from "./chapitres.js";
import type { EffectContext } from "./context.js";

/** Effets de `lecteurs/cibles-facultatives.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyCiblesFacultativesEffect(c: EffectContext, effect: Effect): boolean {
  const { g, caster, sourceName, targets, card } = c;
  switch (effect.type) {
    case "transformerCible": {
      const visee = card(effect.target);
      if (visee?.zone === "battlefield") transformPermanent(g, visee);
      return true;
    }
    case "plusSuspectees": {
      for (const x of Object.values(g.cards).filter((o) => o.zone === "battlefield" && o.suspected)) {
        delete editCardOf(g, x).suspected;
        log(g, null, `${cardName(g, x)} n'est plus suspecté(e).`);
      }
      return true;
    }
    case "marqueurSurUneDesCibles": {
      // Une cible devenue illégale, ou une carte qui n'est pas arrivée sur le champ de bataille, n'est pas proposée (608.2b).
      const ids = [...new Set(rangsDepuis(targets, effect.from).flatMap((i) => (card(i)?.zone === "battlefield" ? [card(i)!.instanceId] : [])))];
      const [id] = choisir(c, caster.id, `${sourceName} : sur quelle créature mettre un marqueur ${counterLabel(effect.kind)} ?`, ids, 1);
      if (id && addCounters(g, g.cards[id]!, effect.kind, effect.count) > 0) log(g, null, `${cardName(g, g.cards[id]!)} reçoit un marqueur ${counterLabel(effect.kind)}.`);
      return true;
    }
    default:
      return false;
  }
}

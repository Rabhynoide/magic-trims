import { isCreature } from "../combat.js";
import type { Effect } from "../effects-types.js";
import { matchesPermanent, rangsDepuis } from "../effects.js";
import { editCardOf } from "../etat-copie.js";
import { nextTimestamp } from "../layers.js";
import { emitUnattached, shuffleLibrary } from "../reducer-instances.js";
import { cardName, currentTypeLine, log, moveCardTo } from "../reducer.js";
import type { CardInstance } from "../types.js";
import { choisir } from "./chapitres.js";
import type { EffectContext } from "./context.js";
import { attachByEffect } from "./modifications.js";

/** Effets de `lecteurs/ephemeres-et-rituels.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyEphemeresEffect(c: EffectContext, effect: Effect): boolean {
  const { g, caster, sourceName, targets, card, state } = c;
  switch (effect.type) {
    case "attachesDe": {
      const hotes = (effect.each ? rangsDepuis(targets, effect.target) : [effect.target]).map((i) => card(i)).filter((h): h is CardInstance => !!h);
      const ids = new Set(hotes.map((h) => h.instanceId));
      let attaches = Object.values(g.cards).filter((o) => o.zone === "battlefield" && !!o.attachedTo && ids.has(o.attachedTo) && matchesPermanent(g, o, effect.filtre, caster.id));
      if (effect.auPlusUn) {
        const [pris] = choisir(c, caster.id, `${sourceName} : quel permanent attaché choisir ?`, attaches.map((o) => o.instanceId), 1, { min: 0, conseil: (id) => (g.cards[id]!.controllerId === caster.id ? -1 : 1) });
        attaches = attaches.filter((o) => o.instanceId === pris);
      }
      if (effect.action === "detacher") {
        for (const o of attaches) {
          const avant = o.attachedTo!;
          const e = editCardOf(g, o);
          delete e.attachedTo;
          emitUnattached(g, e, avant);
          e.timestamp = nextTimestamp(g);
          log(g, null, `${cardName(g, e)} est détaché(e) (${sourceName}).`);
        }
        return true;
      }
      // Tout part en même temps : ce qui était attaché est relevé avant.
      const tous = [...(effect.avecHote ? hotes.filter((h) => h.zone === "battlefield") : []), ...attaches];
      for (const o of tous) {
        if (effect.action === "destroy") c.destroy(o);
        else {
          const nom = cardName(g, o);
          const parti = moveCardTo(g, o.instanceId, "exile", "top");
          if (parti.zone === "exile") state.exiledThisWay.push(parti.instanceId);
          log(g, null, `${nom} est exilé(e) (${sourceName}).`);
        }
      }
      return true;
    }
    case "mainDansBibliotheque": {
      const ou = effect.ou === "top" ? "sur ta bibliothèque" : effect.ou === "bottom" ? "sous ta bibliothèque" : "dans ta bibliothèque";
      const pris = choisir(c, caster.id, `${sourceName} : quelle carte de ta main mettre ${ou} ?`, [...caster.zones.hand], effect.nombre, { secret: true, ...(effect.facultatif ? { min: 0 } : {}), conseil: (id) => -(g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0) });
      for (const id of pris) moveCardTo(g, id, "library", effect.ou === "bottom" ? "bottom" : "top");
      if (effect.ou === "melange") shuffleLibrary(g, caster);
      if (effect.facultatif) state.optionalDone = pris.length === effect.nombre;
      if (pris.length > 0) log(g, null, `${caster.name} met ${pris.length === 1 ? "une carte" : `${pris.length} cartes`} de sa main ${ou.replace("ta", "sa")}.`);
      return true;
    }
    case "equiperCible": {
      const hote = card(effect.target);
      if (hote?.zone !== "battlefield" || !isCreature(g, hote)) return true;
      const [pris] = choisir(c, caster.id, `${sourceName} : quel Équipement attacher ?`, caster.zones.battlefield.filter((id) => id !== hote.instanceId && g.cards[id]!.attachedTo !== hote.instanceId && /\bEquipment\b/.test(currentTypeLine(g, g.cards[id]!))), 1);
      if (pris) attachByEffect(g, g.cards[pris]!, { kind: "card", card: hote });
      return true;
    }
    default:
      return false;
  }
}
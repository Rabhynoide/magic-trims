import type { Effect } from "../effects.js";
import { isCreature } from "../combat.js";
import { matchesCardInHand } from "../effects-match.js";
import { editCard, editCardOf } from "../etat-copie.js";
import { cardName, dealDamage, log, moveCardTo, sacrificePermanent } from "../reducer.js";
import { currentTypeLine } from "../reducer-mana.js";
import { choisir } from "./chapitres.js";
import type { EffectContext } from "./context.js";
import { attachByEffect, enchanter, peutEnchanter } from "./modifications.js";

/** Effets de `lecteurs/equipement.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyEquipementEffect(c: EffectContext, effect: Effect): boolean {
  const { g, caster, ability, source, sourceName, self, state, card, amountOf, damageFrom } = c;
  const evenement = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
  switch (effect.type) {
    case "auraDeLaMain": {
      if (evenement?.zone !== "battlefield") return true;
      const auras = caster.zones.hand.filter((id) => /\bAura\b/.test(currentTypeLine(g, g.cards[id]!)) && peutEnchanter(g, g.cards[id]!, evenement, caster.id));
      const [id] = choisir(c, caster.id, `${sourceName} : quelle Aura mettre sur ${cardName(g, evenement)} ?`, auras, 1, { min: 0 });
      if (!id) return true;
      const aura = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
      log(g, null, `${caster.name} met ${cardName(g, aura)} sur le champ de bataille.`);
      enchanter(g, aura, g.cards[evenement.instanceId]!);
      return true;
    }
    case "attacherJetonCree": {
      const hote = ability ? g.cards[ability.sourceId] : self;
      if (hote?.zone !== "battlefield" || (ability?.sourceMoves !== undefined && (hote.moves ?? 0) !== ability.sourceMoves)) return true;
      for (const id of state.jetonsNommes ?? []) attachByEffect(g, g.cards[id]!, { kind: "card", card: hote });
      return true;
    }
    case "blessuresAuxAutres": {
      // Le joueur défenseur : celui dont la créature bloque (509.1a) ; partie, son dernier contrôleur.
      const id = ability?.eventCardId;
      const defenseur = evenement?.zone === "battlefield" ? evenement.controllerId : evenement?.lastKnown?.controllerId ?? evenement?.controllerId;
      const n = ability?.eventAmount ?? 0;
      if (!defenseur || n <= 0) return true;
      for (const autre of g.players[defenseur]!.zones.battlefield.filter((x) => x !== id && isCreature(g, g.cards[x]!))) state.dealt += dealDamage(g, sourceName, { kind: "card", id: autre }, n, damageFrom);
      return true;
    }
    case "attacherSesEquipements": {
      const hote = ability ? g.cards[ability.sourceId] : self;
      if (hote?.zone !== "battlefield" || !ability?.eventCardId) return true;
      const ids = ability.eventAttachedIds ?? Object.values(g.cards).filter((o) => o.zone === "battlefield" && o.attachedTo === ability.eventCardId).map((o) => o.instanceId);
      for (const id of ids) {
        const o = g.cards[id];
        if (o?.zone === "battlefield" && /\bEquipment\b/.test(currentTypeLine(g, o))) attachByEffect(g, o, { kind: "card", card: g.cards[hote.instanceId]! });
      }
      return true;
    }
    case "detruireSesEquipements": {
      const hote = card(effect.target);
      if (hote?.zone !== "battlefield") return true;
      for (const o of Object.values(g.cards).filter((x) => x.zone === "battlefield" && x.attachedTo === hote.instanceId && /\bEquipment\b/.test(currentTypeLine(g, x)))) c.destroy(o);
      return true;
    }
    case "exilerUneDuLot": {
      const ids = (ability?.batch ?? (ability?.eventCardId ? [ability.eventCardId] : [])).filter((id) => g.cards[id]?.zone === "battlefield" && isCreature(g, g.cards[id]!));
      const [id] = choisir(c, caster.id, `${sourceName} : quelle créature exiler ?`, ids, 1, { min: 0, conseil: (x) => (g.cards[x]!.controllerId === caster.id ? -1 : (g.cardData[g.cards[x]!.cardId]?.manaValue ?? 0)) });
      if (!id) return true;
      const nom = cardName(g, g.cards[id]!);
      const parti = moveCardTo(g, id, "exile", "top");
      if (parti.zone === "exile" && ability) editCardOf(g, parti).exiledWith = ability.sourceId;
      state.exiledThisWay.push(parti.instanceId);
      log(g, null, `${nom} est exilé(e) (${sourceName}).`);
      return true;
    }
    case "terrainsDeLaMain": {
      const terrains = caster.zones.hand.filter((id) => /\bLand\b/.test(currentTypeLine(g, g.cards[id]!)));
      const n = Math.min(terrains.length, amountOf(effect.max));
      const pris = n > 0 ? choisir(c, caster.id, `${sourceName} : quel terrain mettre sur le champ de bataille ?`, terrains, n, { min: 0 }) : [];
      for (const id of pris) log(g, null, `${caster.name} met ${cardName(g, moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id, ...(effect.tapped ? { tapped: true } : {}) }))} sur le champ de bataille.`);
      return true;
    }
    case "sacrifierHote": {
      const hote = self?.attachedTo ? g.cards[self.attachedTo] : undefined;
      if (hote?.zone !== "battlefield" || hote.controllerId !== caster.id) return true;
      const nom = cardName(g, hote);
      if (sacrificePermanent(g, hote)) log(g, null, `${caster.name} sacrifie ${nom} (${sourceName}).`);
      return true;
    }
    case "lancerDuCimetiereAdverse": {
      const joueur = ability?.eventPlayerId ? g.players[ability.eventPlayerId] : undefined;
      const ids = (joueur?.zones.graveyard ?? []).filter((id) => matchesCardInHand(g, g.cards[id]!, effect.filtre, caster.id));
      // Un seul sort : le lancer retire la permission des autres (`consumeOneOf`).
      const groupe = `${source.instanceId}:${g.turn.number}:${ids.join(",")}`;
      for (const id of ids) editCard(g, id).castPermission = { free: false, turn: g.turn.number, reason: `${sourceName}, depuis le cimetière`, caster: caster.id, oneOf: groupe, ...(effect.toutesCouleurs ? { anyColor: true } : {}) };
      log(g, null, ids.length > 0 ? `${caster.name} peut lancer ce tour l'une de ces cartes du cimetière de ${joueur!.name} : ${ids.map((id) => cardName(g, g.cards[id]!)).join(", ")} (${sourceName}).` : `${sourceName} : aucune carte à lancer dans ce cimetière.`);
      return true;
    }
    default:
      return false;
  }
}

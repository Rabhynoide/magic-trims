import { creatureStats, isCreature, objectInfo } from "../combat.js";
import type { Effect } from "../effects-types.js";
import { matchesCardInHand, matchesPermanent } from "../effects-match.js";
import { editCard } from "../etat-copie.js";
import { addContinuousEffect, addPtBoost } from "../layers.js";
import { cardName, log, moveCardTo } from "../reducer.js";
import { choisir } from "./chapitres.js";
import type { EffectContext } from "./context.js";
import { attachByEffect } from "./modifications.js";

const valeur = (c: EffectContext, id: string): number => c.g.cardData[c.g.cards[id]!.cardId]?.manaValue ?? 0;

/** Ceux qui ont la plus grande valeur de mana ou force de ces permanents ; tous sans précision. */
function lesPlusGrands(c: EffectContext, ids: string[], quoi: "manaValue" | "power" | undefined): string[] {
  if (!quoi) return ids;
  const mesure = (id: string): number => (quoi === "power" ? creatureStats(c.g, c.g.cards[id]!).power : objectInfo(c.g, c.g.cards[id]!).manaValue);
  const max = Math.max(...ids.map(mesure));
  return ids.filter((id) => mesure(id) === max);
}

/** Effets de `lecteurs/attaque.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyAttaqueEffect(c: EffectContext, effect: Effect): boolean {
  const { g, caster, ability, sourceName, targets, card, self, state } = c;
  switch (effect.type) {
    case "exilerLesSiens": {
      // 101.4 : chacun choisit, puis tout est exilé en même temps.
      const choisis = c.whoOf(effect.who).flatMap((p) => choisir(c, p.id, `${sourceName} : quel permanent exiler ?`, lesPlusGrands(c, p.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.filtre, p.id)), effect.plusGrande), effect.nombre, { conseil: (id) => -valeur(c, id) }));
      for (const id of choisis) {
        const nom = cardName(g, g.cards[id]!);
        moveCardTo(g, id, "exile", "top");
        if (g.cards[id]?.zone === "exile") state.exiledThisWay.push(id);
        log(g, null, `${nom} est exilé(e) (${sourceName}).`);
      }
      return true;
    }
    case "attacherCibles": {
      const hote = effect.a === "source" ? self : ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (hote?.zone !== "battlefield" || !isCreature(g, hote)) return true;
      targets.slice(effect.debut).forEach((_, i) => {
        const e = card(effect.debut + i);
        if (e) attachByEffect(g, e, { kind: "card", card: g.cards[hote.instanceId]! });
      });
      return true;
    }
    case "attacherAuJoueur": {
      const [joueur] = c.whoOf(effect.who);
      if (self?.zone === "battlefield" && joueur) attachByEffect(g, self, { kind: "player", id: joueur.id });
      return true;
    }
    case "choisirDansTonCimetiere": {
      const [joueur] = c.whoOf(effect.who);
      if (!joueur) return true;
      const cartes = caster.zones.graveyard.filter((id) => matchesCardInHand(g, g.cards[id]!, effect.filtre, caster.id));
      const [id] = choisir(c, joueur.id, `${sourceName} : quelle carte de ce cimetière ?`, cartes, 1, { conseil: (x) => -valeur(c, x) });
      if (!id) return true;
      const nom = cardName(g, g.cards[id]!);
      const mv = valeur(c, id);
      log(g, null, `${joueur.name} choisit ${nom} dans le cimetière de ${caster.name}.`);
      if (effect.vers === "battlefield") {
        // « with an additional +1/+1 counter on it » : il arrive avec (614.12).
        if (effect.marqueurs) editCard(g, id).enterExtraCounters = [...(g.cards[id]!.enterExtraCounters ?? []), { kind: "+1/+1", n: effect.marqueurs }];
        moveCardTo(g, id, "battlefield", "top");
        const venu = g.cards[id];
        if (venu?.zone === "battlefield" && effect.devient) addContinuousEffect(g, { layer: 4, duration: { type: "forever" }, affected: [id], mod: { kind: "addSubtypes", subtypes: [effect.devient] } });
      } else moveCardTo(g, id, "hand", "top");
      if (effect.bonusValeur && self?.zone === "battlefield" && mv > 0) addPtBoost(g, self, mv, 0);
      return true;
    }
    default:
      return false;
  }
}

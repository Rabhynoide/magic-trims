import type { Effect } from "../effects.js";
import { matchesPermanent } from "../effects.js";
import { cardName, changeLife, drawCards, log } from "../reducer.js";
import { apnapRank, applySpellEffects } from "../reducer-effets.js";
import { announceReveal, shuffleLibrary } from "../reducer-instances.js";
import { sacrificePermanent } from "../reducer-permanents.js";
import { currentTypeLine } from "../reducer-mana.js";
import { discardCard, discardCards, moveCardTo } from "../reducer-zones.js";
import { sacrifiables } from "../statics.js";
import { askReplacementChoice } from "../replacement.js";
import type { CardInstanceId, PlayerState } from "../types.js";
import type { EffectContext } from "./context.js";

type SurLeChamp = Extract<Effect, { type: "surLeChamp" }>;

const QUESTION: Record<SurLeChamp["action"], string> = {
  defausser: "quelle carte défausser ?",
  sacrifier: "quel permanent sacrifier ?",
  renvoyer: "quel permanent renvoyer dans la main de son propriétaire ?",
  exilerDuCimetiere: "quelle carte de ton cimetière exiler ?",
  reprendre: "quelle carte de ton cimetière reprendre en main ?",
  reanimer: "quelle carte de ton cimetière mettre sur le champ de bataille ?",
};

/** Ce qui arrive à la place d'un autre événement (614) : choix faits sur-le-champ, effets « until end of turn ». Faux si l'effet n'est pas de cette famille. */
export function applyRemplacementsEffect(c: EffectContext, effect: Effect): boolean {
  const { g, source, caster, ability, sourceName, targets, legal, amountOf, whoOf } = c;
  switch (effect.type) {
    case "surLeChamp": {
      const n = Math.max(0, amountOf(effect.count));
      const { action } = effect;
      const enJeu = action === "sacrifier" || action === "renvoyer";
      const possibles = (p: PlayerState): CardInstanceId[] => {
        const zone = action === "sacrifier" ? sacrifiables(g, caster.id, p.id, p.zones.battlefield) : enJeu ? p.zones.battlefield : action === "defausser" ? p.zones.hand : p.zones.graveyard;
        return zone.filter((id) => {
          const x = g.cards[id]!;
          if (enJeu) return !effect.filter || matchesPermanent(g, x, effect.filter, p.id);
          return !effect.types || effect.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(currentTypeLine(g, x)));
        });
      };
      // 101.4 : chacun choisit dans l'ordre du tour, puis tout a lieu en même temps.
      const choix = [...whoOf(effect.who)]
        .sort((a, b) => apnapRank(g, a.id) - apnapRank(g, b.id))
        .map((p) => {
          const reste = possibles(p);
          const pris: CardInstanceId[] = [];
          while (pris.length < n && reste.length > 0) {
            const id = reste.length <= n - pris.length ? reste[0]! : askReplacementChoice(p.id, `${sourceName} : ${QUESTION[action]}${n > 1 ? ` (${pris.length + 1} sur ${n})` : ""}`, reste.map((x) => ({ id: x, label: cardName(g, g.cards[x]!) })), reste[0]!, action === "defausser");
            pris.push(id);
            reste.splice(reste.indexOf(id), 1);
          }
          return { p, pris };
        });
      let faits = 0;
      for (const { p, pris } of choix) {
        if (pris.length === 0) continue;
        faits += pris.length;
        const noms = pris.map((id) => cardName(g, g.cards[id]!)).join(", ");
        switch (action) {
          case "defausser":
            if (pris.length === 1) discardCard(g, pris[0]!);
            else discardCards(g, pris);
            log(g, null, `${p.name} défausse ${noms} (${sourceName}).`);
            break;
          case "sacrifier":
            for (const id of pris) if (g.cards[id]?.zone === "battlefield") sacrificePermanent(g, g.cards[id]!);
            log(g, null, `${p.name} sacrifie ${noms} (${sourceName}).`);
            break;
          case "renvoyer":
            for (const id of pris) moveCardTo(g, id, "hand", "top");
            log(g, null, `${p.name} renvoie ${noms} dans la main de son propriétaire (${sourceName}).`);
            break;
          case "exilerDuCimetiere":
            for (const id of pris) moveCardTo(g, id, "exile", "top");
            log(g, null, `${p.name} exile ${noms} de son cimetière (${sourceName}).`);
            break;
          case "reprendre":
            for (const id of pris) moveCardTo(g, id, "hand", "top");
            log(g, null, `${p.name} reprend ${noms} en main (${sourceName}).`);
            break;
          case "reanimer":
            for (const id of pris) moveCardTo(g, id, "battlefield", "top", { controllerId: p.id });
            log(g, null, `${p.name} met ${noms} sur le champ de bataille (${sourceName}).`);
            break;
        }
      }
      // « If you can't, … » : quelqu'un n'a pas pu tout faire ; « If the player discards a card this way, … ».
      const suite = choix.some(({ pris }) => pris.length < n) ? effect.sinon : faits > 0 ? effect.siFait : undefined;
      if (suite) applySpellEffects(g, source, suite, targets, legal);
      return true;
    }
    case "piocheRevelee": {
      const avant = new Set(caster.zones.hand);
      drawCards(g, caster, 1);
      const id = caster.zones.hand.find((x) => !avant.has(x));
      if (!id) return true;
      const nom = cardName(g, g.cards[id]!);
      announceReveal(g, caster.id, [id]);
      log(g, null, `${caster.name} pioche et révèle ${nom} (${sourceName}).`);
      if (!effect.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(currentTypeLine(g, g.cards[id]!)))) return true;
      const paie = caster.life >= effect.pv && askReplacementChoice(caster.id, `${sourceName} : payer ${effect.pv} PV pour garder ${nom} ?`, [{ id: "yes", label: `Payer ${effect.pv} PV` }, { id: "no", label: `Défausser ${nom}` }], caster.life > 2 * effect.pv ? "yes" : "no") === "yes";
      // 119.4 : payer des points de vie, c'est les perdre ; impossible quand ils ne peuvent pas changer.
      if (paie && changeLife(g, caster.id, -effect.pv) !== 0) return true;
      discardCard(g, id);
      log(g, null, `${caster.name} défausse ${nom} (${sourceName}).`);
      return true;
    }
    case "statiqueTour": {
      const tenants = (g.statiquesTour ??= []);
      const porteur = (ability ? g.cards[ability.sourceId] : undefined) ?? source;
      tenants.push({ id: Math.max(0, ...tenants.map((x) => x.id)) + 1, controllerId: caster.id, sourceName, source: structuredClone(porteur), statique: effect.statique, ...(effect.uneFois ? { uneFois: true } : {}) });
      log(g, null, `${sourceName} : son effet de remplacement s'applique jusqu'à la fin du tour pour ${caster.name}.`);
      return true;
    }
    case "exilerLaSource": {
      const moi = ability ? g.cards[ability.sourceId] : undefined;
      if (moi?.zone !== "battlefield") return true;
      const nom = cardName(g, moi);
      moveCardTo(g, moi.instanceId, "exile", "top");
      log(g, null, `${nom} est exilé(e).`);
      return true;
    }
    case "toutMelanger": {
      const siens = Object.values(g.cards).filter((x) => x.zone === "battlefield" && x.ownerId === caster.id).map((x) => x.instanceId);
      for (const id of [...caster.zones.hand, ...caster.zones.graveyard, ...siens]) if (g.cards[id]) moveCardTo(g, id, "library", "top");
      shuffleLibrary(g, caster);
      log(g, null, `${caster.name} mélange sa main, son cimetière et tous ses permanents dans sa bibliothèque (${sourceName}).`);
      return true;
    }
    case "pvDeDepart": {
      const pv = caster.id === g.archenemyId ? g.settings.archenemyLife : g.settings.startingLife;
      if (caster.life !== pv) changeLife(g, caster.id, pv - caster.life);
      log(g, null, `Le total de vie de ${caster.name} devient ${caster.life}.`);
      return true;
    }
    case "detruireAuLieuDesBlessures": {
      const t = legal[effect.target] ? targets[effect.target] : undefined;
      const visee = t?.kind === "card" ? g.cards[t.id] : undefined;
      if (visee?.zone !== "battlefield") return true;
      (g.detruitesAuLieu ??= []).push({ cardId: visee.instanceId, moves: visee.moves ?? 0, sourceName, controllerId: caster.id });
      log(g, null, `${sourceName} : les prochaines blessures infligées à ${cardName(g, visee)} ce tour la détruisent à la place.`);
      return true;
    }
  }
  return false;
}

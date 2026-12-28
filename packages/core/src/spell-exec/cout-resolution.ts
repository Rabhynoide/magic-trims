/**
 * 603.12 / 608.2c : « you may <coût>. When you do, … » : le coût facultatif est payé pendant la résolution (`mayPayCost`).
 * Le joueur décide alors s'il paie, puis choisit les objets qui paient (une question par objet, `askReplacementChoice`) ;
 * la capacité réflexe qui suit (`reflexive` avec `afterCost`) n'existe que si le coût a été payé (`state.paid`).
 */
import { editCardOf } from "../etat-copie.js";
import { sacrificedInfo } from "../combat.js";
import { isLegalTarget, matchesCardInHand, matchesPermanent, permanentLabel } from "../effects.js";
import { graveyardLabel, type Effect } from "../effects-types.js";
import { addCounters, cardName, currentTypeLine, discardCard, log, moveCardTo, payLife, plural, removeCounters, sacrificePermanent, spendEnergy, tapCard } from "../reducer.js";
import { choisirFletrie, choisirMaitriseEau, choisirPreuves, creaturesAFletrir, exilerPreuves, peutMaitriserEau, peutPayerMana, peutRassemblerPreuves } from "../reducer-mots-cles-cout.js";
import { payMana } from "../reducer-pile.js";
import { askReplacementChoice } from "../replacement.js";
import { typeLineHasCreatureType } from "../statics.js";
import type { CardInstance, GameState } from "../types.js";
import type { EffectContext } from "./context.js";

export function applyMayPayCost(c: EffectContext, effect: Extract<Effect, { type: "mayPayCost" }>): void {
  const { g, ability, sourceName, state, source } = c;
  // Chain of Vapor : « that permanent's controller may … » ; ce joueur parti, personne ne paie.
  const caster = effect.who ? c.whoOf(effect.who)[0] : c.caster;
  if (!caster) return;
  // « pay life equal to its power » : une quantité négative vaut 0 (107.1b).
  const cost = effect.cost.lifeOf !== undefined ? { ...effect.cost, life: Math.max(0, c.amountOf(effect.cost.lifeOf)) } : effect.cost;
  if (effect.cost.lifeOf !== undefined) cost.text = `payer ${cost.life} PV`;
  const sourceId = ability?.sourceId ?? source.instanceId;
  const host = g.cards[sourceId];
  const onField = (k: CardInstance | undefined): k is CardInstance => !!k && k.zone === "battlefield" && k.controllerId === caster.id;
  const yours = caster.zones.battlefield.map((id) => g.cards[id]!).filter((k) => onField(k));
  const sacrifiable = cost.sacrifice ? yours.filter((k) => matchesPermanent(g, k, cost.sacrifice!.filter, caster.id) && !(cost.sacrifice!.another && k.instanceId === sourceId)) : [];
  const tappable = cost.tapOthers ? yours.filter((k) => !k.tapped && !((cost.tapOthers!.another || cost.tapSelf) && k.instanceId === sourceId) && matchesPermanent(g, k, cost.tapOthers!.filter, caster.id)) : [];
  const revenables = cost.returnToHand ? yours.filter((k) => matchesPermanent(g, k, cost.returnToHand!.filter, caster.id) && !(cost.returnToHand!.another && k.instanceId === sourceId)) : [];
  const comptes = (k: CardInstance) => Object.entries(k.counters).filter(([, n]) => (n ?? 0) > 0).map(([kind]) => kind);
  const demarquables = cost.removeCounterFrom ? yours.filter((k) => comptes(k).length > 0 && matchesPermanent(g, k, cost.removeCounterFrom!.filter, caster.id)) : [];
  const exileSpec = cost.exileFromGraveyard ? { label: graveyardLabel(cost.exileFromGraveyard.filter), graveyard: cost.exileFromGraveyard.filter } : undefined;
  const exilable = exileSpec ? caster.zones.graveyard.filter((id) => id !== sourceId && isLegalTarget(g, exileSpec, { kind: "card", id }, caster.id)).map((id) => g.cards[id]!) : [];
  const d = cost.discard;
  const discardable = d
    ? caster.zones.hand.map((id) => g.cards[id]!).filter((k) => {
        const data = g.cardData[k.cardId];
        const typeLine = data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "";
        if (d.type && !new RegExp(`\\b${d.type}\\b`, "i").test(typeLine)) return false;
        if (d.subtype && !typeLineHasCreatureType(typeLine, data?.oracleText ?? "", d.subtype)) return false;
        return !d.filter || matchesCardInHand(g, k, d.filter, caster.id);
      })
    : [];
  // 118.3 : un coût ne se paie que s'il peut l'être en entier (119.4 : assez de points de vie).
  const payable =
    (!cost.tapSelf || (onField(host) && !host.tapped)) &&
    (!cost.life || caster.life >= cost.life) &&
    (!cost.energy || (caster.counters.energy ?? 0) >= cost.energy) &&
    (!cost.sacrifice || sacrifiable.length >= cost.sacrifice.count) &&
    (!cost.tapOthers || tappable.length >= cost.tapOthers.count) &&
    (!cost.returnToHand || revenables.length >= cost.returnToHand.count) &&
    (!cost.exileSelfFromGraveyard || host?.zone === "graveyard") &&
    (!cost.exileFromGraveyard || exilable.length >= cost.exileFromGraveyard.count) &&
    (!d || discardable.length >= d.count) &&
    (!cost.removeCounterFrom || demarquables.length > 0) &&
    (!cost.removeCounter || (onField(host) && (host.counters[cost.removeCounter.kind] ?? 0) >= cost.removeCounter.count));
  // 701.68b, 701.59b, 701.4a : on ne peut pas choisir une action de mot-clé qu'on ne peut pas faire.
  const flechissables = cost.blight ? creaturesAFletrir(g, caster.id) : [];
  const vus = cost.behold
    ? [...yours, ...caster.zones.hand.map((id) => g.cards[id]!)].filter((k) => {
        const data = g.cardData[k.cardId];
        return typeLineHasCreatureType(k.zone === "battlefield" ? currentTypeLine(g, k) : (data?.typeLine ?? ""), data?.faces?.[k.faceIndex]?.oracleText ?? data?.oracleText ?? "", cost.behold!);
      })
    : [];
  const faisable = (!cost.blight || flechissables.length > 0) && (!cost.evidence || peutRassemblerPreuves(g, caster.id, cost.evidence)) && (!cost.waterbend || peutMaitriserEau(g, caster, cost.waterbend)) && (!cost.mana || peutPayerMana(g, caster, cost.mana)) && (!cost.behold || vus.length > 0);
  if (!payable || !faisable) {
    log(g, null, `${sourceName} : ${caster.name} ne peut pas ${cost.text.replace(/^you may /i, "")}.`);
    return;
  }
  // Conseil (bot) : une quantité variable de points de vie ne se paie que s'il en reste au moins dix.
  const yes = askReplacementChoice(caster.id, `${sourceName} : ${effect.cost.lifeOf !== undefined ? cost.text : `payer « ${cost.text} »`} ?`, [{ id: "yes", label: "Payer" }, { id: "no", label: "Ne pas payer" }], effect.who || (effect.cost.lifeOf !== undefined && caster.life - cost.life! < 10) ? "no" : "yes");
  if (yes !== "yes") {
    log(g, null, `${caster.name} ne paie pas « ${cost.text} » (${sourceName}).`);
    return;
  }
  // Une question par objet ; s'il en reste juste assez, ils sont pris sans question. Le bot prend les moins chers.
  const pick = (cands: CardInstance[], n: number, what: string): CardInstance[] => {
    const left = [...cands].sort((a, b) => (g.cardData[a.cardId]?.manaValue ?? 0) - (g.cardData[b.cardId]?.manaValue ?? 0));
    const out: CardInstance[] = [];
    for (let k = 0; k < n; k++) {
      if (left.length === n - k) {
        out.push(...left);
        break;
      }
      const id = askReplacementChoice(caster.id, `${sourceName} : ${what}${n > 1 ? ` (${k + 1} sur ${n})` : ""}`, left.map((x) => ({ id: x.instanceId, label: cardName(g, x) })), left[0]!.instanceId);
      const i = Math.max(0, left.findIndex((x) => x.instanceId === id));
      out.push(left.splice(i, 1)[0]!);
    }
    return out;
  };
  const toSacrifice = cost.sacrifice ? pick(sacrifiable, cost.sacrifice.count, `quel(le) ${permanentLabel(cost.sacrifice.filter)} sacrifier ?`) : [];
  const toTap = cost.tapOthers ? pick(tappable, cost.tapOthers.count, `quel(le) ${permanentLabel(cost.tapOthers.filter)} engager ?`) : [];
  const aRendre = cost.returnToHand ? pick(revenables, cost.returnToHand.count, `quel(le) ${permanentLabel(cost.returnToHand.filter)} renvoyer en main ?`) : [];
  const aDemarquer = cost.removeCounterFrom ? pick(demarquables, 1, "sur quel permanent retirer un marqueur ?")[0] : undefined;
  let sorteRetiree: string | undefined;
  if (aDemarquer) {
    const sortes = comptes(aDemarquer);
    sorteRetiree = sortes.length === 1 ? sortes[0]! : askReplacementChoice(caster.id, `${sourceName} : quel marqueur retirer de ${cardName(g, aDemarquer)} ?`, sortes.map((kind) => ({ id: kind, label: kind })), sortes[0]!);
  }
  const toExile = cost.exileFromGraveyard ? pick(exilable, cost.exileFromGraveyard.count, `quelle carte de ton cimetière exiler ?`) : [];
  const toDiscard = d ? pick(discardable, d.count, "quelle carte défausser ?") : [];
  const aFletrir = cost.blight ? choisirFletrie(g, caster.id, cost.blight, sourceName) : undefined;
  const aVoir = cost.behold ? pick(vus, 1, `quel(le) ${cost.behold} choisir ou révéler ?`) : [];
  const aExilerPreuves = cost.evidence ? choisirPreuves(g, caster.id, cost.evidence, sourceName) : [];
  const engages = cost.waterbend ? choisirMaitriseEau(g, caster, cost.waterbend, sourceName) : [];
  if (cost.waterbend) payMana(g, caster, cost.waterbend, 0, -engages.length, undefined, `payer « ${cost.text} »`);
  if (cost.mana) payMana(g, caster, cost.mana, 0, 0, undefined, `payer « ${cost.text} »`);
  const objects = [...(aDemarquer ? [aDemarquer] : []), ...toSacrifice, ...toTap, ...aRendre, ...toExile, ...toDiscard, ...(aFletrir ? [aFletrir] : []), ...aVoir, ...aExilerPreuves, ...engages].map((k) => cardName(g, k));
  if (cost.tapSelf && host) tapCard(g, editCardOf(g, host));
  for (const k of toTap) tapCard(g, editCardOf(g, k));
  if (cost.life) payLife(g, caster, cost.life);
  // Payer des points de vie, c'est les perdre (119.4) : « that many » de la suite.
  if (cost.lifeOf !== undefined) state.lost = cost.life ?? 0;
  if (cost.energy) spendEnergy(g, caster, cost.energy);
  if (cost.removeCounter && host) removeCounters(g, host, cost.removeCounter.kind, cost.removeCounter.count);
  if (aDemarquer && sorteRetiree) removeCounters(g, aDemarquer, sorteRetiree, 1);
  if (toSacrifice.some((k) => k.isCommander)) state.sacrificedCommander = true;
  for (const k of toSacrifice) {
    // La capacité réflexe lit la créature sacrifiée (« the sacrificed creature's power », 608.2h).
    if (ability) ability.sacrificedStats = sacrificedInfo(g, k);
    sacrificePermanent(g, k);
  }
  for (const k of aRendre) moveCardTo(g, k.instanceId, "hand", "top");
  for (const k of toExile) moveCardTo(g, k.instanceId, "exile", "top");
  if (cost.exileSelfFromGraveyard && host) moveCardTo(g, host.instanceId, "exile", "top");
  for (const k of toDiscard) discardCard(g, k.instanceId, { cost: true });
  if (aFletrir) addCounters(g, aFletrir, "-1/-1", cost.blight!);
  if (cost.evidence) exilerPreuves(g, caster.id, aExilerPreuves);
  state.paid = true;
  state.optionalDone = true;
  log(g, null, `${caster.name} paie « ${cost.text} » (${sourceName})${objects.length > 0 ? ` : ${objects.join(", ")}` : ""}${cost.life ? `, ${plural(cost.life, "PV")}` : ""}.`);
}

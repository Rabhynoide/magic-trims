/**
 * 603.12 / 608.2c : « you may <coût>. When you do, … » : le coût facultatif est payé pendant la résolution (`mayPayCost`).
 * Le joueur décide alors s'il paie, puis choisit les objets qui paient (une question par objet, `askReplacementChoice`) ;
 * la capacité réflexe qui suit (`reflexive` avec `afterCost`) n'existe que si le coût a été payé (`state.paid`).
 */
import { editCardOf } from "../etat-copie.js";
import { creatureStats, isCreature, sacrificedInfo } from "../combat.js";
import { isLegalTarget, matchesCardInHand, matchesPermanent, permanentLabel } from "../effects.js";
import { graveyardLabel, type Effect } from "../effects-types.js";
import { addCounters, cardName, currentTypeLine, discardCard, emit, log, moveCardTo, payLife, plural, removeCounters, sacrificePermanent, spendEnergy, tapCard } from "../reducer.js";
import { askReplacementChoice } from "../replacement.js";
import { countersForbiddenOn, typeLineHasCreatureType } from "../statics.js";
import type { CardInstance, GameState, PlayerId } from "../types.js";
import type { EffectContext } from "./context.js";

/** 701.68a : les créatures sur lesquelles ce joueur peut mettre des marqueurs -1/-1 en flétrissant. */
function creaturesAFletrir(g: GameState, playerId: PlayerId): CardInstance[] {
  return g.players[playerId]!.zones.battlefield.map((id) => g.cards[id]!).filter((k) => k.controllerId === playerId && isCreature(g, k) && !countersForbiddenOn(g, k));
}

/** 701.68a : la créature choisie par ce joueur pour « blight N » (celle qui survit est proposée d'abord, puis la moins chère), ou rien s'il n'en contrôle pas. */
export function choisirFletrie(g: GameState, playerId: PlayerId, n: number, sourceName: string): CardInstance | undefined {
  const survit = (k: CardInstance) => (creatureStats(g, k).toughness > n ? 0 : 1);
  const cands = creaturesAFletrir(g, playerId).sort((a, b) => survit(a) - survit(b) || (g.cardData[a.cardId]?.manaValue ?? 0) - (g.cardData[b.cardId]?.manaValue ?? 0));
  if (cands.length < 2) return cands[0];
  const id = askReplacementChoice(playerId, `${sourceName} : sur quelle créature mettre ${plural(n, "marqueur -1/-1", "marqueurs -1/-1")} ?`, cands.map((k) => ({ id: k.instanceId, label: cardName(g, k), cardId: k.instanceId })), cands[0]!.instanceId);
  return cands.find((k) => k.instanceId === id);
}

export function applyMayPayCost(c: EffectContext, effect: Extract<Effect, { type: "mayPayCost" }>): void {
  const { g, caster, ability, sourceName, state, source } = c;
  const cost = effect.cost;
  const sourceId = ability?.sourceId ?? source.instanceId;
  const host = g.cards[sourceId];
  const onField = (k: CardInstance | undefined): k is CardInstance => !!k && k.zone === "battlefield" && k.controllerId === caster.id;
  const yours = caster.zones.battlefield.map((id) => g.cards[id]!).filter((k) => onField(k));
  const sacrifiable = cost.sacrifice ? yours.filter((k) => matchesPermanent(g, k, cost.sacrifice!.filter, caster.id) && !(cost.sacrifice!.another && k.instanceId === sourceId)) : [];
  const tappable = cost.tapOthers ? yours.filter((k) => !k.tapped && k.instanceId !== sourceId && matchesPermanent(g, k, cost.tapOthers!.filter, caster.id)) : [];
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
    (!cost.exileSelfFromGraveyard || host?.zone === "graveyard") &&
    (!cost.exileFromGraveyard || exilable.length >= cost.exileFromGraveyard.count) &&
    (!d || discardable.length >= d.count) &&
    (!cost.removeCounter || (onField(host) && (host.counters[cost.removeCounter.kind] ?? 0) >= cost.removeCounter.count));
  // 701.68b, 701.59b, 701.4a : on ne peut pas choisir une action de mot-clé qu'on ne peut pas faire.
  const flechissables = cost.blight ? creaturesAFletrir(g, caster.id) : [];
  const preuves = cost.evidence ? caster.zones.graveyard.map((id) => g.cards[id]!) : [];
  const valeur = (k: CardInstance) => g.cardData[k.cardId]?.manaValue ?? 0;
  const vus = cost.behold
    ? [...yours, ...caster.zones.hand.map((id) => g.cards[id]!)].filter((k) => {
        const data = g.cardData[k.cardId];
        return typeLineHasCreatureType(k.zone === "battlefield" ? currentTypeLine(g, k) : (data?.typeLine ?? ""), data?.faces?.[k.faceIndex]?.oracleText ?? data?.oracleText ?? "", cost.behold!);
      })
    : [];
  const faisable = (!cost.blight || flechissables.length > 0) && (!cost.evidence || preuves.reduce((n, k) => n + valeur(k), 0) >= cost.evidence) && (!cost.behold || vus.length > 0);
  if (!payable || !faisable) {
    log(g, null, `${sourceName} : ${caster.name} ne peut pas ${cost.text.replace(/^you may /i, "")}.`);
    return;
  }
  const yes = askReplacementChoice(caster.id, `${sourceName} : payer « ${cost.text} » ?`, [{ id: "yes", label: "Payer" }, { id: "no", label: "Ne pas payer" }], "yes");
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
  const toExile = cost.exileFromGraveyard ? pick(exilable, cost.exileFromGraveyard.count, `quelle carte de ton cimetière exiler ?`) : [];
  const toDiscard = d ? pick(discardable, d.count, "quelle carte défausser ?") : [];
  const aFletrir = cost.blight ? choisirFletrie(g, caster.id, cost.blight, sourceName) : undefined;
  const aVoir = cost.behold ? pick(vus, 1, `quel(le) ${cost.behold} choisir ou révéler ?`) : [];
  // 701.59a : autant de cartes qu'on veut, jusqu'à la valeur demandée ou au-delà ; la plus chère est proposée d'abord.
  const aExilerPreuves: CardInstance[] = [];
  if (cost.evidence) {
    const reste = [...preuves].sort((a, b) => valeur(b) - valeur(a));
    let total = 0;
    while (reste.length > 0) {
      const assez = total >= cost.evidence;
      const options = [...(assez ? [{ id: "fin", label: "Terminer" }] : []), ...reste.map((x) => ({ id: x.instanceId as string, label: `${cardName(g, x)} (${valeur(x)})`, cardId: x.instanceId }))];
      const id = askReplacementChoice(caster.id, `${sourceName} : rassembler des preuves ${cost.evidence} (${total} choisi) : quelle carte de ton cimetière exiler ?`, options, options[0]!.id);
      if (id === "fin") break;
      const k = reste.splice(Math.max(0, reste.findIndex((x) => x.instanceId === id)), 1)[0]!;
      aExilerPreuves.push(k);
      total += valeur(k);
    }
  }
  const objects = [...toSacrifice, ...toTap, ...toExile, ...toDiscard, ...(aFletrir ? [aFletrir] : []), ...aVoir, ...aExilerPreuves].map((k) => cardName(g, k));
  if (cost.tapSelf && host) tapCard(g, editCardOf(g, host));
  for (const k of toTap) tapCard(g, editCardOf(g, k));
  if (cost.life) payLife(g, caster, cost.life);
  if (cost.energy) spendEnergy(g, caster, cost.energy);
  if (cost.removeCounter && host) removeCounters(g, host, cost.removeCounter.kind, cost.removeCounter.count);
  if (toSacrifice.some((k) => k.isCommander)) state.sacrificedCommander = true;
  for (const k of toSacrifice) {
    // La capacité réflexe lit la créature sacrifiée (« the sacrificed creature's power », 608.2h).
    if (ability) ability.sacrificedStats = sacrificedInfo(g, k);
    sacrificePermanent(g, k);
  }
  for (const k of toExile) moveCardTo(g, k.instanceId, "exile", "top");
  if (cost.exileSelfFromGraveyard && host) moveCardTo(g, host.instanceId, "exile", "top");
  for (const k of toDiscard) discardCard(g, k.instanceId, { cost: true });
  if (aFletrir) addCounters(g, aFletrir, "-1/-1", cost.blight!);
  for (const k of aExilerPreuves) moveCardTo(g, k.instanceId, "exile", "top");
  if (cost.evidence) emit(g, { type: "evidenceCollected", playerId: caster.id });
  state.paid = true;
  state.optionalDone = true;
  log(g, null, `${caster.name} paie « ${cost.text} » (${sourceName})${objects.length > 0 ? ` : ${objects.join(", ")}` : ""}${cost.life ? `, ${plural(cost.life, "PV")}` : ""}.`);
}

import { editCard } from "../etat-copie.js";
import type { Effect } from "../effects.js";
import { cardName, log, moveCardTo } from "../reducer.js";
import { shuffleInPlace } from "../rng.js";
import type { CardInstance, CardInstanceId } from "../types.js";
import type { EffectContext } from "./context.js";
import { exileesAinsi, filtreCartes } from "./lancer-gratuit.js";

type Permission = Extract<Effect, { type: "permissionExil" }>;

const DUREE: Record<Permission["until"], string> = {
  turn: "ce tour",
  nextTurnEnd: "jusqu'à la fin de son prochain tour",
  nextEndStep: "jusqu'à sa prochaine étape de fin",
  nextUpkeep: "jusqu'au début de son prochain entretien",
  nextTurn: "jusqu'à son prochain tour",
  duringNextTurn: "pendant son prochain tour",
  exiled: "tant qu'elle reste exilée",
  control: "tant qu'il contrôle la source",
  battlefield: "tant que la source reste sur le champ de bataille",
  nextExile: "jusqu'à la prochaine carte exilée par la source",
};

/** Brique « permission de jouer » une carte exilée, pendant une durée et à son rythme habituel (la carte garde sa permission dans `castPermission`). */
export function donnerPermission(c: EffectContext, effect: Permission): void {
  const { g, source, caster, ability, sourceName, eventPlayer } = c;
  const holder = ability?.sourceId ?? source.instanceId;
  const convient = filtreCartes(c, effect.filter ?? {});
  const line = (x: CardInstance) => g.cardData[x.cardId]?.faces?.[0]?.typeLine ?? g.cardData[x.cardId]?.typeLine ?? "";
  const pool = effect.from === "thisWay" ? exileesAinsi(c) : effect.from === "self" ? (g.cards[holder]?.zone === "exile" ? [holder] : []) : Object.values(g.cards).filter((x) => x.zone === "exile" && x.exiledWith === holder && !x.isToken).map((x) => x.instanceId);
  // « until you exile another card with ~ » : la carte exilée la fois d'avant n'est plus jouable.
  if (effect.until === "nextExile") {
    for (const x of Object.values(g.cards)) if (x.zone === "exile" && x.castPermission?.untilNextExileBy === holder && !pool.includes(x.instanceId)) delete editCard(g, x.instanceId).castPermission;
  }
  // 611.2b : « for as long as you control ~ » n'a pas d'effet si la source n'est déjà plus contrôlée (ou plus là) à la résolution.
  const src = g.cards[holder];
  if ((effect.until === "control" && !(src?.zone === "battlefield" && src.controllerId === caster.id)) || (effect.until === "battlefield" && src?.zone !== "battlefield")) {
    log(g, null, `${sourceName} n'est plus là : les cartes exilées ne peuvent pas être jouées.`);
    return;
  }
  const group = effect.oneOf ? `${source.instanceId}:${g.turn.number}:${pool.join(",")}` : undefined;
  const given = new Map<string, CardInstanceId[]>();
  for (const id of pool) {
    const x = g.cards[id]!;
    if (!convient(id) || (effect.castOnly && /\bLand\b/.test(line(x)) && !/\/\//.test(line(x)))) continue;
    const player = effect.who === "owner" ? g.players[x.ownerId] : effect.who === "event" ? eventPlayer : caster;
    if (!player) continue;
    // La carte exilée face cachée peut être regardée par celui qui peut la jouer (406.3).
    if (x.faceDown && !x.revealedTo?.includes(player.id)) editCard(g, id).revealedTo = [...(x.revealedTo ?? []), player.id];
    editCard(g, id).castPermission = {
      free: !!effect.free,
      turn: g.turn.number,
      reason: sourceName,
      caster: player.id,
      ...(effect.castOnly ? {} : { lands: true }),
      ...(effect.anyColor ? { anyColor: true } : {}),
      ...(effect.incoloreLibre ? { incoloreLibre: true as const } : {}),
      ...(effect.anyType ? { anyType: true } : {}),
      ...(effect.exileInstead ? { exileInstead: true } : {}),
      ...(effect.altCost ? { altCost: effect.altCost } : {}),
      ...(effect.costMore ? { costMore: effect.costMore } : {}),
      ...(effect.costMoreAdverse && c.whoOf("opponents").some((o) => o.id === player.id) ? { costMore: effect.costMoreAdverse } : {}),
      ...(effect.vie ? { lifeForMv: true } : {}),
      ...(effect.proprietairePerd ? { proprietairePerd: { sourceId: ability?.sourceId ?? source.instanceId } } : {}),
      ...(effect.landsTapped ? { landsTapped: true } : {}),
      ...(group ? { oneOf: group } : {}),
      ...(effect.when ? { when: { cond: effect.when, sourceId: holder } } : {}),
      ...(effect.until === "exiled" ? { lasting: true } : {}),
      ...(effect.until === "nextTurnEnd" ? { untilNextTurnEnd: true } : {}),
      ...(effect.until === "duringNextTurn" ? { untilNextTurnEnd: true, casterTurnOnly: true, laterTurn: true } : {}),
      ...(effect.until === "nextEndStep" ? { untilNextEndStep: true } : {}),
      ...(effect.until === "nextUpkeep" || effect.until === "nextTurn" ? { until: effect.until } : {}),
      ...(effect.until === "control" ? { whileControls: holder } : {}),
      ...(effect.until === "battlefield" ? { whileOnBattlefield: holder } : {}),
      ...(effect.until === "nextExile" ? { lasting: true, untilNextExileBy: holder } : {}),
    };
    given.set(player.id, [...(given.get(player.id) ?? []), id]);
  }
  for (const [playerId, ids] of given) {
    // Une carte exilée face cachée n'est pas nommée dans le journal (406.3).
    const noms = ids.map((id) => (g.cards[id]!.faceDown || (g.cards[id]!.revealedTo && g.cards[id]!.revealedTo!.length < g.turnOrder.length) ? "une carte exilée face cachée" : cardName(g, g.cards[id]!)));
    log(g, null, `${g.players[playerId]!.name} peut ${effect.castOnly ? "lancer" : "jouer"}${effect.oneOf && ids.length > 1 ? " l'une de ces cartes" : ""}${effect.free ? " sans payer leur coût de mana" : effect.altCost ? ` pour ${effect.altCost} au lieu du coût de mana` : ""}, ${effect.when ? "les tours où la condition est remplie" : DUREE[effect.until]} : ${noms.join(", ")} (${sourceName}).`);
  }
}

/** « Exile a card at random from your graveyard » : dans le cimetière de chaque joueur touché, des cartes tirées au hasard parmi celles qui conviennent. */
export function exilerAuHasard(c: EffectContext, effect: Extract<Effect, { type: "exileRandomGraveyard" }>): void {
  const { g, ability, state, sourceName, whoOf } = c;
  const convient = filtreCartes(c, effect.filter);
  for (const p of whoOf(effect.who)) {
    const options = p.zones.graveyard.filter(convient);
    if (options.length === 0) {
      log(g, null, `${sourceName} : aucune carte à exiler dans le cimetière de ${p.name}.`);
      continue;
    }
    if (effect.count !== "all") {
      g.rngState = shuffleInPlace(options, g.rngState);
      options.splice(effect.count);
    }
    for (const id of options) {
      const moved = moveCardTo(g, id, "exile", "top");
      log(g, null, `${cardName(g, moved)} est exilé(e)${effect.count === "all" ? "" : " au hasard"} du cimetière de ${p.name} (${sourceName}).`);
      if (moved.zone !== "exile") continue;
      if (ability) moved.exiledWith = ability.sourceId;
      state.exiledThisWay.push(moved.instanceId);
    }
  }
}

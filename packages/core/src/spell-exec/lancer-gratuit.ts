import { editCard } from "../etat-copie.js";
import { type Effect, typeLineMatches } from "../effects.js";
import { askReplacementChoice } from "../replacement.js";
import { addRevealed, applySpellEffects, cardName, log, moveCardTo, opponentsOf, plural } from "../reducer.js";
import { shuffleInPlace } from "../rng.js";
import type { CardInstance, CardInstanceId } from "../types.js";
import type { EffectContext } from "./context.js";
import { resolvingStack } from "./lancer-jouer.js";

type CastFree = Extract<Effect, { type: "castFree" }>;

const CARD_TYPES = ["artifact", "battle", "creature", "enchantment", "instant", "kindred", "land", "planeswalker", "sorcery"];

/**
 * Brique commune « lancer sans payer » (608.2g) : les cartes candidates (zone de `from`), filtrées (types, sous-type, borne de valeur de mana,
 * parité, type partagé avec le sort de l'événement), puis un choix du lanceur (ou toutes, `any`), lancées pendant la résolution sans payer
 * leur coût de mana. Un terrain ne se lance jamais (305.9).
 */
export function lancerGratuit(c: EffectContext, effect: CastFree): void {
  const { g, source, caster, ability, sourceName, state, amountOf, targets, legal } = c;
  const typeOf = (x: CardInstance) => {
    const d = g.cardData[x.cardId];
    return d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "";
  };
  // Les cartes d'où l'on choisit, et celles qui suivent `rest` (« the rest ») : regardées, révélées ou exilées par l'effet.
  let pool: CardInstanceId[] = [];
  if (effect.from === "hand") pool = [...caster.zones.hand];
  else if (effect.from === "opponentsHands") pool = opponentsOf(g, caster.id).flatMap((p) => p.zones.hand);
  else if (effect.from === "graveyard") pool = [...caster.zones.graveyard];
  else if (effect.from === "graveyards") pool = g.turnOrder.flatMap((id) => g.players[id]!.zones.graveyard);
  else if (effect.from === "thisWay") pool = (state.revealHits?.length ? state.revealHits : state.exiledThisWay).filter((id) => g.cards[id]?.zone === "exile");
  else if (effect.from === "exiledWith") {
    const holder = ability?.sourceId ?? source.instanceId;
    pool = Object.values(g.cards).filter((x) => x.zone === "exile" && x.exiledWith === holder && !x.isToken).map((x) => x.instanceId);
  } else {
    const n = Math.max(0, amountOf(effect.count ?? 1));
    pool = caster.zones.library.slice(0, n);
    for (const id of pool) {
      if (effect.reveal) addRevealed(g, g.cards[id]!, g.turnOrder);
      else addRevealed(g, g.cards[id]!, [caster.id]);
    }
    if (effect.reveal) log(g, null, `${caster.name} révèle ${pool.length > 0 ? pool.map((id) => cardName(g, g.cards[id]!)).join(", ") : "aucune carte"} (${sourceName}).`);
    else log(g, null, `${caster.name} regarde ${plural(pool.length, "carte")} du dessus de sa bibliothèque (${sourceName}).`);
  }
  // La borne est lue une fois, au moment du choix (608.2h).
  const f = effect.filter;
  const bound = f.mv ? amountOf(f.mv.amount) : 0;
  const eventCard = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
  const otherLine = f.sharesTypeWith === "event" ? (eventCard ? typeOf(eventCard) : "") : f.sharesTypeWith !== undefined ? (c.typeLinesAtStart[f.sharesTypeWith] ?? "") : "";
  const sharedTypes = CARD_TYPES.filter((t) => new RegExp(`\\b${t}\\b`, "i").test(otherLine));
  const ok = (id: CardInstanceId) => {
    const x = g.cards[id];
    const d = x ? g.cardData[x.cardId] : undefined;
    if (!x || !d || x.faceDown && effect.from !== "exiledWith") return false;
    const line = typeOf(x);
    if (/\bLand\b/.test(line) && !/\/\//.test(line)) return false;
    if (f.types && !typeLineMatches(line, f.types)) return false;
    if (f.notTypes && typeLineMatches(line, f.notTypes)) return false;
    if (f.subtype && !new RegExp(`\\b${f.subtype}\\b`).test(line)) return false;
    const mv = d.manaValue ?? 0;
    if (f.mv && !(f.mv.cmp === "lt" ? mv < bound : f.mv.cmp === "eq" ? mv === bound : f.mv.cmp === "ge" ? mv >= bound : mv <= bound)) return false;
    if (f.odd && mv % 2 === 0) return false;
    if (f.sharesTypeWith !== undefined && !sharedTypes.some((t) => new RegExp(`\\b${t}\\b`, "i").test(line))) return false;
    return true;
  };
  const candidates = pool.filter(ok);
  const permission = (id: CardInstanceId) => {
    const x = editCard(g, id);
    x.castPermission = {
      free: true,
      turn: g.turn.number,
      step: g.turn.step,
      ignoreTiming: true,
      reason: sourceName,
      caster: caster.id,
      ...(x.zone === "hand" ? { fromHand: true } : {}),
      ...(x.zone === "library" ? { fromLibrary: true } : {}),
      ...(effect.exileInstead ? { exileInstead: true } : {}),
    };
  };
  const onDecline = effect.ifNotCast ? { onDecline: { sourceId: ability?.sourceId ?? source.instanceId, effects: effect.ifNotCast } } : {};

  if (effect.any) {
    // « any number of spells » : chacun est proposé, un à la fois (608.2g) ; les autres cartes vont avec `rest`.
    const others = pool.filter((id) => !candidates.includes(id));
    const moved = moveRest(c, effect, others);
    for (const id of candidates) permission(id);
    if (candidates.length > 0) {
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: candidates[0]!, playerId: caster.id, declined: declinedOf(effect), ...(moved.length > 0 ? { randomBottom: moved } : {}), ...(candidates.length > 1 ? { queue: candidates.slice(1) } : {}), ...onDecline };
      log(g, null, `${caster.name} peut lancer ${plural(candidates.length, "sort")} sans payer leur coût de mana (${sourceName}).`);
    } else {
      log(g, null, `${caster.name} n'a aucun sort à lancer (${sourceName}).`);
      if (effect.ifNotCast) applySpellEffects(g, source, effect.ifNotCast, targets, legal);
    }
    return;
  }

  // River Song's Diary : « choose one of them at random. You may cast it without paying its mana cost » : la carte est tirée au hasard
  // parmi toutes (706.2 : choix aléatoire), puis proposée seulement si c'est un sort qui convient ; le lanceur peut y renoncer.
  if (effect.random) {
    if (pool.length === 0) return;
    const drawn = [...pool];
    g.rngState = shuffleInPlace(drawn, g.rngState);
    const chosen = drawn[0]!;
    log(g, null, `${sourceName} : ${cardName(g, g.cards[chosen]!)} est choisi(e) au hasard.`);
    if (!candidates.includes(chosen)) return;
    permission(chosen);
    g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: chosen, playerId: caster.id, declined: declinedOf(effect), ...onDecline };
    log(g, null, `${caster.name} peut lancer ${cardName(g, g.cards[chosen]!)} sans payer son coût de mana (${sourceName}).`);
    return;
  }

  // Un seul sort : le lanceur le choisit parmi les candidats (choix privé si les cartes sont cachées : sa main, le dessus regardé).
  let pick: CardInstanceId | undefined;
  if (candidates.length === 1) pick = candidates[0];
  else if (candidates.length > 1) {
    const best = [...candidates].sort((a, b) => (g.cardData[g.cards[b]!.cardId]?.manaValue ?? 0) - (g.cardData[g.cards[a]!.cardId]?.manaValue ?? 0))[0]!;
    const secret = effect.from === "hand" || (effect.from === "libraryTop" && !effect.reveal);
    const answer = askReplacementChoice(
      caster.id,
      `${sourceName} : quel sort lancer sans payer son coût de mana ?`,
      [...candidates.map((id) => ({ id, cardId: id, label: cardName(g, g.cards[id]!) })), { id: "none", label: "Aucun" }],
      best,
      secret,
    );
    pick = answer === "none" ? undefined : answer;
  }
  const moved = [...moveRest(c, effect, pool.filter((id) => id !== pick)), ...(effect.rest === "bottom" && effect.from === "thisWay" ? (state.revealedToBottom ?? []) : [])];
  if (!pick) {
    log(g, null, `${caster.name} ne lance aucun sort ainsi (${sourceName}).`);
    if (effect.ifNotCast) applySpellEffects(g, source, effect.ifNotCast, targets, legal);
    return;
  }
  permission(pick);
  g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: pick, playerId: caster.id, declined: declinedOf(effect), ...(moved.length > 0 ? { randomBottom: moved } : {}), ...onDecline };
  log(g, null, `${caster.name} peut lancer ${cardName(g, g.cards[pick]!)} sans payer son coût de mana (${sourceName}).`);
}

/** Ce que devient la carte proposée si le lanceur y renonce : « the rest » la suit, sinon elle reste où elle est. */
function declinedOf(effect: CastFree): "stay" | "bottom" | "hand" | "graveyard" {
  return effect.rest ?? "stay";
}

/** « Put the rest on the bottom of your library in a random order » / « into your hand » : les cartes non proposées ; rend celles mises dessous. */
function moveRest(c: EffectContext, effect: CastFree, ids: CardInstanceId[]): CardInstanceId[] {
  const { g } = c;
  if (!effect.rest) return [];
  const rest = ids.filter((id) => g.cards[id] && (g.cards[id]!.zone === "exile" || g.cards[id]!.zone === "library"));
  if (effect.rest === "bottom") {
    g.rngState = shuffleInPlace(rest, g.rngState);
    for (const id of rest) moveCardTo(g, id, "library", "bottom");
    return rest;
  }
  for (const id of rest) moveCardTo(g, id, effect.rest, "top");
  return [];
}

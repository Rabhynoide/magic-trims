/**
 * Durée « for as long as … » (611.2b), commune à tous les effets continus : `Effect.tantQue`. L'effet est appliqué comme d'habitude, mais ce qu'il crée
 * dure tant que les conditions sont vraies (`withDuree`, `layers.ts`) ; le journal dit la vraie durée. De même pour « until your next turn / upkeep »
 * et « until the end of your next turn » (`Effect.duration`, `appliquerJusquA`).
 */
import { dureeTantQueFr } from "../card-effects.js";
import { type JusquA } from "../duree-imposee.js";
import type { Effect } from "../effects.js";
import { addContinuousEffect, withDuree } from "../layers.js";
import { cardName } from "../reducer.js";
import { grantAbilityText } from "../reducer-sorts.js";
import type { CardInstance, ContinuousEffect, GameState, TantQue } from "../types.js";
import type { EffectContext } from "./context.js";

/** Applique l'effet pour cette durée ; ne fait rien si une condition est déjà fausse à la résolution. */
export function appliquerTantQue(c: EffectContext, conditions: TantQue[], applique: () => void): void {
  const { g, caster, ability, source } = c;
  const sourceId = ability?.sourceId ?? source.instanceId;
  const debut = g.log.at(-1)?.seq ?? 0;
  withDuree(g, { type: "tantQue", conditions, joueur: caster.id, ...(conditions.includes("monarque") && c.eventPlayer ? { monarque: c.eventPlayer.id } : {}) }, sourceId, applique);
  const src = g.cards[sourceId];
  const duree = dureeTantQueFr({ conditions }, caster.name, src ? cardName(g, src) : c.sourceName);
  for (const e of g.log) if (e.seq > debut && e.message.includes("jusqu'à la fin du tour")) e.message = e.message.replace(/jusqu'à la fin du tour/g, duree);
}

/** Applique l'effet « until your next turn / your next upkeep / the end of your next turn » (611.2b). */
export function appliquerJusquA(c: EffectContext, jusqua: JusquA, applique: () => void): void {
  const { g, caster, ability, source } = c;
  const debut = g.log.at(-1)?.seq ?? 0;
  const playerId = caster.id;
  withDuree(g, jusqua === "untilYourNextTurn" ? { type: "untilTurnOf", playerId } : jusqua === "untilYourNextUpkeep" ? { type: "entretienDe", playerId } : { type: "finDuTourDe", playerId, apres: g.turn.number }, ability?.sourceId ?? source.instanceId, applique);
  const duree = jusqua === "untilYourNextTurn" ? `jusqu'au prochain tour de ${caster.name}` : jusqua === "untilYourNextUpkeep" ? `jusqu'au prochain entretien de ${caster.name}` : `jusqu'à la fin du prochain tour de ${caster.name}`;
  for (const e of g.log) if (e.seq > debut && e.message.includes("jusqu'à la fin du tour")) e.message = e.message.replace(/jusqu'à la fin du tour/g, duree);
}

/**
 * « becomes a 4/5 green Treefolk creature for as long as … » : les mêmes changements que `animate`, en effets continus stockés (couches 4 à 7b) au lieu du
 * champ `animated` de la carte, qui ne connaît que la fin du tour et « pour toujours ». Un permanent garde ses autres types de carte (205.1b).
 */
export function animerTantQue(g: GameState, card: CardInstance, effect: Extract<Effect, { type: "animate" }>, base: { power?: number; toughness?: number }): void {
  // Jade Statue : « until end of combat ».
  const duration = { type: effect.duration === "endOfCombat" ? "endOfCombat" : "endOfTurn" } as const;
  const ajoute = (layer: ContinuousEffect["layer"], mod: ContinuousEffect["mod"]) => addContinuousEffect(g, { layer, duration, affected: [card.instanceId], mod });
  ajoute(4, { kind: "addCardTypes", types: ["Creature", ...(effect.types ?? [])], ...(effect.legendary ? { supertypes: ["Legendary"] } : {}) });
  if (effect.subtypes?.length) ajoute(4, { kind: "addSubtypes", subtypes: effect.subtypes, ...(effect.replaceCreatureTypes ? { replaceCreatureTypes: true } : {}) });
  if (effect.colors) ajoute(5, { kind: "setColors", colors: effect.colors });
  if (effect.loseAbilities) ajoute(6, { kind: "loseAllAbilities" });
  if (effect.keywords.length > 0) ajoute(6, { kind: "keywords", keywords: effect.keywords.map((k) => k.toLowerCase()) });
  for (const texte of effect.abilities ?? []) grantAbilityText(g, card, texte, duration);
  if (base.power !== undefined) ajoute("7b", { kind: "basePT", power: base.power, ...(base.toughness !== undefined ? { toughness: base.toughness } : {}) });
}

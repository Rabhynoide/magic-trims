/**
 * « Activate only … » (602.5b) que `parseActivatedLine` ne lit pas avec ses restrictions courantes : la phrase est découpée en morceaux
 * (« during the declare attackers step and only if you've been attacked this step », « as a sorcery and only once », « only if …, and only once each turn »),
 * chacun lu seul : vitesse de rituel, nombre de fois, zone de la source, étape et tour (`parseCastWhen`, commun à « Cast ~ only … »), condition.
 * Dernier recours, tout ou rien : un morceau non lu laisse la phrase entière dans `unknown`.
 */
import { parseConditionActivation } from "./conditions-activation.js";
import { parseCastWhen, parseStaticCondition } from "./statics.js";
import type { StaticAbility, StaticCondition } from "./statics-types.js";

export type QuandActiver = Extract<StaticAbility, { kind: "castWhen" }>;

export interface RestrictionsLues {
  corps: string;
  sorcery?: true;
  oncePerTurn?: true;
  onlyOnce?: true;
  quand?: QuandActiver;
  condition?: StaticCondition;
  /** Glory : « only if this card is in your graveyard » ; Greater Gargadon : « only if this card is suspended » (en exil, 702.62b). */
  zone?: "graveyard" | "exile";
  /** Skyblade's Boon : « only if ~ is on the battlefield or in your graveyard ». */
  aussiCimetiere?: true;
}

export function lireRestrictions(corps: string): RestrictionsLues | null {
  const m = /(?:^|\s+)Activate only ([^."]+)\.?$/i.exec(corps);
  if (!m) return null;
  const out: RestrictionsLues = { corps: corps.slice(0, m.index) };
  const moments: string[] = [];
  const conds: StaticCondition[] = [];
  for (const brut of m[1]!.split(/,? and only |, only (?=if )/i)) {
    const p = brut.trim();
    if (/^as a sorcery$/i.test(p)) out.sorcery = true;
    else if (/^once$/i.test(p)) out.onlyOnce = true;
    else if (/^once each turn$/i.test(p)) out.oncePerTurn = true;
    else if (/^if ~ is in your graveyard$/i.test(p)) out.zone = "graveyard";
    else if (/^if ~ is on the battlefield or in your graveyard$/i.test(p)) out.aussiCimetiere = true;
    else if (/^if /i.test(p) && !/^if you(?:'ve| have) been attacked this step$/i.test(p)) {
      const cond = parseStaticCondition(p.slice(3)) ?? parseConditionActivation(p.slice(3));
      if (!cond) return null;
      if (cond.kind === "selfSuspended") out.zone = "exile";
      conds.push(cond);
    } else moments.push(p);
  }
  if (moments.length > 0) {
    const quand = parseCastWhen(moments.join(" and only "));
    if (quand?.kind !== "castWhen") return null;
    out.quand = quand;
  }
  if (conds.length > 0) out.condition = conds.length === 1 ? conds[0]! : { kind: "all", conds };
  return out;
}

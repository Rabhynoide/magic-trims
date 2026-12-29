import { NUM } from "../text.js";
/** Aides de lecture des sorts partagées par `effects.ts` et les lecteurs (déplacées de `effects.ts`, issue #465). */
import { amount, parsePermanentFilter } from "../effects-filters.js";
import { parseSpellFilter, spellLabel } from "../effects-match.js";
import type { Amount, Effect, PermanentFilter, SpellFilter, TargetSpec, VillainFacing } from "../effects-types.js";
import { countOf, quantityOf } from "../effects-variable.js";
import { parseSpellEffects } from "../effects.js";

/** Coupe une ligne en phrases à chaque « . » suivi d'un blanc, sauf à l'intérieur d'une capacité entre guillemets (Mercenary : « "{T}: … until end of turn. Activate only as a sorcery." » reste une phrase). */
/** L'effet d'un cadeau (702.174d-i), donné au joueur choisi (`who: "gift"`). */
export function giftEffect(kind: string): Effect {
  const creature = (power: string, subtype: string) => ({ power, toughness: power, colors: ["U"], subtypes: [subtype], keywords: [], artifact: false });
  if (kind === "a card") return { type: "draw", who: "gift", count: 1 };
  if (kind === "a tapped fish") return { type: "token", count: 1, token: creature("1", "Fish"), tapped: true, who: "gift" };
  if (kind === "an octopus") return { type: "token", count: 1, token: creature("8", "Octopus"), tapped: false, who: "gift" };
  if (kind === "an extra turn") return { type: "extraTurn", who: "gift" };
  return { type: "namedToken", name: kind === "a food" ? "Food" : "Treasure", count: 1, tapped: false, who: "gift" };
}

/** Une phrase qui crée des jetons et finit par leur capacité entre guillemets (Burn Down the House : « … tokens with "When this token dies, …." They gain haste until end of turn. ») : la phrase suivante est une autre instruction. */
const CREE_AVEC_CAPACITE = /\bcreates? [^"]*\btokens? [^"]*\bwith "[^"]*"(?:,? (?:and )?"[^"]*")*$|\bcreates? [^"]*\btokens? [^"]*\bwith [^"]*"[^"]*"$/i;

export function splitSentencesOutsideQuotes(line: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let quotes = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      quotes++;
      // Delina : « … it has "At end of combat, exile this token." 15—20 | … » : la phrase finit avec la citation (avant une ligne de table de dé).
      // Nissa, Who Shakes the World : « You get an emblem with "Lands you control have indestructible." Search your library … » : de même après le texte d'un emblème.
      if (quotes % 2 === 0 && /\.'?$/.test(line.slice(start, i)) && (/^\s+\d+(?:\s*[—–-]\s*\d+|\+)? \| /.test(line.slice(i + 1)) || ((/\bemblem with "[^"]*"$/i.test(line.slice(start, i + 1)) || CREE_AVEC_CAPACITE.test(line.slice(start, i + 1))) && /^\s+[A-Z]/.test(line.slice(i + 1))))) {
        parts.push(line.slice(start, i + 1));
        start = i + 1;
      }
    } else if (ch === "." && quotes % 2 === 0 && /\s/.test(line[i + 1] ?? "")) {
      parts.push(line.slice(start, i + 1));
      start = i + 1;
    }
  }
  parts.push(line.slice(start));
  return parts.map((x) => x.trim()).filter(Boolean);
}

/** Les cibles visées par la dernière série d'effets de même type (« Tap two target creatures. Put … on each of them. ») : leurs numéros. */
export function eachOfThem(effects: Effect[]): number[] {
  const last = effects.at(-1) as { type: string; target?: unknown } | undefined;
  if (!last || typeof last.target !== "number") return [];
  const out: number[] = [];
  for (let i = effects.length - 1; i >= 0; i--) {
    const e = effects[i] as { type: string; target?: unknown };
    if (e.type !== last.type || typeof e.target !== "number") break;
    out.unshift(e.target);
  }
  return out;
}

/** « an artifact, a creature, an enchantment, and a land », « six lands », « up to two creatures », « a creature or planeswalker » : ce qu'un joueur garde (Cataclysm). */
export function parseKeepGroups(list: string, poolWord: string | undefined): { pool: PermanentFilter; groups: { filter: PermanentFilter; count: number; upTo?: boolean }[] } | null {
  const groups: { filter: PermanentFilter; count: number; upTo?: boolean }[] = [];
  for (const item of list.split(/, (?:and )?|,? and /i)) {
    const m = new RegExp(`^(up to )?${NUM} (.+?)$`, "i").exec(item.trim());
    const count = m && typeof amount(m[2]!) === "number" ? (amount(m[2]!) as number) : null;
    const filter = m && count !== null ? parsePermanentFilter(m[3]!.replace(/(?<=\w)s$/i, "").replace(/\bpermanent$/i, "permanent")) : null;
    if (!m || count === null || !filter) return null;
    groups.push({ filter: { ...filter, controller: "you" }, count, ...(m[1] ? { upTo: true } : {}) });
  }
  if (groups.length === 0) return null;
  const pool: PermanentFilter = /^nonland/i.test(poolWord ?? "") ? { types: [], notTypes: ["land"], controller: "you" } : poolWord || groups.length > 1 ? { types: [], notTypes: [], controller: "you" } : groups[0]!.filter;
  return { pool, groups };
}

/** « for each card in your hand » : le décompte (`countOf`, sinon la formulation « the number of … » de `quantityOf`) et le nombre de mana par unité. */
export function payPer(text: string, each: number): { amount: Amount; each: number } | null {
  const amount = countOf(text) ?? quantityOf(`the number of ${text}`, -1);
  return amount === null ? null : { amount, each };
}

/** Effets qu'une pioche remplacée peut exécuter sur-le-champ : ni cible ni choix du joueur. */
export const DRAW_SHIELD_SAFE = new Set<string>(["life", "token"]);

/** Texte du journal (en français) pour ce qui remplace la pioche. */
export function drawShieldLabel(effects: Effect[]): string {
  return effects
    .map((e) => (e.type === "life" && typeof e.amount === "number" ? (e.amount >= 0 ? `gagner ${e.amount} PV` : `perdre ${-e.amount} PV`) : e.type === "token" ? (e.count === 1 ? "créer un jeton" : "créer des jetons") : "un autre effet"))
    .join(", puis ");
}

/** Éveil : « Awaken 4—{5}{W}{W}{W} » (N, coût). */
export const AWAKEN_RE = /^awaken (\d+)\s*[—–-]\s*((?:\{[^}]+\})+)/im;

/** Choix scélérat : « …, then faces a villainous choice — A, then B, or C » ne se coupe qu'avant le choix (les options gardent leurs « then »). */
export function villainSplit(s: string): string[] | null {
  if (!/villainous choice — /i.test(s)) return null;
  const m = /^(.*?),\s*then\s+(faces? a villainous choice — .+)$/i.exec(s);
  return m ? [m[1]!, m[2]!] : [s];
}

/** Qui fait face au choix scélérat, d'après le sujet de la phrase ; « previousOwner » : le propriétaire de la dernière cible (« Target creature's owner shuffles it …, then faces »). */
export function villainFacing(subject: string): VillainFacing | "previousOwner" | "target" | null {
  const sub = subject.replace(/^then /i, "").trim().toLowerCase();
  if (sub === "") return "previousOwner";
  if (sub === "each opponent") return "opponents";
  if (sub === "each player") return "all";
  if (sub === "you") return "you";
  if (sub === "defending player") return "defending";
  if (sub === "target opponent" || sub === "target player") return "target";
  if (sub === "that player" || sub === "that opponent") return "mostLife";
  let m: RegExpExecArray | null;
  if ((m = /^each opponent who lost (\w+) or more life this turn$/.exec(sub)) && typeof amount(m[1]!) === "number") return { lostLifeAtLeast: amount(m[1]!) as number };
  return null;
}

/** Les deux options d'un choix scélérat, coupées au « , or » qui laisse deux textes entièrement lus, sans cible. */
export function villainOptions(text: string, cardName: string): [{ text: string; effects: Effect[] }, { text: string; effects: Effect[] }] | null {
  const read = (t: string): Effect[] | null => {
    const body = t.trim().replace(/\.$/, "");
    // « A and B » : deux actions de la même option (« Destroy all Dalek creatures and each of your opponents loses life … »).
    const ands = [...body.matchAll(/ and /g)].map((m) => `${body.slice(0, m.index)}. ${body.charAt(m.index! + 5).toUpperCase()}${body.slice(m.index! + 6)}`);
    for (const variant of [body, ...ands]) {
      const r = parseSpellEffects(`${variant.charAt(0).toUpperCase()}${variant.slice(1)}.`, cardName);
      const extra = Object.keys(r).filter((k) => !["targets", "effects", "unknown"].includes(k));
      if (r.unknown.length === 0 && r.targets.length === 0 && r.effects.length > 0 && extra.length === 0) return r.effects;
    }
    return null;
  };
  const cuts = [...text.matchAll(/, or /gi)].map((m) => m.index!);
  for (const at of cuts) {
    const a = text.slice(0, at);
    const b = text.slice(at + ", or ".length);
    const ea = read(a);
    const eb = ea ? read(b) : null;
    if (ea && eb) return [{ text: a.trim(), effects: ea }, { text: b.trim().replace(/\.$/, ""), effects: eb }];
  }
  return null;
}

/**
 * Un objet de la pile désigné par une liste : « spell or ability », « instant spell, sorcery spell, activated ability, or triggered ability ».
 * `null` si un élément n'est ni un sort (éventuellement typé) ni une capacité.
 */
export function stackObjectSpec(text: string): TargetSpec | null {
  const spell: SpellFilter = { types: [], notTypes: [] };
  let anySpell = false;
  let typedSpell = false;
  const stackAbility: { activated?: boolean; triggered?: boolean } = {};
  for (const raw of text.split(/,? or |, /i)) {
    const item = raw.trim().toLowerCase();
    let m: RegExpExecArray | null;
    if (item === "ability") Object.assign(stackAbility, { activated: true, triggered: true });
    else if (item === "activated ability") stackAbility.activated = true;
    else if (item === "triggered ability") stackAbility.triggered = true;
    else if (item === "spell") anySpell = true;
    else if ((m = /^(.+) spell$/.exec(item)) && parseSpellFilter(m[1]!)) {
      const f = parseSpellFilter(m[1]!)!;
      if (f.notTypes.length > 0 || f.legendary || f.colorless) return null;
      spell.types.push(...f.types);
      typedSpell = true;
    } else return null;
  }
  if (anySpell && typedSpell) return null;
  const hasSpell = anySpell || typedSpell;
  const abilityLabel = stackAbility.activated && stackAbility.triggered ? "capacité" : stackAbility.activated ? "capacité activée" : stackAbility.triggered ? "capacité déclenchée" : "";
  const label = [hasSpell ? spellLabel(spell) : "", abilityLabel].filter(Boolean).join(" ou ");
  return { label, ...(hasSpell ? { spell } : {}), ...(abilityLabel ? { stackAbility } : {}) };
}

/** Filtre d'une carte de la main : « land », « basic land », « creature » + « with mana value 3 or less », « Goblin permanent » (sous-type + permanent). */
export function putHandFilter(head: string, tail?: string): PermanentFilter | null {
  // Purphoros, Bronze-Blooded : « a red creature card or an artifact creature card ».
  const deux = / card or an? /i.exec(head);
  if (deux) {
    const choix = [head.slice(0, deux.index), head.slice(deux.index + deux[0].length)].map((x) => putHandFilter(x, tail));
    return choix.every((x) => x !== null) ? { types: [], notTypes: [], anyOf: choix as PermanentFilter[] } : null;
  }
  const sub = /^([A-Z][a-z]+) permanent$/.exec(head.trim());
  if (sub && !tail) return { types: [], notTypes: [], subtype: sub[1]! };
  return parsePermanentFilter(tail ? `${head} ${tail}` : head);
}

/** « you may <coût sans mana>. If you do, copy that spell / ability … », « … when you next cast … copy that spell ». */
export const RE_COUT_PUIS_COPIE = /^you may ((?:tap|remove|sacrifice|discard|pay) [^."{]+)\. If you do, (?:when you next cast [^.]+ this turn, )?copy (?:it|that spell|that ability)\b/i;

/** « you may tap … / return … to its owner's hand. If you do, … » : un coût facultatif payé à la résolution, dont la suite ne reprend pas l'objet engagé ou rendu. */
export const RE_ENGAGER_OU_RENDRE = /^you may ((?:tap|return) (?!(?:it|him|her|~|target|another target)\b)[^."]+)\. If you do, (?!.*\b(?:that (?:card|creature|permanent)|those|them|its? (?!owner)))/i;

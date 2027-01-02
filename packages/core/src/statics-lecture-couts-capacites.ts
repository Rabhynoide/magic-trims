// Lecture des statiques qui modifient le coût des capacités activées (601.2f) : Heartstone, Zirda, Fluctuator, Suppression Field, Eidolon of Obstruction…
import type { PermFilter, StaticAbility, StaticCondition } from "./statics-types.js";
import { parseStaticCondition } from "./statics-conditions.js";
import { parseCount, parsePermanentSubject, parseXValue } from "./statics-filtres.js";
import { parsePermanentFilter } from "./statics-types.js";

type Mod = Extract<StaticAbility, { kind: "abilityCostMod" }>;

const MOTS_CLES: Record<string, NonNullable<Mod["keyword"]>> = { equip: "equip", boast: "boast", cycling: "cycling", ninjutsu: "ninjutsu", "power-up": "powerUp", exhaust: "exhaust", loyalty: "loyalty" };

/** « cards in your graveyard » / « creature cards in your graveyard » : la source est une carte du cimetière de son propriétaire. */
function carteDuCimetiere(groupe: string): PermFilter | null {
  const m = /^((?:[a-z]+ )*?)cards in your graveyard$/i.exec(groupe);
  if (!m) return null;
  const types = m[1]!.trim() ? m[1]!.trim().toLowerCase().split(" ") : [];
  return { types: types.filter((t) => /^(artifact|creature|enchantment|land|planeswalker|instant|sorcery)$/.test(t)), whose: "you" };
}

export function parseAbilityCostModPair(l: string, lire: (ligne: string) => StaticAbility | null): StaticAbility[] | null {
  let m: RegExpExecArray | null;
  // Tithe Taker : « During your turn, spells your opponents cast cost {1} more to cast and abilities your opponents activate cost {1} more to activate unless they're mana abilities. »
  if ((m = /^(during your turn, )?(spells .+? cost \{\d+\} more to cast) and (abilities your opponents activate cost \{\d+\} more to activate unless they're mana abilities)$/i.exec(l))) {
    const a = lire(m[2]!);
    const b = parseAbilityCostMod(`${m[1] ?? ""}${m[3]!}`);
    return a?.kind === "costReduction" && b ? [m[1] ? { ...a, turn: "yours" as const } : a, b] : null;
  }
  // Nahiri, Storm of Stone : « During your turn, creatures you control have first strike and equip abilities you activate cost {1} less to activate. »
  if ((m = /^(during your turn, )(.+? have first strike) and (equip abilities you activate cost \{\d+\} less to activate)$/i.exec(l))) {
    const a = lire(`${m[1]!}${m[2]!}`);
    const b = parseAbilityCostMod(`${m[1]!}${m[3]!}`);
    return a && b ? [a, b] : null;
  }
  return null;
}

export function parseAbilityCostMod(l: string): StaticAbility | null {
  let m: RegExpExecArray | null;
  // « As long as you control your commander, activated abilities of cards in your graveyard cost {2} less to activate. » (Convergence of Dominion)
  l = l.replace(/^[A-Z][A-Za-z' ]+ — /, "");
  let when: StaticCondition | undefined;
  const prefixe = /^as long as (.+?), (.+)$/i.exec(l);
  if (prefixe && / cost (?:\{\d+\}|\{X\}) (?:less|more) to activate/i.test(prefixe[2]!)) {
    when = parseStaticCondition(prefixe[1]!) ?? undefined;
    if (!when) return null;
    l = prefixe[2]!;
  }
  let turn: "yours" | undefined;
  if (/^during your turn, /i.test(l)) {
    turn = "yours";
    l = l.replace(/^during your turn, /i, "");
  }
  // Firion (capacité donnée au jeton) : « This Equipment's equip abilities cost {2} less to activate. »
  if ((m = /^(?:this (?:equipment|creature|permanent)|~)'s equip abilities cost \{(\d+)\} less to activate$/i.exec(l))) return { kind: "abilityCostMod", amount: parseInt(m[1]!, 10), keyword: "equip", source: { types: [], whose: "all", self: true } };
  // Ghostfire Blade : « This Equipment's equip ability costs {2} less to activate if it targets a colorless creature. »
  if ((m = /^(?:this equipment|~)'s equip ability costs \{(\d+)\} less to activate if it targets an? (.+)$/i.exec(l))) {
    const filter = parsePermanentFilter(m[2]!);
    return filter ? { kind: "abilityCostMod", amount: parseInt(m[1]!, 10), keyword: "equip", source: { types: [], whose: "all", self: true }, targeting: { filter }, ...(turn ? { turn } : {}), ...(when ? { when } : {}) } : null;
  }
  // « Equip abilities you activate that target this creature cost {2} less to activate » (Dwarven Mauler), « … that target enchanted creature » (Strong Back), « … that target a Merfolk you control » (Kopala).
  let targeting: Mod["targeting"];
  const cible = /^(.+?) that targets? (this creature|~|enchanted creature|an? .+?) (cost \{\d+\} (?:less|more) to activate.*)$/i.exec(l);
  if (cible) {
    if (/^(this creature|~)$/i.test(cible[2]!)) targeting = { source: true };
    else if (/^enchanted creature$/i.test(cible[2]!)) targeting = { enchanted: true };
    else {
      const filter = parsePermanentFilter(cible[2]!.replace(/^an? /i, ""));
      if (!filter) return null;
      targeting = { filter };
    }
    l = `${cible[1]!} ${cible[3]!}`;
  }
  const ff = /^(.+?) cost (\{\d+\}|\{X\}) (less|more) to activate(?:, where X is (.+?)| for each (.+?))?( unless they're mana abilities)?(?:\. this effect can't reduce the mana in that (?:ability's activation )?cost to less than one mana)?$/i.exec(l);
  if (!ff) return null;
  const sujet = ff[1]!;
  const more = /^more$/i.test(ff[3]!);
  const x = /^\{X\}$/i.test(ff[2]!);
  const amount = x ? 1 : parseInt(ff[2]!.slice(1, -1), 10);
  if (x !== !!ff[4]) return null;
  const per = ff[4] ? (/^(?:~|this creature|it)'s power$/i.test(ff[4]) ? { kind: "power" as const, filter: { types: ["creature"], whose: "all" as const, self: true }, total: false } : parseXValue(ff[4]) ?? parseCount(ff[4].replace(/^the number of /i, ""))) : ff[5] ? parseCount(ff[5]) : null;
  if ((ff[4] || ff[5]) && !per) return null;
  const out: Mod = { kind: "abilityCostMod", amount, ...(more ? { more: true } : {}), ...(per ? { per } : {}), ...(/can't reduce the mana/i.test(l) ? { minOne: true } : {}), ...(turn ? { turn } : {}), ...(when ? { when } : {}), ...(targeting ? { targeting } : {}) };
  // « Activated abilities of … », « Enchanted artifact's activated abilities », « Abilities you activate that aren't mana abilities », « Cycling abilities you activate of … ».
  if ((m = /^enchanted (creature|artifact|permanent|land)'s activated abilities$/i.exec(sujet))) return { ...out, enchanted: true };
  if (/^activated abilities$/i.test(sujet) || /^abilities$/i.test(sujet)) return out;
  if (/^abilities you activate(?: that aren't mana abilities)?$/i.test(sujet)) return { ...out, activator: "you" };
  if (/^abilities your opponents activate$/i.test(sujet)) return { ...out, activator: "opponents" };
  if ((m = /^activated abilities of (.+)$/i.exec(sujet))) {
    if (/^enchanted (creature|artifact|permanent|land)$/i.test(m[1]!)) return { ...out, enchanted: true };
    const cim = carteDuCimetiere(m[1]!);
    if (cim) return { ...out, source: cim, sourceZone: "graveyard" };
    const f = parsePermanentSubject(m[1]!) ?? parsePermanentSubject(`${m[1]!} on the battlefield`);
    return f ? { ...out, source: f } : null;
  }
  if ((m = /^(equip|boast|cycling|ninjutsu|power-up|exhaust|loyalty) abilities(?: (you activate))?(?: of (.+))?$/i.exec(sujet))) {
    const base: Mod = { ...out, keyword: MOTS_CLES[m[1]!.toLowerCase()]!, ...(m[2] ? { activator: "you" as const } : {}) };
    if (!m[3]) return base;
    const f = parsePermanentSubject(/ (?:you|your opponents) control$/i.test(m[3]) ? m[3] : `${m[3]} on the battlefield`);
    return f ? { ...base, source: f } : null;
  }
  return null;
}

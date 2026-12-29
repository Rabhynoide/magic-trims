/**
 * Lancer sans payer : brique commune `castFree` (608.2g)
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`, juste avant le dernier recours : il ne lit que des phrases
 * qu'aucun autre lecteur ne lit) : « You may cast a spell with mana value X or less from your hand without paying its mana cost »,
 * « … an instant or sorcery spell from your graveyard with mana value 4 or less … », « look at the top seven cards of your library. You may cast
 * … from among them … », « reveal the top card of your library. You may cast it … if it's a spell with lesser mana value », « You may cast any number
 * of spells from among cards exiled with this artifact … », et leurs suites (« If that spell would be put into a graveyard, exile it instead »,
 * « Put the rest on the bottom of your library in a random order », « If you don't cast it, … »).
 * Effets produits : `castFree`.
 */
import { amount } from "../effects-filters.js";
import { quantityOf } from "../effects-variable.js";
import type { Amount, BorneMv, Effect } from "../effects-types.js";
import type { FiltreLancerGratuit } from "../effects-types-effets-8.js";
import { parseSpellEffects } from "../effects.js";
import type { Lecture } from "./contexte.js";
import { filtreDe, rangExil } from "./permission-exil.js";

type CastFree = Extract<Effect, { type: "castFree" }>;

const TYPES = "artifact|creature|enchantment|instant|sorcery|planeswalker|battle";

/** « an instant or sorcery », « a creature, instant, sorcery, or planeswalker », « instant and sorcery » → types. */
function typesOf(text: string): string[] | null {
  const parts = text.toLowerCase().split(/,? (?:or|and(?:\/or)?) |, /).filter(Boolean);
  return parts.length > 0 && parts.every((p) => new RegExp(`^(?:${TYPES})$`).test(p)) ? parts : null;
}

/** Une quantité de borne : « X » (celui de la phrase ou du sort), un nombre, « ~'s power », « the number of Spirits you control », « that spell's mana value ». */
function quantite(text: string, x: Amount | undefined, spellTarget: number | undefined): Amount | null {
  const t = text.trim();
  if (/^X$/.test(t)) return x ?? "X";
  if (/^(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)$/i.test(t)) return amount(t);
  // Counterpoint, Reinterpret : le sort contré (la cible), lu au début de la résolution.
  if (/^that spell's mana value$/i.test(t) && spellTarget !== undefined) return { q: { manaValueOf: spellTarget } };
  return quantityOf(t, -1);
}

/** Une borne de valeur de mana : « with mana value 3 or less », « with mana value less than or equal to ~'s power », « with lesser mana value ». */
function borne(text: string, x: Amount | undefined, spellTarget: number | undefined): BorneMv | null {
  let m: RegExpExecArray | null;
  if ((m = /^(?:with )?mana value (\w+) or less$/i.exec(text))) {
    const a = quantite(m[1]!, x, spellTarget);
    return a === null || (typeof a === "number" && Number.isNaN(a)) ? null : { cmp: "le", amount: a };
  }
  // Kaho, Minamo Historian : « a spell with mana value X » (valeur exacte, X de la capacité).
  if ((m = /^(?:with )?mana value (X|\d+)$/.exec(text))) {
    const a = quantite(m[1]!, x, spellTarget);
    return a === null ? null : { cmp: "eq", amount: a };
  }
  if ((m = /^(?:with )?mana value (?:less than or equal to|equal to or less than) (.+)$/i.exec(text))) {
    const a = quantite(m[1]!, x, spellTarget);
    return a === null ? null : { cmp: "le", amount: a };
  }
  if ((m = /^(?:with )?mana value less than (.+)$/i.exec(text))) {
    const a = quantite(m[1]!, x, spellTarget);
    return a === null ? null : { cmp: "lt", amount: a };
  }
  // Rashmi, Baral and Kari Zev : la valeur du sort de l'événement ; Reinterpret : « equal or lesser » que le sort contré.
  if (/^with lesser mana value$/i.test(text)) return { cmp: "lt", amount: spellTarget !== undefined ? { q: { manaValueOf: spellTarget } } : { q: { eventSpell: "manaValue" } } };
  if (/^with equal or lesser mana value$/i.test(text)) return { cmp: "le", amount: spellTarget !== undefined ? { q: { manaValueOf: spellTarget } } : { q: { eventSpell: "manaValue" } } };
  return null;
}

/** Condition finale sur la carte désignée : « if that spell's mana value is 8 or less », « if it's a spell with lesser mana value », « if its mana value is odd ». */
function conditionFinale(text: string, filter: FiltreLancerGratuit, x: Amount | undefined): boolean {
  let m: RegExpExecArray | null;
  if (/^its mana value is odd$/i.test(text)) {
    filter.odd = true;
    return true;
  }
  if ((m = /^(?:that spell's|its) mana value is (.+)$/i.exec(text))) {
    const b = borne(`mana value ${m[1]!.replace(/^equal to or less than /i, "less than or equal to ")}`, x, undefined);
    if (!b) return false;
    filter.mv = b;
    return true;
  }
  // Galvanoth : « You may cast it without paying its mana cost if it's an instant or sorcery spell. »
  if ((m = /^it's an? ((?:[a-z]+(?:,? (?:or|and) |, ))*[a-z]+) spell$/i.exec(text)) && typesOf(m[1]!)) {
    filter.types = typesOf(m[1]!)!;
    return true;
  }
  if ((m = /^it's a spell (with .+)$/i.exec(text))) {
    const b = borne(m[1]!, x, undefined);
    if (!b) return false;
    filter.mv = b;
    return true;
  }
  return false;
}

type Lu = { from: CastFree["from"] | "it" | "among"; filter: FiltreLancerGratuit; any: boolean; play?: boolean; pay?: boolean; totalMv?: Amount; max?: number };

/**
 * La phrase de lancer elle-même. `from` vaut `it` (« cast it / that card / the exiled card ») ou `among` (« from among them ») quand la zone
 * dépend de l'effet précédent. `spellTarget` : la cible de sort de la phrase d'avant (« Counter target spell. »).
 */
export function lireLancer(s: string, x: Amount | undefined, spellTarget: number | undefined): Lu | null {
  // « If it's an instant or sorcery card, you may cast it without paying its mana cost. » : la condition porte sur la carte.
  const tete = /^(?:then,? )?if (?:it's|that card is|the exiled card is|they're) an? (.+? card), ((?:you may )?(?:cast|play) .+)$/i.exec(s);
  if (tete) {
    const f = filtreDe(tete[1]!);
    const lu = f ? lireLancer(tete[2]!, x, spellTarget) : null;
    return lu && lu.from === "it" && !lu.filter.types ? { ...lu, filter: { ...lu.filter, ...f } } : null;
  }
  const gratuit = /^(?:then )?(?:you may )?(cast|play) (.+?) without paying (?:its|their) mana costs?(?:, where X is (.+?))?(?: if (.+))?$/i.exec(s);
  // Vaan, Evolving Door : « You may cast that card. » : pendant la résolution, en payant ses coûts (608.2g).
  const payant = gratuit ? null : /^(?:then )?you may (cast) (it|that card|the exiled card|that exiled card)(?:, where X is (.+?))?(?: if (.+))?$/i.exec(s);
  const lue = gratuit ?? payant;
  if (!lue) return null;
  const play = /^play$/i.test(lue[1]!);
  const m = [lue[0], lue[2]!, lue[3], lue[4]] as const;
  let xa = x;
  if (m[2]) {
    const q = quantityOf(m[2], -1);
    if (!q) return null;
    xa = q;
  }
  let rest = m[1]!;
  const filter: FiltreLancerGratuit = {};
  let any = false;
  let totalMv: Amount | undefined;
  let max: number | undefined;
  let from: Lu["from"] | undefined;
  let k: RegExpExecArray | null;
  // Le sujet : « a spell », « an instant or sorcery spell », « an Aura spell », « any number of spells », « instant and sorcery spells », « it ».
  if ((k = /^(?:it|that card|the exiled card|that exiled card)\b\s*/i.exec(rest))) {
    from = "it";
  } else if ((k = /^any number of cards exiled with (?:~|this (?:artifact|creature|enchantment|Vehicle))(?=\s|$)\s*/i.exec(rest))) {
    // Izzet Chemister : « Cast any number of cards exiled with this creature » (les sorts parmi elles, 607.2a).
    any = true;
    from = "exiledWith";
  } else if (play) {
    // Evercoat Ursine : « play one of them » (les cartes exilées avec la source, d'après la condition de tête).
    if (!/^(?:one of (?:them|those cards)|a card exiled with ~)$/i.test(rest)) return null;
    return { from: /^a card/i.test(rest) ? "exiledWith" : "among", filter, any: false, play: true };
  } else if ((k = /^up to (two|three|four|five) spells\b\s*/i.exec(rest))) {
    any = true;
    max = amount(k[1]!) as number;
  } else if ((k = /^(?:any number of )((?:[a-z]+(?:,? (?:or|and) |, ))*[a-z]+ )?spells\b\s*/i.exec(rest))) {
    any = true;
    if (k[1]) {
      const t = typesOf(k[1].trim());
      if (!t) return null;
      filter.types = t;
    }
  } else if ((k = /^((?:[a-z]+(?:,? (?:or|and) |, ))+[a-z]+ )spells\b\s*/i.exec(rest)) && typesOf(k[1]!.trim())) {
    // Epic Experiment : « instant and sorcery spells » (au pluriel : autant qu'on veut).
    any = true;
    filter.types = typesOf(k[1]!.trim())!;
  } else if ((k = /^an? ((?:[a-z]+(?:,? (?:or|and) |, ))*[a-z]+ )?spell\b\s*/i.exec(rest)) || (k = /^an? ([A-Z][a-z]+ )spell\b\s*/.exec(rest))) {
    if (k[1]) {
      const t = typesOf(k[1].trim());
      const non = /^non(artifact|creature|enchantment|instant|sorcery|planeswalker|battle|land)$/i.exec(k[1].trim());
      if (t) filter.types = t;
      else if (non) filter.notTypes = [non[1]!.toLowerCase()];
      else if (/^[A-Z][a-z]+$/.test(k[1].trim())) filter.subtype = k[1].trim();
      else return null;
    }
  } else return null;
  rest = rest.slice(k[0].length);
  // Les compléments, dans n'importe quel ordre.
  while (rest.length > 0) {
    if ((k = /^from your hand\b\s*/i.exec(rest))) from = from === undefined ? "hand" : null!;
    else if ((k = /^from your graveyard\b\s*/i.exec(rest))) from = from === undefined ? "graveyard" : null!;
    else if ((k = /^from a graveyard\b\s*/i.exec(rest))) from = from === undefined ? "graveyards" : null!;
    else if ((k = /^with total mana value (\w+) or less\b\s*/i.exec(rest)) && any && totalMv === undefined) {
      const a = quantite(k[1]!, xa, spellTarget);
      if (a === null) return null;
      totalMv = a;
    } else if ((k = /^from among (?:them|those cards|(?:the )?cards revealed this way|those nonland cards|(?:the )?cards exiled this way|the exiled cards|those exiled cards|the milled cards)(?=\s|$)\s*/i.exec(rest))) from = from === undefined ? "among" : null!;
    else if ((k = /^from among cards exiled with (?:~|this (?:artifact|creature|enchantment|Vehicle|Saga))(?=\s|$)\s*/i.exec(rest))) from = from === undefined ? "exiledWith" : null!;
    else if ((k = /^that shares a card type with it\b\s*/i.exec(rest))) filter.sharesTypeWith = spellTarget ?? "event";
    else if ((k = /^with mana value (\d+) or (\d+)\b\s*/i.exec(rest))) filter.mvParmi = [parseInt(k[1]!, 10), parseInt(k[2]!, 10)];
    else if ((k = /^(with (?:lesser|equal or lesser) mana value|with mana value (?:\w+ or less|X|\d+|(?:less than or equal to|less than) .+?))(?=\s+(?:from|that)\b|$)\s*/i.exec(rest))) {
      const b = borne(k[1]!, xa, spellTarget);
      if (!b || filter.mv) return null;
      filter.mv = b;
    } else return null;
    if (from === null) return null;
    rest = rest.slice(k[0].length);
  }
  if (from === undefined) return null;
  if (m[3] && (from !== "it" || !conditionFinale(m[3], filter, xa))) return null;
  return { from, filter, any, ...(play ? { play: true } : {}), ...(payant ? { pay: true } : {}), ...(totalMv !== undefined ? { totalMv } : {}), ...(max !== undefined ? { max } : {}) };
}

/** Les champs de `castFree` qui viennent de la phrase de lancer. */
const champs = (lu: Lu) => ({ filter: lu.filter, ...(lu.any ? { any: true } : {}), ...(lu.play ? { play: true } : {}), ...(lu.pay ? { pay: true } : {}), ...(lu.totalMv !== undefined ? { totalMv: lu.totalMv } : {}), ...(lu.max !== undefined ? { max: lu.max } : {}) });

/** Index de la dernière cible de sort (« Counter target spell. »). */
function cibleSort(c: Lecture): number | undefined {
  for (let i = c.result.targets.length - 1; i >= 0; i--) if (c.result.targets[i]!.spell) return i;
  return undefined;
}

const echapper = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Effets « If you don't cast it, draw a card » : une phrase simple, sans cible. */
function effetsSimples(text: string, cardName: string): Effect[] | null {
  const r = parseSpellEffects(text, cardName);
  return r.unknown.length === 0 && r.targets.length === 0 && r.effects.length > 0 ? r.effects : null;
}

export function lireLancerGratuit(c: Lecture): boolean {
  const { result, sentences, followUps } = c;
  const s = c.s;
  const last = result.effects.at(-1);
  let m: RegExpExecArray | null;

  // Les suites d'un `castFree` déjà lu.
  if (last?.type === "castFree") {
    if (/^if (?:that spell|a spell cast this way) would be put into (?:a|your) graveyard, exile it instead$/i.test(s) && !last.any) {
      last.exileInstead = true;
      return true;
    }
    const auCimetiere = /^(?:then )?put (?:the rest|all cards exiled this way that weren't cast) into your graveyard$/i.test(s);
    if (auCimetiere && !last.rest && last.from === "thisWay") {
      last.rest = "graveyard";
      return true;
    }
    const enDessous = /^(?:then )?(?:put|that player puts) (?:the rest|the exiled cards not cast this way|all other cards revealed this way) on the bottom of (?:your|their) library in a random order$/i.test(s);
    const enMain = /^(?:then )?put the rest into your hand$/i.test(s) || (/^if you don't(?: cast (?:it|that card|a spell this way))?, put (?:it|that card) into your hand$/i.test(s) && !last.any);
    if ((enDessous || enMain) && !last.rest && ["thisWay", "libraryTop"].includes(last.from)) {
      last.rest = enDessous ? "bottom" : "hand";
      // Ryan Sinclair : les autres cartes exilées « until » vont aussi dessous (au lieu de rester en exil).
      const prev = result.effects.at(-2);
      if (enDessous && prev?.type === "revealUntil" && prev.restExile) delete prev.restExile;
      return true;
    }
    // Smuggler's Buggy : « If you do, return this Vehicle to its owner's hand. » (une fois le sort lancé, même résolution).
    if ((m = /^if you do, (.+)$/i.exec(s)) && !last.any && !last.ifCast) {
      const effects = effetsSimples(`${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)}.`, c.cardName);
      if (!effects) return false;
      last.ifCast = effects;
      return true;
    }
    if ((m = /^if you don't(?: (?:cast|play) (?:it|that card|a spell this way))?, exile it$/i.exec(s)) && last.from === "libraryTop" && !last.any && !last.rest && last.count === 1) {
      // Djinn of Wishes : « If you don't, exile it. »
      last.rest = "exile";
      return true;
    }
    if ((m = /^if you don't(?: cast (?:it|that card|a spell this way))?, (.+)$/i.exec(s)) && !last.any && !last.ifNotCast) {
      // Baral and Kari Zev : « If you don't, create First Mate Ragavan, … token. It gains haste until end of turn. » : la phrase suivante complète l'effet.
      const next = sentences[c.index + 1]?.replace(/\.$/, "");
      const withNext = next ? effetsSimples(`${m[1]!}. ${next}.`, c.cardName) : null;
      const effects = withNext && withNext.length === (effetsSimples(m[1]!, c.cardName)?.length ?? -1) ? withNext : effetsSimples(m[1]!, c.cardName);
      if (!effects) return false;
      if (effects === withNext) followUps.push(new RegExp(`^${echapper(next!)}$`, "i"));
      last.ifNotCast = effects;
      return true;
    }
    return false;
  }

  // « Look at the top N cards of your library » / « Reveal the top card of your library » suivie de « You may cast … from among them / it … ».
  if ((m = /^(look at|reveal) the top (card|(\w+) cards) of your library(?:, where X is (.+))?$/i.exec(s))) {
    let count: Amount | null = m[2]!.toLowerCase() === "card" ? 1 : quantite(m[3]!, undefined, undefined);
    if (m[4]) {
      if (m[3]!.toUpperCase() !== "X") return false;
      count = quantityOf(m[4], -1);
    }
    if (count === null || (typeof count === "number" && (Number.isNaN(count) || count < 1))) return false;
    const next = sentences[c.index + 1];
    if (!next) return false;
    const nextS = next.replace(/\.$/, "");
    const lu = lireLancer(nextS, count, undefined);
    if (!lu || (lu.from !== "among" && lu.from !== "it") || (lu.from === "it" && count !== 1)) return false;
    result.effects.push({ type: "castFree", from: "libraryTop", count, ...(/^reveal/i.test(m[1]!) ? { reveal: true } : {}), ...champs(lu) });
    followUps.push(new RegExp(`^${echapper(nextS)}$`, "i"));
    return true;
  }

  // River Song's Diary : « choose a card exiled with ~ at random. You may cast it without paying its mana cost. » (« one of them » réécrit
  // par la condition « if there are four or more cards exiled with this artifact », triggers-permanents.ts).
  if (/^choose a card exiled with (?:~|this (?:artifact|creature|enchantment|permanent)) at random$/i.test(s)) {
    const next = sentences[c.index + 1]?.replace(/\.$/, "");
    if (!next || !/^you may cast (?:it|that card) without paying its mana cost$/i.test(next)) return false;
    result.effects.push({ type: "castFree", from: "exiledWith", filter: {}, random: true });
    followUps.push(new RegExp(`^${echapper(next)}$`, "i"));
    return true;
  }
  // Kotis : « exile the top X cards of their library, where X is … . You may cast … with mana value X or less from among them » : le même X.
  const lu = lireLancer(s, last?.type === "exileTop" && last.count !== "X" && typeof last.count !== "number" ? last.count : undefined, cibleSort(c));
  if (!lu) return false;
  let from: CastFree["from"];
  if (lu.from === "it" || lu.from === "among") {
    // La carte (ou les cartes) de l'effet précédent : exilées du dessus (« exile the top eight cards », « … until you exile a nonland card »), ou meulées.
    const melee = last?.type === "mill" && lu.from === "among";
    if (melee) {
      result.effects.push({ type: "castFree", from: "milled", ...champs(lu) });
      return true;
    }
    // « if there are cards exiled with it, you may play one of them » (Evercoat Ursine), « cast the exiled card » (Smuggler's Buggy) : les cartes exilées avec la source (607.2a).
    if (lu.play && lu.from === "among" && result.effects.length === 0) {
      result.effects.push({ type: "castFree", from: "exiledWith", ...champs(lu) });
      return true;
    }
    if (/\bthe exiled card\b/i.test(s) && rangExil(c) < 0) {
      result.effects.push({ type: "castFree", from: "exiledWith", ...champs(lu) });
      return true;
    }
    // Une carte exilée par n'importe quel effet précédent (« exile the top card … », « exile target card … », « choose one of them »).
    const exil = result.effects[rangExil(c)];
    const seule = exil && ((exil.type === "exileTop" && exil.count === 1) || (exil.type === "revealUntil" && !exil.count) || ["exile", "exileGraveyardCard", "lookTopExileOne", "chooseExiledOne", "exileHandRandom", "exileEventCard", "search", "counter"].includes(exil.type) || (exil.type === "exileRandomGraveyard" && exil.who === "you" && exil.count === 1));
    const ok = (exil && exil.type !== "permissionExil" && exil.type !== "playExiledThisTurn" && (lu.from === "among" ? exil.type !== "revealUntil" || !exil.count : seule)) || last?.type === "exileTop" || (last?.type === "revealUntil" && last.to === "exile" && (lu.from === "it" || !last.count)) || (last?.type === "counter" && last.instead === "exile" && lu.from === "it");
    if (!ok) return false;
    if (lu.from === "it" && last?.type === "exileTop" && last.count !== 1) return false;
    from = "thisWay";
  } else from = lu.from;
  result.effects.push({ type: "castFree", from, ...champs(lu) });
  return true;
}

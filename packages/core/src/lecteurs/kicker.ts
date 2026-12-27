/**
 * Condition de kicker en tête de phrase (702.33)
 *
 * Premier lecteur de `LECTEURS` : il retire « If ~ was kicked, » (et « instead ») puis laisse la suite de la phrase à tous les autres
 * lecteurs ; les effets lus sont ensuite marqués `ifKicked` (contexte, `flushIf`). Ne consomme jamais la phrase.
 */
import { parseSpellEffects } from "../effects.js";
import { parsePermanentFilter } from "../effects-filters.js";
import { KEYWORD_HELP } from "../effects-support.js";
import { BLOCKS_EACH_COMBAT, CANT_BE_REGENERATED, COND_EXTRA, keywordList, NUMBER_WORDS } from "../text.js";
import type { Effect } from "../effects-types.js";
import type { Lecture } from "./contexte.js";

export function lireKicker(c: Lecture): boolean {
  const { result } = c;
  let s = c.s;
  let m: RegExpExecArray | null;
  // Desolation Giant (et toute destruction des « autres » créatures) : « destroy all other creatures (you control) » : pas la source.
  if ((m = /^destroy all other creatures( you control)?$/i.exec(s))) {
    result.effects.push({ type: "destroyAll", filter: { types: ["creature"], notTypes: [], ...(m[1] ? { controller: "you" as const } : {}) }, exceptSelf: true });
    return true;
  }
  // Vines of Vastwood : « If ~ was kicked, that creature gets +4/+4 until end of turn. »
  // Plusieurs kickers (702.33b) : « If ~ was kicked with its {2}{R} kicker, … » (Illuminate) ; « … kicked twice, … ».
  if ((m = /^if (?:~|this spell|it) was kicked(?: with its ((?:\{[^}]+\})+) kicker| (twice))?, (.+)$/i.exec(s))) {
    c.pendingKicked = result.effects.length;
    c.pendingKickedWith = { ...(m[1] ? { with: m[1].toUpperCase() } : {}), ...(m[2] ? { times: 2 } : {}) };
    s = m[3]!;
    // « … instead » (702.33, 608.2e) : la phrase précédente n'a lieu que sans kicker (Primal Growth).
    // « …, exile it instead » (Scorching Lava) est le remplacement lui-même, pas la phrase précédente remplacée.
    const instead = /^instead,? (.+)$/i.exec(s) ?? (/would die this turn, exile it instead$/i.test(s) ? null : /^(.+) instead$/i.exec(s));
    if (instead) {
      s = instead[1]!;
      // Sea Gate Stormcaller : « copy that spell twice instead » complète la copie retardée (`timesKicked`), ce n'est pas une copie immédiate.
      const copieRetardee = result.effects.at(-1);
      if (/^copy that spell twice$/i.test(s) && copieRetardee?.type === "delayedCopyCast") {
        copieRetardee.timesKicked = 2;
        c.pendingKicked = null;
        return true;
      }
      // « …, then shuffle. » forme sa propre phrase : remonter à la phrase d'avant (Grow from the Ashes).
      const from = result.effects.slice(c.previousStart, c.sentenceStart).every((e) => e.type === "shuffle") ? c.beforePreviousStart : c.previousStart;
      for (const e of result.effects.slice(from, c.sentenceStart)) e.ifKicked = false;
    }
    // « also », « an additional » ne changent rien à la suite d'un kicker (les bonus s'ajoutent d'eux-mêmes) ; « each of those … » = « each of them ».
    s = s.replace(/\balso (?=gains?\b|gets?\b|deals?\b)/i, "").replace(/\b(gets?) an additional (?=[+-])/i, "$1 ").replace(/\beach of those (?:creatures|permanents)\b/i, "each of them");
    s = s.replace(/^it (?=(?:also )?deals \d+ damage\b)/i, "~ ").replace(/^(.+?) deals damage equal to that creature's power to the creature's controller$/i, "$1 deals damage to that creature's controller equal to that creature's power");
    c.s = s.charAt(0).toUpperCase() + s.slice(1);
    return suiteDuKicker(c, s);
  }
  // Coût supplémentaire facultatif (601.2b) : « If this spell's additional cost was paid, … », « If evidence was collected, … », « If a Dragon was beheld, … »,
  // « If you revealed a Dragon card or controlled a Dragon as you cast this spell, … », « If this spell was cast using teamwork, … » ; suffixes « … instead if … », « … if … », « … unless … ».
  {
    let mx: RegExpExecArray | null;
    let not = false;
    // Bite Down on Crime : « ~ costs {2} less to cast if evidence was collected » : réduction portée par le coût facultatif payé (601.2f).
    if ((mx = new RegExp(`^(?:~|this spell) costs \\{(\\d+)\\} less to cast if ${COND_EXTRA}$`, "i").exec(s)) && result.optionalCost) {
      result.optionalCost.cost.less = parseInt(mx[1]!, 10);
      return true;
    }
    // Dragonlord's Prerogative : « If you revealed a Dragon card …, ~ can't be countered » : lu sur le sort par `cantBeCountered` (`extraPaid`).
    if (result.optionalCost && new RegExp(`^if ${COND_EXTRA}, (?:~|this spell) can't be countered$`, "i").test(s)) return true;
    // Undergrowth : « Prevent all combat damage …. If this spell's additional cost was paid, this effect doesn't affect combat damage that would be dealt by red creatures. »
    const sauf = new RegExp(`^if ${COND_EXTRA}, this effect doesn't affect combat damage that would be dealt by (.+? creatures)$`, "i").exec(s);
    const prevention = result.effects.at(-1);
    const epargnees = sauf ? parsePermanentFilter(sauf[1]!) : null;
    if (epargnees && prevention?.type === "preventDamage" && prevention.combat && !prevention.by && !prevention.to) {
      result.effects.push({ ...prevention, by: { creatures: { exceptFilter: epargnees } }, ifExtra: true });
      prevention.ifExtra = false;
      return true;
    }
    // Katara, Seeking Revenge : « draw a card, then discard a card unless her additional cost was paid » : la condition ne porte que sur la fin de la phrase.
    const fin = new RegExp(`^(.+?), then (.+? (?:unless|if) ${COND_EXTRA})$`, "i").exec(s);
    if (fin && !/^if\b/i.test(s)) {
      const i = c.sentences.indexOf(c.sentence);
      const tete = parseSpellEffects(`${fin[1]!}.`, c.cardName);
      if (tete.unknown.length === 0 && tete.targets.length === 0 && tete.effects.length > 0) {
        result.effects.push(...tete.effects);
        c.sentences.splice(i + 1, 0, `${fin[2]!.charAt(0).toUpperCase()}${fin[2]!.slice(1)}.`);
        return true;
      }
    }
    if ((mx = new RegExp(`^(.+?),? instead if ${COND_EXTRA}$`, "i").exec(s))) s = `instead, ${mx[1]!}`;
    else if (!/^if\b/i.test(s) && (mx = new RegExp(`^(.+?),? if ${COND_EXTRA}$`, "i").exec(s))) s = mx[1]!.replace(/^also /i, "");
    else if ((mx = new RegExp(`^(.+?),? unless ${COND_EXTRA}$`, "i").exec(s))) {
      not = true;
      s = mx[1]!;
    } else if ((mx = new RegExp(`^if ${COND_EXTRA}, (.+)$`, "i").exec(s))) s = mx[1]!;
    else mx = null;
    if (mx) {
      c.pendingExtra = { from: result.effects.length, not };
      const instead = not ? null : /^instead,? (.+)$/i.exec(s) ?? /^(.+?),? instead$/i.exec(s);
      if (instead) {
        s = instead[1]!;
        for (const e of result.effects.slice(c.previousStart, c.sentenceStart)) e.ifExtra = false;
      }
      s = s.replace(/^it (?=(?:also )?deals \d+ damage\b)/i, "~ ");
      c.s = s.charAt(0).toUpperCase() + s.slice(1);
      return suiteDuKicker(c, s);
    }
  }
  // Sphinx of Lost Truths, Skizzik : « (Then) if it wasn't kicked, … » : seulement sans le kicker (702.33d).
  if ((m = /^(?:then )?if (?:~|it|this creature) wasn't kicked, (.+)$/i.exec(s))) {
    c.pendingKicked = result.effects.length;
    c.pendingKickedWith = { not: true };
    c.s = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1);
  }
  return false;
}

/** Les suites d'un kicker qui reprennent l'objet de la phrase précédente (« that creature … », « that permanent … », « those tokens … »). */
function suiteDuKicker(c: Lecture, s: string): boolean {
  const { result, target } = c;
  let m: RegExpExecArray | null;
  const last = result.effects.at(-1);
  const creature = result.targets.length > 0 && result.targets.at(-1)!.permanent ? result.targets.length - 1 : null;
  // Agonizing Demise : « ~ deals damage to that creature's controller equal to that creature's power » (dernière information connue).
  if (/^~ deals damage to that creature's controller equal to that creature's power$/i.test(s) && creature !== null) {
    result.effects.push({ type: "damageGroup", amount: { q: { objet: { ref: creature, value: "power" } } }, permanents: [], players: { controllerOf: creature } });
    return true;
  }
  // Voltage Surge, Helicarrier Strike : « ~ deals 4 damage (to that creature) instead » : la même cible, plus de blessures.
  if ((m = /^~ deals (\d+) damage(?: to that (?:creature|permanent|creature or planeswalker))?$/i.exec(s)) && last?.type === "damage") {
    result.effects.push({ ...last, ifKicked: undefined, ifExtra: undefined, amount: parseInt(m[1]!, 10) });
    return true;
  }
  // We Say Thee Nay, Dispelling Exhale : « counter that spell unless its controller pays {4} instead » : le même contresort, un autre prix.
  if ((m = /^counter that spell unless its controller pays ((?:\{[^}]+\})+)$/i.exec(s)) && last?.type === "counter" && last.unless) {
    result.effects.push({ ...last, ifKicked: undefined, ifExtra: undefined, unless: { ...last.unless, mana: m[1]! } });
    return true;
  }
  // Burning Curiosity : « exile the top three cards instead ».
  if ((m = /^exile the top (\w+) cards?$/i.exec(s)) && last?.type === "exileTop" && NUMBER_WORDS[m[1]!.toLowerCase()]) {
    result.effects.push({ ...last, ifKicked: undefined, ifExtra: undefined, count: NUMBER_WORDS[m[1]!.toLowerCase()]! });
    return true;
  }
  // Urza's Rage : « it deals 10 damage to that permanent or player and the damage can't be prevented » (615.12).
  if ((m = /^~ deals (\d+) damage to that permanent or player and the damage can't be prevented$/i.exec(s)) && last?.type === "damage") {
    result.effects.push({ ...last, ifKicked: undefined, ifExtra: undefined, amount: parseInt(m[1]!, 10), unpreventable: true });
    return true;
  }
  // Chocobo Kick : « the creature you control deals twice that much damage » (la morsure remplacée, doublée).
  if (/^the creature you control deals twice that much damage$/i.test(s) && last?.type === "bite") {
    result.effects.push({ ...last, ifKicked: undefined, ifExtra: undefined, times: 2 });
    return true;
  }
  // Falling Timber : « prevent all combat damage another target creature would deal this turn ».
  if (/^prevent all combat damage another target creature would deal this turn$/i.test(s) && last?.type === "preventDamage" && creature !== null) {
    result.effects.push({ type: "preventDamage", combat: true, by: { target: target({ ...result.targets[creature]!, another: true }) } });
    return true;
  }
  // Divine Resilience : « any number of target creatures you control gain indestructible until end of turn ».
  if ((m = /^any number of target creatures you control gain (.+?) until end of turn$/i.exec(s)) && keywordList(m[1]!).length > 0 && keywordList(m[1]!).every((k) => KEYWORD_HELP[k])) {
    const t = target({ label: "créature que tu contrôles", permanent: { types: ["creature"], notTypes: [], controller: "you" }, anyNumber: true, distinct: true });
    result.effects.push({ type: "pumpTarget", target: t, power: 0, toughness: 0, keywords: keywordList(m[1]!), each: true });
    return true;
  }
  // Magma Burst, Goblin Barrage : « it deals 3 damage to another target » : une deuxième cible, différente de la première.
  if ((m = /^~ deals (\d+) damage to another target$/i.exec(s)) && last?.type === "damage" && typeof last.target === "number") {
    result.effects.push({ type: "damage", target: target({ ...result.targets[last.target]!, another: true }), amount: parseInt(m[1]!, 10) });
    return true;
  }
  // Timely Interference : « that creature blocks this turn if able » (509.1c).
  if (/^that creature blocks this turn if able$/i.test(s) && creature !== null) {
    result.effects.push({ type: "pumpTarget", target: creature, power: 0, toughness: 0, keywords: [BLOCKS_EACH_COMBAT] });
    return true;
  }
  // Jet's Brainwashing : « gain control of that creature until end of turn, untap it, and it gains haste until end of turn ».
  if (/^gain control of that creature until end of turn, untap it, and it gains haste until end of turn$/i.test(s) && creature !== null) {
    result.effects.push({ type: "takeControl", target: creature, untap: true }, { type: "pumpTarget", target: creature, power: 0, toughness: 0, keywords: ["haste"] });
    return true;
  }
  // Rona's Vortex : « put that permanent on the bottom of its owner's library instead » (la cible de la phrase remplacée).
  if ((m = /^put that (?:permanent|creature) on the (top|bottom) of its owner's library$/i.exec(s)) && creature !== null) {
    result.effects.push({ type: "permanentToLibrary", target: creature, position: m[1]!.toLowerCase() as "top" | "bottom" });
    return true;
  }
  // Rite of Replication : « create five of those tokens instead » (le même jeton copie, cinq à la fois).
  if ((m = /^create (\w+) of those tokens$/i.exec(s)) && last?.type === "copyTarget" && NUMBER_WORDS[m[1]!.toLowerCase()]) {
    result.effects.push({ ...last, ifKicked: undefined, ifExtra: undefined, count: NUMBER_WORDS[m[1]!.toLowerCase()]! });
    return true;
  }
  // Reclaim the Wastes : « search your library for two basic land cards instead of one » (701.23b : « two » se lit « jusqu'à deux »).
  if ((m = /^search your library for (two|three) basic land cards instead of one$/i.exec(s))) {
    const found = [...result.effects].reverse().find((e) => e.type === "search");
    if (found?.type === "search" && found.basic) {
      const tail = result.effects.slice(result.effects.indexOf(found));
      for (const e of tail) e.ifKicked = false;
      const count = NUMBER_WORDS[m[1]!.toLowerCase()]!;
      result.effects.push(...tail.map((e): Effect => (e.type === "search" ? { ...e, count, ifKicked: undefined, ifExtra: undefined } : { ...e, ifKicked: undefined, ifExtra: undefined })));
      return true;
    }
  }
  // Orim's Touch : « prevent the next 4 damage that would be dealt to that permanent or player this turn » (la même cible).
  if ((m = /^prevent the next (\d+) damage that would be dealt to that (?:permanent or player|creature or player|creature) this turn$/i.exec(s)) && last?.type === "preventDamage") {
    result.effects.push({ ...last, ifKicked: undefined, ifExtra: undefined, next: parseInt(m[1]!, 10) });
    return true;
  }
  // Galadriel's Dismissal : « each creature target player controls phases out ».
  if (/^each creature target player controls phases out$/i.test(s)) {
    result.effects.push({ type: "phaseOutAll", filter: { types: ["creature"], notTypes: [] }, ofTarget: target({ label: "joueur", player: true }) });
    return true;
  }
  // Scorching Lava : « that creature can't be regenerated this turn and if it would die this turn, exile it instead » (614.1a, 701.19).
  if (/^that creature can't be regenerated this turn and if it would die this turn, exile it instead$/i.test(s) && last?.type === "damage" && typeof last.target === "number") {
    result.effects.push({ type: "pumpTarget", target: last.target, power: 0, toughness: 0, keywords: [CANT_BE_REGENERATED] }, { type: "exileIfDies", target: last.target });
    return true;
  }
  return false;
}

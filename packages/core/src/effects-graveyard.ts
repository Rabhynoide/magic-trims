/**
 * Retour depuis le cimetière (CR 400.7, 110.2) : « Return target creature card from your graveyard to your hand »,
 * « Return up to two target … cards … to the battlefield tapped », « Return all enchantment cards from your graveyard to the battlefield ».
 * Une seule lecture pour les variantes de nombre, de destination et de fin de phrase (tapped, attacking, under your control, with N counters).
 */
import { counterKind } from "./effects-helpers.js";
import { type Effect, type GraveyardFilter, type TargetSpec, graveyardLabel, parseGraveyardTarget } from "./effects-types.js";
import { NUMBER_WORDS } from "./text.js";

const COUNT: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };

interface Tail {
  tapped?: boolean;
  attacking?: boolean;
  yourControl?: boolean;
  finality?: boolean;
  counters?: { kind: string; n: number };
}

/** La fin d'une phrase « … to the battlefield » : « tapped and attacking », « under your control », « with two +1/+1 counters on it ». */
function parseReturnTail(tail: string): Tail | null {
  const out: Tail = {};
  let rest = tail.trim();
  while (rest) {
    let m: RegExpExecArray | null;
    if ((m = /^tapped and attacking\b\s*/i.exec(rest))) (out.tapped = true), (out.attacking = true);
    else if ((m = /^tapped\b\s*/i.exec(rest))) out.tapped = true;
    else if ((m = /^under your control\b\s*/i.exec(rest))) out.yourControl = true;
    // Immortal Obligation : « under their control » (le propriétaire, comme sans précision : 110.2).
    else if ((m = /^under (?:their|its owner's|their owners'|their owner's) control\b\s*/i.exec(rest))) {}
    else if ((m = /^with a finality counter on it\b\s*/i.exec(rest))) out.finality = true;
    else if ((m = /^with (a|an|one|two|three|four|five|six) (?:additional )?(\+1\/\+1|-1\/-1|[a-z]+) counters? on (?:it|them|him|her)\b\s*/i.exec(rest))) {
      const n = m[1]!.toLowerCase();
      out.counters = { kind: counterKind(m[2]!), n: n === "a" || n === "an" ? 1 : (NUMBER_WORDS[n] ?? NaN) };
      if (Number.isNaN(out.counters.n)) return null;
    } else return null;
    rest = rest.slice(m[0].length);
  }
  return out;
}

const TAIL = "((?: (?:tapped and attacking|tapped|under your control|under their control|under its owner's control|under their owners' control|under their owner's control|with (?:a|an|one|two|three|four|five|six) (?:additional )?(?:\\+1/\\+1|-1/-1|[a-z]+) counters? on (?:it|them|him|her)|with a finality counter on it))*)";

/**
 * Cartes de cimetière visées en nombre libre et envoyées au même endroit : Decompose « Exile up to three target cards from a single graveyard »,
 * Dwell on the Past « Target player shuffles up to four target cards from their graveyard into their library », Footbottom Feast « Put any number of target creature cards from your graveyard on top of your library ».
 * Et le cimetière entier : Clear the Mind « Target player shuffles their graveyard into their library ».
 */
function parseGraveyardSet(s: string, target: (spec: TargetSpec) => number): Effect[] | null {
  let m: RegExpExecArray | null;
  if ((m = /^(?:(each player|target player|you) )?(?:you may )?shuffles? (?:their|your) graveyard into (?:their|your) library$/i.exec(s))) {
    const who = m[1]?.toLowerCase();
    return [{ type: "shuffleGraveyard", who: who === "each player" ? "all" : who === "target player" ? { target: target({ label: "joueur", player: true }) } : "you" }];
  }
  if ((m = /^shuffle your graveyard into your library$/i.exec(s))) return [{ type: "shuffleGraveyard", who: "you" }];
  // Kozilek's Command : « Exile up to X target cards from graveyards. » (cartes de n'importe quels cimetières, au plus X, X choisi en lançant le sort).
  if ((m = /^exile up to (X|one|two|three|four|five|six|seven) target cards from graveyards$/i.exec(s))) {
    const filter = parseGraveyardTarget("target card from a graveyard");
    if (filter) {
      const n = /^x$/i.test(m[1]!) ? undefined : COUNT[m[1]!.toLowerCase()];
      const first = target({ label: graveyardLabel(filter), graveyard: filter, anyNumber: true, ...(n ? { max: n } : { maxX: true }) });
      return [{ type: "graveyardCards", first, to: "exile" }];
    }
  }
  // Drafna's Restoration : « Put any number of target artifact cards from target player's graveyard on top of their library in any order. » (401.4 : le propriétaire range les cartes).
  if ((m = /^put any number of target (.+? cards?) from target player's graveyard on top of their library(?: in any order)?$/i.exec(s))) {
    const filter = parseGraveyardTarget(`target ${m[1]!.replace(/cards\b/i, "card")} from a graveyard`);
    if (!filter) return null;
    const player = target({ label: "joueur", player: true });
    return [{ type: "graveyardCards", first: target({ label: graveyardLabel(filter), graveyard: filter, anyNumber: true, ofPlayer: player }), to: "libraryTop" }];
  }
  // Reunion of the House, Nethroi : « Return any number of target creature cards with total power 10 or less from your graveyard to the battlefield. »
  if ((m = /^return any number of target (.+? cards?) with total power (\d+) or less from your graveyard to the battlefield$/i.exec(s))) {
    const filter = parseGraveyardTarget(`target ${m[1]!.replace(/cards\b/i, "card")} from your graveyard`);
    if (!filter) return null;
    return [{ type: "graveyardCards", first: target({ label: graveyardLabel(filter), graveyard: filter, anyNumber: true, distinct: true, maxTotalPower: parseInt(m[2]!, 10) }), to: "battlefield" }];
  }
  m = /^(?:(target player) )?(?:you may )?(shuffles?|exile|put) (up to (one|two|three|four|five|six|seven)|any number of) target ((?:.+? )?cards?) (?:from|in) (your|their|a single) graveyard(?: (into (?:your|their) library|on top of your library))?$/i.exec(s);
  if (!m) return null;
  const verb = m[2]!.toLowerCase();
  const n = m[4] ? COUNT[m[4].toLowerCase()]! : undefined;
  const dest = verb.startsWith("shuffle") ? "library" : verb === "exile" ? "exile" : /on top/i.test(m[7] ?? "") ? "libraryTop" : null;
  if (!dest || (verb.startsWith("shuffle") && !m[7]) || (verb === "put" && (!m[7] || n !== undefined)) || (verb === "exile" && m[7]) || (m[1] && !/^their$/i.test(m[6]!)) || (!m[1] && /^their$/i.test(m[6]!))) return null;
  const filter = parseGraveyardTarget(`target ${m[5]!.replace(/cards\b/i, "card")} from ${/^your$/i.test(m[6]!) ? "your" : "a"} graveyard`);
  if (!filter) return null;
  const player = m[1] ? target({ label: "joueur", player: true }) : undefined;
  const first = target({
    label: graveyardLabel(filter),
    graveyard: filter,
    anyNumber: true,
    ...(n ? { max: n } : {}),
    ...(/^a single$/i.test(m[6]!) ? { singleGraveyard: true } : {}),
    ...(player !== undefined ? { ofPlayer: player } : {}),
  });
  return [{ type: "graveyardCards", first, to: dest }];
}

export function parseGraveyardReturn(s: string, target: (spec: TargetSpec) => number): Effect[] | null {
  const original = s;
  let m: RegExpExecArray | null;
  // Marshal's Anthem : « return up to X target creature cards from your graveyard to the battlefield, where X is the number of times ~ was kicked ».
  if ((m = /^return up to X target (.+? cards?) from your graveyard to the battlefield, where X is the number of times (?:~|it) was kicked$/i.exec(s))) {
    const filter = parseGraveyardTarget(`target ${m[1]!.replace(/cards\b/i, "card")} from your graveyard`);
    if (filter) return [{ type: "graveyardCards", first: target({ label: graveyardLabel(filter), graveyard: filter, anyNumber: true, maxKicks: true }), to: "battlefield" }];
  }
  const set = parseGraveyardSet(s, target);
  if (set) return set;
  const place = (d: string): "hand" | "battlefield" | "libraryTop" | "libraryBottom" =>
    /hand$/i.test(d) ? "hand" : /^on top/i.test(d) ? "libraryTop" : /^on the bottom/i.test(d) ? "libraryBottom" : "battlefield";
  // Hourglass of the Lost : « Return each nonland permanent card with mana value X from your graveyard … » (le X payé).
  const mvX = / cards? with mana value X from /i.test(s);
  if (mvX) s = s.replace(/ (cards?) with mana value X from /i, " $1 from ");
  // Garna, the Bloodflame : « Return to your hand all creature cards in your graveyard that were put there from anywhere this turn ».
  if ((m = /^return to your hand all (.+?) cards? in your graveyard that were put there from anywhere this turn$/i.exec(s))) {
    const filter = parseGraveyardTarget(`target ${m[1]!.replace(/ and /gi, " or ")} card from your graveyard that was put there from anywhere this turn`);
    if (filter) return [{ type: "graveyardAll", filter, to: "hand" }];
  }
  // Gerrard, Weatherlight Hero, Gerrard's Hourglass Pendant : « return to the battlefield [tapped] all artifact and creature cards in your graveyard
  // that were put there from the battlefield this turn » (cartes mortes ou sacrifiées ce tour, sous le contrôle de leur propriétaire = vous).
  if ((m = /^return to the battlefield( tapped)? all (.+?) cards in your graveyard that were put there from the battlefield this turn$/i.exec(s))) {
    const types = m[2]!.replace(/,? and /gi, " or ").replace(/, /g, " or ");
    const filter = parseGraveyardTarget(`target ${types} card from your graveyard that was put there from the battlefield this turn`);
    if (filter) return [{ type: "graveyardAll", filter, to: "battlefield", ...(m[1] ? { tapped: true } : {}) }];
  }
  // Crypt Incursion : « Exile all creature cards from target player's graveyard. »
  if ((m = /^exile all (.+?) cards from target (player|opponent)'s graveyard$/i.exec(s))) {
    const filter = parseGraveyardTarget(`target ${m[1]!.replace(/ and /gi, " or ")} card from a graveyard`);
    if (filter) return [{ type: "graveyardAll", filter, to: "exile", player: target(m[2]!.toLowerCase() === "opponent" ? { label: "adversaire", player: true, opponent: true } : { label: "joueur", player: true }) }];
  }
  // Replenish, Rise of the Dark Realms : « Return all enchantment cards from your graveyard to the battlefield », « Put all creature cards from all graveyards onto the battlefield under your control ».
  if ((m = new RegExp(`^(?:you may )?(?:return|put) (?:all|each) (?:(.+?) )?cards? from (your graveyard|all graveyards) (to your hand|to the battlefield|onto the battlefield)${TAIL}$`, "i").exec(s))) {
    const filter = parseGraveyardTarget(`target ${m[1] ? `${m[1].replace(/ and /gi, " or ")} ` : ""}card from ${/^your/i.test(m[2]!) ? "your" : "a"} graveyard`);
    const to = place(m[3]!);
    const tail = parseReturnTail(m[4]!);
    if (!filter || !tail || tail.attacking || tail.counters || tail.finality || (to === "hand" && (tail.tapped || tail.yourControl))) return null;
    return [{ type: "graveyardAll", filter, to: to as "hand" | "battlefield", ...(tail.tapped ? { tapped: true } : {}), ...(tail.yourControl ? { yourControl: true } : {}), ...(mvX ? { manaValueX: true } : {}) }];
  }
  s = original;
  // Regenesis, Gravedigger, Death's Duet, Yore-Tiller Nephilim, Evil Reawakened, Puppeteer Clique…
  m = new RegExp(`^(?:you may )?(?:return|put) (?:up to (one|two|three|four|five) |(two|three|four|five) )?((?:another )?target .+?) (?:from|in) (your|a|an opponent's|defending player's) graveyard( that was milled this turn)? (to your hand|to its owner's hand|to their owner's hand|to the battlefield|onto the battlefield|on top of your library|on top of its owner's library|on the bottom of your library|on the bottom of its owner's library)${TAIL}$`, "i").exec(s);
  if (!m) return null;
  // The Master, Transcendent : « target creature card in a graveyard that was milled this turn ».
  const filter: GraveyardFilter | null = parseGraveyardTarget(`${m[3]!.replace(/cards\b/i, "card")} from ${m[4]!} graveyard${m[5] ?? ""}`);
  const to = place(m[6]!);
  const tail = parseReturnTail(m[7]!);
  if (!filter || !tail) return null;
  if (to !== "battlefield" && Object.keys(tail).length > 0) return null;
  const n = COUNT[(m[1] ?? m[2] ?? "one").toLowerCase()]!;
  const upTo = !!m[1];
  return Array.from({ length: n }, () => ({
    type: "fromGraveyard" as const,
    target: target({ label: graveyardLabel(filter), graveyard: filter, ...(upTo ? { upTo: true } : {}), ...(n > 1 ? { distinct: true } : {}) }),
    to,
    ...(tail.tapped ? { tapped: true } : {}),
    ...(tail.attacking ? { attacking: true } : {}),
    ...(tail.finality ? { finality: true } : {}),
    ...(tail.counters ? { counters: tail.counters } : {}),
    ...(tail.yourControl ? { yourControl: true } : {}),
  }));
}

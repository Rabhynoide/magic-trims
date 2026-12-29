/**
 * Retour depuis le cimetière (CR 400.7, 110.2) : « Return target creature card from your graveyard to your hand »,
 * « Return up to two target … cards … to the battlefield tapped », « Return all enchantment cards from your graveyard to the battlefield ».
 * Une seule lecture pour les variantes de nombre, de destination et de fin de phrase (tapped, attacking, under your control, with N counters).
 */
import { counterKind } from "./effects-helpers.js";
import { type Effect, type GraveyardFilter, type TargetSpec, type Who, graveyardLabel, parseGraveyardTarget } from "./effects-types.js";
import { NUMBER_WORDS } from "./text.js";

const COUNT: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

interface Tail {
  tapped?: boolean;
  attacking?: boolean;
  yourControl?: boolean;
  finality?: boolean;
  counters?: { kind: string; n: number };
  /** « attached to ~ » : la carte revient attachée à la source. */
  attachSelf?: boolean;
  /** « and attach ~ to it » : la source s'attache à la créature revenue. */
  attachSource?: boolean;
}

/** La fin d'une phrase « … to the battlefield » : « tapped and attacking », « under your control », « with two +1/+1 counters on it ». */
function parseReturnTail(tail: string): Tail | null {
  const out: Tail = {};
  let rest = tail.trim();
  while (rest) {
    let m: RegExpExecArray | null;
    if ((m = /^tapped and attacking\b\s*/i.exec(rest))) (out.tapped = true), (out.attacking = true);
    else if ((m = /^tapped\b\s*/i.exec(rest))) out.tapped = true;
    else if ((m = /^attached to (?:~|this creature)(?=\s|$)\s*/i.exec(rest))) out.attachSelf = true;
    else if ((m = /^and attach (?:~|this equipment) to it\b\s*/i.exec(rest))) out.attachSource = true;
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

const TAIL = "((?: (?:attached to (?:~|this creature)|and attach (?:~|this Equipment) to it|tapped and attacking|tapped|under your control|under their control|under its owner's control|under their owners' control|under their owner's control|with (?:a|an|one|two|three|four|five|six) (?:additional )?(?:\\+1/\\+1|-1/-1|[a-z]+) counters? on (?:it|them|him|her)|with a finality counter on it))*)";

/**
 * Cartes de cimetière visées en nombre libre et envoyées au même endroit : Decompose « Exile up to three target cards from a single graveyard »,
 * Dwell on the Past « Target player shuffles up to four target cards from their graveyard into their library », Footbottom Feast « Put any number of target creature cards from your graveyard on top of your library ».
 * Et le cimetière entier : Clear the Mind « Target player shuffles their graveyard into their library ».
 */
function parseGraveyardSet(s: string, target: (spec: TargetSpec) => number): Effect[] | null {
  let m: RegExpExecArray | null;
  // Kozilek, Ulamog, Emrakul : « When ~ is put into a graveyard from anywhere, its owner shuffles their graveyard into their library. »
  if (/^(?:its|~'s) owner shuffles their graveyard into their library$/i.test(s)) return [{ type: "shuffleGraveyard", who: "owner" }];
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
  // Reunion of the House, Patch Up, Behold the Sinister Six! : « Return up to three target creature cards with total mana value 3 or less … »,
  // « any number of target … with total power 10 or less », « up to six target creature cards with different names ».
  if ((m = /^(?:you may )?return (?:up to (one|two|three|four|five|six|seven) |(any number of) )target (.+? cards?) (?:with total (mana value|power) (\d+) or less|with different names) from your graveyard to (the battlefield|your hand)$/i.exec(s))) {
    const filter = parseGraveyardTarget(`target ${listeEnOr(m[3]!).replace(/cards\b/i, "card")} from your graveyard`);
    if (!filter) return null;
    const borne = m[4] === undefined ? { differentNames: true } : m[4].toLowerCase() === "power" ? { maxTotalPower: parseInt(m[5]!, 10) } : { maxTotalManaValue: parseInt(m[5]!, 10) };
    const first = target({ label: graveyardLabel(filter), graveyard: filter, anyNumber: true, distinct: true, ...(m[1] ? { max: COUNT[m[1].toLowerCase()]! } : {}), ...borne });
    return [{ type: "graveyardCards", first, to: /hand$/i.test(m[6]!) ? "hand" : "battlefield" }];
  }
  // Agadeem's Awakening : « Return any number of target creature cards that each have a different mana value X or less from your graveyard to the battlefield » (valeurs de mana deux à deux différentes).
  if ((m = /^(?:you may )?return (?:up to (one|two|three|four|five|six|seven) |(any number of) )target (.+? cards?) that each have a different mana value (X or less|\d+ or less) from your graveyard to (the battlefield|your hand)$/i.exec(s))) {
    const filter = parseGraveyardTarget(`target ${listeEnOr(m[3]!).replace(/cards\b/i, "card")} with mana value ${m[4]!} from your graveyard`);
    if (!filter) return null;
    const first = target({ label: graveyardLabel(filter), graveyard: filter, anyNumber: true, distinct: true, differentManaValues: true, ...(m[1] ? { max: COUNT[m[1].toLowerCase()]! } : {}) });
    return [{ type: "graveyardCards", first, to: /hand$/i.test(m[5]!) ? "hand" : "battlefield" }];
  }
  // Deadeye Tracker : « Exile two target cards from an opponent's graveyard » ; Rats' Feast, Martyr of Bones : « Exile (up to) X target cards from a single graveyard ».
  if ((m = /^exile (up to )?(X|two|three|four|five|six) target ((?:.+? )?cards) from (a single graveyard|graveyards|an opponent's graveyard|that player's graveyard|defending player's graveyard|their graveyard)$/i.exec(s)) && (!m[1] || /^x$/i.test(m[2]!) || /opponent|player's|their/i.test(m[4]!)) && (!/^their /i.test(m[4]!) || m[1])) {
    // Rysorian Badger, Froghemoth : « exile up to two target creature cards from their graveyard » : le joueur de l'événement (blessé).
    const filter = parseGraveyardTarget(`target ${m[3]!.replace(/cards\b/i, "card")} from ${/opponent/i.test(m[4]!) ? "an opponent's" : /that player|their/i.test(m[4]!) ? "that player's" : /defending/i.test(m[4]!) ? "defending player's" : "a"} graveyard`);
    if (!filter) return null;
    const commun = { label: graveyardLabel(filter), graveyard: filter, distinct: true, ...(/^graveyards$/i.test(m[4]!) ? {} : { singleGraveyard: true }) };
    if (/^x$/i.test(m[2]!)) return [{ type: "graveyardCards", first: target({ ...commun, anyNumber: true, maxX: true, ...(m[1] ? {} : { exactX: true }) }), to: "exile" }];
    const n = COUNT[m[2]!.toLowerCase()]!;
    if (m[1]) return [{ type: "graveyardCards", first: target({ ...commun, anyNumber: true, max: n }), to: "exile" }];
    return Array.from({ length: n }, () => ({ type: "exileGraveyardCard" as const, target: target(commun) }));
  }
  m = /^(?:(target player) )?(?:you may )?(shuffles?|exile|put) (up to (one|two|three|four|five|six|seven)|any number of) target ((?:.+? )?cards?(?: with mana value \d+ or (?:less|greater))?) (?:from|in) (your|their|a single) graveyard(?: (into (?:your|their) library|on top of your library))?$/i.exec(s);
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

/** « artifact, creature, and land » → « artifact or creature or land » : la liste de types que lit `parseGraveyardTarget`. */
function listeEnOr(types: string): string {
  return types.replace(/,? (?:and|or|and\/or) |, /gi, " or ");
}

/** « Return up to one target creature card and up to one target land card from your graveyard to your hand », « … two target creature cards that share a creature type … ». */
function parseSeveralTargets(s: string, target: (spec: TargetSpec) => number): Effect[] | null {
  let m: RegExpExecArray | null;
  if ((m = /^(?:you may )?return two target creature cards that share a creature type from your graveyard to your hand$/i.exec(s))) {
    const filter = parseGraveyardTarget("target creature card from your graveyard")!;
    return [0, 1].map(() => ({ type: "fromGraveyard" as const, target: target({ label: graveyardLabel(filter), graveyard: filter, distinct: true, shareCreatureType: true }), to: "hand" as const }));
  }
  m = /^(?:you may )?return ((?:up to one )?target .+? card(?:(?:,? and|,) (?:up to one )?target .+? card)+) from your graveyard to (your hand|the battlefield)$/i.exec(s);
  if (!m) return null;
  const parts = m[1]!.split(/(?:,? and|,) (?=(?:up to one )?target )/i).map((p) => {
    const upTo = /^up to one /i.test(p);
    const words = p.replace(/^up to one target /i, "").replace(/^target /i, "").replace(/, (?:or )?/g, " or ");
    return { upTo, filter: parseGraveyardTarget(`target ${words} from your graveyard`) };
  });
  if (parts.some((p) => !p.filter)) return null;
  const to = /hand$/i.test(m[2]!) ? ("hand" as const) : ("battlefield" as const);
  return parts.map((p) => ({ type: "fromGraveyard" as const, target: target({ label: graveyardLabel(p.filter!), graveyard: p.filter!, ...(p.upTo ? { upTo: true } : {}) }), to }));
}

/**
 * Choix d'une carte dans un cimetière à la résolution, sans cible (608.2d) : « Put a creature card from a graveyard onto the battlefield under your control »,
 * « Each player returns two land cards from their graveyard to the battlefield », « Each other player may return a creature card from their graveyard to the battlefield »,
 * « Exile all creature cards from all graveyards ». `who` absent : le contrôleur choisit parmi tous les cimetières ; `who` donné (sujet de la phrase) : chacun choisit dans son cimetière.
 */
export function parseGraveyardPick(s: string, who?: () => Who, lastTarget?: () => number, target?: (spec: TargetSpec) => number): Effect[] | null {
  // Repopulate : « Shuffle all creature cards from target player's graveyard into that player's library. » (chaque propriétaire mélange sa bibliothèque ensuite).
  const rep = target ? /^shuffle all (.+?) cards from target (player|opponent)'s graveyard into (?:that player's|their) library$/i.exec(s) : null;
  if (rep) {
    const filtre = parseGraveyardTarget(`target ${listeEnOr(rep[1]!)} card from a graveyard`);
    if (filtre) return [{ type: "graveyardPick", filter: filtre, from: { target: target!(rep[2]!.toLowerCase() === "opponent" ? { label: "adversaire", player: true, opponent: true } : { label: "joueur", player: true }) }, own: false, count: 0, all: true, to: "library" }];
  }
  const NB = "(up to (?:one|two|three|four|five|six)|any number of|one or more|one|two|three|four|five|six|a|an|each|all)";
  const m = new RegExp(`^(you may |may |you )?(return|put|exile)s? ${NB} ((?:[a-z-]+,? (?:(?:and|or|and/or) )?)*?)cards?( with (?:mana value|power|toughness) (?:\\d+|X) or (?:less|greater))? (?:from|in) (a graveyard|graveyards|all graveyards|your graveyard|their graveyard|their graveyards|that player's graveyard)(?: ((?:to|onto) .+))?$`, "i").exec(s);
  if (!m) return null;
  // Zombie Mob, Mordor on the March, Bond of Insight : « exile a creature card from your graveyard » : le contrôleur choisit dans son cimetière, sans cible (608.2d).
  const yours = /^your/i.test(m[6]!);
  if (yours && who) return null;
  const own = yours || /^their/i.test(m[6]!);
  // Grasping Tentacles : « You may put an artifact card from that player's graveyard onto the battlefield under your control » : le joueur visé juste avant (sinon celui de l'événement) ; le contrôleur choisit.
  const delJoueur = /^that player/i.test(m[6]!);
  if (delJoueur && (who || !lastTarget)) return null;
  // Sans sujet : « a graveyard » / « all graveyards » ; avec sujet : « their graveyard ».
  if (!delJoueur && !yours && own === !who) return null;
  const verbe = m[2]!.toLowerCase();
  const nb = m[3]!.toLowerCase();
  const all = nb === "each" || nb === "all";
  // Specter of Mortality : « you may exile one or more creature cards from your graveyard » (au plus tout le cimetière ; « one or more » est lu comme « any number » : 0 carte aussi).
  const nombreLibre = nb === "any number of" || nb === "one or more";
  const nombre = all ? 0 : nombreLibre ? 99 : COUNT[nb.replace(/^up to /, "")] ?? 1;
  const types = m[4]!.trim().replace(/,$/, "");
  if (/\b(?:target|named|that|other|this)\b/i.test(types)) return null;
  const filter = parseGraveyardTarget(`target ${types ? `${listeEnOr(types)} ` : ""}card${m[5] ?? ""} from a graveyard`);
  if (!filter || filter.whose !== "any") return null;
  const dest = m[7]?.trim().toLowerCase();
  let to: "battlefield" | "hand" | "exile";
  let tail: Tail = {};
  if (verbe === "exile") {
    if (dest) return null;
    to = "exile";
  } else if (dest && /^(?:to|onto) the battlefield\b/.test(dest)) {
    const t = parseReturnTail(dest.replace(/^(?:to|onto) the battlefield\b/, ""));
    if (!t || t.attacking || t.finality || t.attachSelf || t.attachSource) return null;
    tail = t;
    to = "battlefield";
  } else if (dest && /^to (?:your|their|its owner's|their owners'|their owner's) hands?$/.test(dest)) to = "hand";
  else return null;
  return [{
    type: "graveyardPick", filter, ...(who ? { who: who() } : {}), ...(delJoueur ? { from: lastTarget!() >= 0 ? { target: lastTarget!() } : ("event" as const) } : {}), own, count: nombre,
    ...(all ? { all: true } : {}), ...(nb.startsWith("up to") || nombreLibre || m[1] ? { upTo: true } : {}), to,
    ...(tail.tapped ? { tapped: true } : {}), ...(tail.yourControl ? { yourControl: true } : {}), ...(tail.counters ? { counters: tail.counters } : {}),
  }];
}

/** « (You may) put a card an opponent owns from exile into that player's graveyard », « put two cards your opponents own from exile into their owners' graveyards ». */
function parseExileToGraveyard(s: string): Effect[] | null {
  const m = /^(?:you may )?put (a|one|two|three) cards? (?:an opponent|your opponents) owns? from exile into (?:that player's|their owners') graveyards?$/i.exec(s);
  if (!m) return null;
  return [{ type: "exileToGraveyard", count: /^(?:a|one)$/i.test(m[1]!) ? 1 : COUNT[m[1]!.toLowerCase()]! }];
}

/** Retour depuis le cimetière : cibles d'abord, puis (en dernier) le choix à la résolution sans cible (`parseGraveyardPick`). */
export function parseGraveyardReturn(s: string, target: (spec: TargetSpec) => number, lastTarget?: () => number): Effect[] | null {
  return parseGraveyardTargets(s, target) ?? parseGraveyardPick(s, undefined, lastTarget, target) ?? parseExileToGraveyard(s);
}

function parseGraveyardTargets(s: string, target: (spec: TargetSpec) => number): Effect[] | null {
  const original = s;
  let m: RegExpExecArray | null;
  // Marshal's Anthem : « return up to X target creature cards from your graveyard to the battlefield, where X is the number of times ~ was kicked ».
  if ((m = /^return up to X target (.+? cards?) from your graveyard to the battlefield, where X is the number of times (?:~|it) was kicked$/i.exec(s))) {
    const filter = parseGraveyardTarget(`target ${m[1]!.replace(/cards\b/i, "card")} from your graveyard`);
    if (filter) return [{ type: "graveyardCards", first: target({ label: graveyardLabel(filter), graveyard: filter, anyNumber: true, maxKicks: true }), to: "battlefield" }];
  }
  const set = parseGraveyardSet(s, target);
  if (set) return set;
  // Retrieve, Restoration Specialist, Thwart the Grave : plusieurs mots « target » dans la même phrase, une cible chacun.
  const several = parseSeveralTargets(s, target);
  if (several) return several;
  const place = (d: string): "hand" | "battlefield" | "libraryTop" | "libraryBottom" =>
    /hand$/i.test(d) ? "hand" : /^on top/i.test(d) ? "libraryTop" : /^on the bottom/i.test(d) ? "libraryBottom" : "battlefield";
  // Hourglass of the Lost : « Return each nonland permanent card with mana value X from your graveyard … » (le X payé).
  const mvX = / cards? with mana value X from /i.test(s);
  if (mvX) s = s.replace(/ (cards?) with mana value X from /i, " $1 from ");
  // Twilight Shepherd, Gleancrawler, No Rest for the Wicked : « return to your hand all [creature] cards in your graveyard that were put there from the battlefield this turn ».
  if ((m = /^(?:you may )?return to your hand all (?:(.+?) )?cards (?:in your graveyard that were put there|that were put into your graveyard) from the battlefield this turn$/i.exec(s))) {
    const filter = parseGraveyardTarget(`target ${m[1] ? `${listeEnOr(m[1])} ` : ""}card from your graveyard that was put there from the battlefield this turn`);
    if (filter) return [{ type: "graveyardAll", filter, to: "hand" }];
  }
  // Roar of Reclamation, Twilight's Call, Empty the Catacombs : « Each player returns all creature cards from their graveyard to the battlefield / to their hand. »
  if ((m = /^each player returns (?:all|each) (.+?) cards? from their graveyard to (the battlefield|their hand)$/i.exec(s))) {
    const filter = parseGraveyardTarget(`target ${listeEnOr(m[1]!)} card from a graveyard`);
    if (filter) return [{ type: "graveyardAll", filter, to: /hand$/i.test(m[2]!) ? "hand" : "battlefield" }];
  }
  // Demigod of Revenge, Myr Servitor : « return all cards named X from your graveyard to the battlefield », « each player returns all cards named X … » (201.2).
  if ((m = /^(return|each player returns) all cards named (.+?) from (your|their) graveyard to (your hand|their hand|the battlefield)$/i.exec(s)) && /^r/i.test(m[1]!) === /^your$/i.test(m[3]!)) {
    const filter = parseGraveyardTarget(`target card named ${m[2]!} from ${/^r/i.test(m[1]!) ? "your" : "a"} graveyard`);
    if (filter) return [{ type: "graveyardAll", filter, to: /hand$/i.test(m[4]!) ? "hand" : "battlefield" }];
  }
  // Make a Wish, Moldgraf Monstrosity, Reap the Past : « return two cards at random from your graveyard to your hand ».
  if ((m = /^(?:then )?return (two|three|four|five|X) (.+? )?cards? at random from your graveyard to (your hand|the battlefield)$/i.exec(s))) {
    const filter = parseGraveyardTarget(`target ${m[2] ?? ""}card from your graveyard`);
    if (filter) return [{ type: "returnRandomFromGraveyard", filter, to: /hand$/i.test(m[3]!) ? "hand" : "battlefield", count: /^x$/i.test(m[1]!) ? "X" : COUNT[m[1]!.toLowerCase()]! }];
  }
  // Corpse Dance, Mistmoon Griffin : « return the top creature card of your graveyard to the battlefield » (la plus récente, sans choix, 404.3).
  if ((m = /^(?:then )?return the top (creature )?card of your graveyard to (your hand|the battlefield)$/i.exec(s))) {
    const filter = parseGraveyardTarget(`target ${m[1] ?? ""}card from your graveyard`);
    if (filter) return [{ type: "returnRandomFromGraveyard", filter, to: /hand$/i.test(m[2]!) ? "hand" : "battlefield", top: true }];
  }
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
  // Phyrexian Furnace : « Exile the bottom card of target player's graveyard. », Soldevi Digger : « Put the top card of your graveyard on the bottom of your library. »,
  // Bone Dancer : « you may put the top creature card of defending player's graveyard onto the battlefield under your control. »
  if ((m = /^(?:you may )?(exile|put) the (top|bottom) (creature )?card of (your|target player's|defending player's) graveyard( on the bottom of your library| onto the battlefield under your control)?$/i.exec(s)) && (m[1]!.toLowerCase() === "exile") === !m[5]) {
    const to = !m[5] ? "exile" : /bottom/.test(m[5]) ? "libraryBottom" : "battlefield";
    const w = m[4]!.toLowerCase();
    if (to === "libraryBottom" && w !== "your") return null;
    const who = w === "your" ? ("you" as const) : w.startsWith("defending") ? ("defending" as const) : { target: target({ label: "joueur", player: true }) };
    return [{ type: "graveyardEdge", who, edge: m[2]!.toLowerCase() as "top" | "bottom", types: m[3] ? ["creature"] : [], to, ...(to === "battlefield" ? { yourControl: true } : {}) }];
  }
  // Guiding Spirit : « If the top card of target player's graveyard is a creature card, put that card on top of that player's library. »
  if ((m = /^if the top card of target player's graveyard is an? (creature|artifact|land|enchantment) card, put that card on top of that player's library$/i.exec(s))) {
    return [{ type: "graveyardEdge", who: { target: target({ label: "joueur", player: true }) }, edge: "top", types: [m[1]!.toLowerCase()], strict: true, to: "libraryTop" }];
  }
  // Crypt Incursion : « Exile all creature cards from target player's graveyard. »
  if ((m = /^exile all (.+?) cards from target (player|opponent)'s graveyard$/i.exec(s))) {
    const filter = parseGraveyardTarget(`target ${m[1]!.replace(/ and /gi, " or ")} card from a graveyard`);
    if (filter) return [{ type: "graveyardAll", filter, to: "exile", player: target(m[2]!.toLowerCase() === "opponent" ? { label: "adversaire", player: true, opponent: true } : { label: "joueur", player: true }) }];
  }
  // Replenish, Rise of the Dark Realms : « Return all enchantment cards from your graveyard to the battlefield », « Put all creature cards from all graveyards onto the battlefield under your control ».
  // « with mana value 2 or less », « with power 2 or less », « with mana value X or less » (Raise the Past, Dusk // Dawn, Ascend from Avernus).
  if ((m = new RegExp(`^(?:you may )?(?:return|put) (?:all|each) (?:(.+?) )?cards?( with (?:mana value|power|toughness) (?:\\d+|X) or (?:less|greater))? from (your graveyard|all graveyards) (to your hand|to the battlefield|onto the battlefield)${TAIL}$`, "i").exec(s))) {
    const filter = parseGraveyardTarget(`target ${m[1] ? `${listeEnOr(m[1])} ` : ""}card${m[2] ?? ""} from ${/^your/i.test(m[3]!) ? "your" : "a"} graveyard`);
    const to = place(m[4]!);
    const tail = parseReturnTail(m[5]!);
    if (!filter || !tail || tail.attacking || tail.counters || tail.finality || tail.attachSelf || tail.attachSource || (to === "hand" && (tail.tapped || tail.yourControl))) return null;
    return [{ type: "graveyardAll", filter, to: to as "hand" | "battlefield", ...(tail.tapped ? { tapped: true } : {}), ...(tail.yourControl ? { yourControl: true } : {}), ...(mvX ? { manaValueX: true } : {}) }];
  }
  s = original;
  // Regenesis, Gravedigger, Death's Duet, Yore-Tiller Nephilim, Evil Reawakened, Puppeteer Clique…
  m = new RegExp(`^(?:you may )?(?:return|put) (?:up to (one|two|three|four|five|six) |(two|three|four|five|six) )?((?:another )?target .+?) (?:from|in) (your|a|an opponent's|defending player's|that player's) graveyard( that was milled this turn)? (to your hand|to their hand|to its owner's hand|to their owner's hand|to the battlefield|onto the battlefield|on top of your library|on top of its owner's library|on the bottom of your library|on the bottom of its owner's library|on top of their library|on the bottom of their library)(?: in any order)?${TAIL}$`, "i").exec(s.replace(/^((?:you may )?(?:return|put) (?:up to \w+ )?)other target /i, "$1another target "));
  if (!m) return null;
  // The Master, Transcendent : « target creature card in a graveyard that was milled this turn ».
  const filter: GraveyardFilter | null = parseGraveyardTarget(`${m[3]!.replace(/cards\b/i, "card")} from ${m[4]!} graveyard${m[5] ?? ""}`);
  const to = place(m[6]!);
  const tail = parseReturnTail(m[7]!);
  if (!filter || !tail) return null;
  if (to !== "battlefield" && Object.keys(tail).length > 0) return null;
  const n = COUNT[(m[1] ?? m[2] ?? "one").toLowerCase()]!;
  const upTo = !!m[1];
  // « two target cards from an opponent's graveyard » (les Advocates) : un seul cimetière.
  const single = n > 1 && filter.whose !== "you" && /opponent|player's/i.test(m[4]!);
  return Array.from({ length: n }, () => ({
    type: "fromGraveyard" as const,
    target: target({ label: graveyardLabel(filter), graveyard: filter, ...(upTo ? { upTo: true } : {}), ...(n > 1 ? { distinct: true } : {}), ...(single ? { singleGraveyard: true } : {}) }),
    to,
    ...(tail.tapped ? { tapped: true } : {}),
    ...(tail.attacking ? { attacking: true } : {}),
    ...(tail.finality ? { finality: true } : {}),
    ...(tail.counters ? { counters: tail.counters } : {}),
    ...(tail.yourControl ? { yourControl: true } : {}),
    ...(tail.attachSelf ? { attach: "source" as const } : {}),
    ...(tail.attachSource ? { attach: "sourceToIt" as const } : {}),
  }));
}

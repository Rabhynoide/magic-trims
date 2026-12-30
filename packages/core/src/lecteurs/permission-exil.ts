/**
 * Permissions de jouer des cartes exilées (brique `permissionExil`) et copies de cartes lancées (brique `castCopies`)
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`, juste avant `lancer-gratuit.ts` : il ne lit que des phrases
 * qu'aucun autre lecteur ne lit). Grammaire d'une permission : [durée,] [joueur] may (play | cast) [objet] [durée] [without paying …] [mana de tout type],
 * dans n'importe quel ordre : « Until your next end step, you may play it », « You may play that card without paying its mana cost for as long as ~ remains
 * on the battlefield », « During any turn you attacked with a commander, you may play those cards ». L'objet est ce que l'effet précédent a exilé, ou
 * « cards exiled with ~ ». Copies : « Copy that card. You may cast the copy without paying its mana cost. »
 * Effets produits : `permissionExil`, `castCopies`, `chooseExiledOne`.
 */
import { amount, playerTarget } from "../effects-filters.js";
import { graveyardLabel, parseGraveyardTarget } from "../effects-types.js";
import { quantityOf } from "../effects-variable.js";

import type { Amount, Effect, PermanentFilter, Who } from "../effects-types.js";
import type { FiltreLancerGratuit, PermissionExil } from "../effects-types-effets-8.js";
import { parseSpellEffects } from "../effects.js";
import { parseStaticCondition } from "../statics.js";
import type { Lecture } from "./contexte.js";
import { lireLancer } from "./lancer-gratuit.js";

const TYPES = "artifact|creature|enchantment|instant|sorcery|planeswalker|battle|land";
const COULEURS: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };

/** Les effets qui laissent des cartes exilées « this way » (`exiledThisWay` ou `revealHits`). */
const EXILENT = new Set<Effect["type"]>(["exilerMain", "exileTop", "lookTopExileOne", "exile", "exileAll", "exileGraveyardCard", "exileFromEachGraveyardChoose", "exileUntilTotalMv", "chooseExiledOne", "exileHandRandom", "exileEventCard", "exileRandomGraveyard", "exileGraveyard", "permissionExil", "playExiledThisTurn"]);

/** Le rang du dernier effet qui a exilé des cartes, ou -1. */
export function rangExil(c: Lecture): number {
  for (let i = c.result.effects.length - 1; i >= 0; i--) {
    const e = c.result.effects[i]!;
    if (EXILENT.has(e.type) || (e.type === "search" && e.to === "exile") || (e.type === "revealUntil" && e.to === "exile") || (e.type === "counter" && e.instead === "exile") || (e.type === "graveyardCards" && e.to === "exile") || (e.type === "graveyardAll" && e.to === "exile") || (e.type === "discardPlayers" && e.exile && !e.orPermanent) || (e.type === "chooseDiscard" && e.exile) || (e.type === "playerGraveyardChoose" && e.to === "exile")) return i;
  }
  return -1;
}

/** « a Goblin creature card », « an instant or sorcery card », « a noncreature, nonland card », « a black card », « a nonland card » → filtre (terrains exclus d'office pour un lancer). */
export function filtreDe(text: string): FiltreLancerGratuit | null {
  const f: FiltreLancerGratuit = {};
  for (const w of text.trim().replace(/ (?:cards?|spells?)$/i, "").split(/,? (?:or|and(?:\/or)?) |, | /).filter(Boolean)) {
    const lw = w.toLowerCase();
    if (/^(?:cards?|spells?)$/.test(lw)) continue;
    if (new RegExp(`^(?:${TYPES})$`).test(lw)) (f.types ??= []).push(lw);
    else if (new RegExp(`^non(?:${TYPES})$`).test(lw)) (f.notTypes ??= []).push(lw.slice(3));
    else if (COULEURS[lw]) (f.colors ??= []).push(COULEURS[lw]!);
    else if (/^[A-Z][a-z]+$/.test(w) && !f.subtype) f.subtype = w;
    else return null;
  }
  // « a Goblin or creature card » (l'un ou l'autre) n'est pas exprimable : le sous-type et le type se cumulent (« a Goblin creature card »).
  if (f.subtype && f.types && / or /i.test(text)) return null;
  return f;
}

const MANA = /^(.+?)(?:,|,? and|, and) (?:(you|they) may spend mana as though it were mana of any color|mana of any type can be spent) to cast (?:(?:the|a) spell|that spell|it|them|those spells|spells this way|a spell this way|that card)$/i;

type Duree = Pick<PermissionExil, "until" | "when">;

/** Une durée en tête de phrase ou en fin (sans la virgule). */
function dureeDe(text: string): Duree | null {
  const t = text.trim();
  let m: RegExpExecArray | null;
  if (/^(?:until end of turn|this turn)$/i.test(t)) return { until: "turn" };
  if (/^until the end of (?:your|their) next turn$/i.test(t)) return { until: "nextTurnEnd" };
  if (/^until (?:your|their|that player's) next end step$/i.test(t)) return { until: "nextEndStep" };
  if (/^until the beginning of your next upkeep$/i.test(t)) return { until: "nextUpkeep" };
  if (/^until your next turn$/i.test(t)) return { until: "nextTurn" };
  if (/^during your next turn$/i.test(t)) return { until: "duringNextTurn" };
  if (/^for as long as (?:it|they|that card|those cards|any of those cards|the exiled cards?) remains? exiled$/i.test(t)) return { until: "exiled" };
  if (/^for as long as you control ~$/i.test(t)) return { until: "control" };
  if (/^for as long as (?:~|this (?:saga|creature|artifact|enchantment)) remains on the battlefield$/i.test(t)) return { until: "battlefield" };
  if (/^until you exile another card with ~$/i.test(t)) return { until: "nextExile" };
  // Summon: Brynhildr : « during any turn you put a lore counter on ~ ».
  if (/^during any turn you put a lore counter on ~$/i.test(t)) return { until: "exiled", when: { kind: "self", state: "savoirCeTour" } };
  if ((m = /^during any turn (you attacked with .+)$/i.exec(t))) {
    const when = parseStaticCondition(`${m[1]!} this turn`);
    return when ? { until: "exiled", when } : null;
  }
  return null;
}

const DUREES_FIN = "this turn|until end of turn|until the end of (?:your|their) next turn|until (?:your|their|that player's) next end step|until the beginning of your next upkeep|until your next turn|for as long as (?:it|they|that card|those cards) remains? exiled|for as long as you control ~|for as long as (?:~|this [a-z]+) remains on the battlefield|until you exile another card with ~";

/** Une permission de jouer, lue mot à mot ; `null` si la phrase n'en est pas une (ou n'a pas de durée). */
function lirePermission(phrase: string): PermissionExil | null {
  let s = phrase.replace(/^(?:then|otherwise|if you do),? /i, "");
  const p: Partial<PermissionExil> = {};
  let duree: Duree | null = null;
  let filter: FiltreLancerGratuit = {};
  let siControle: Duree["when"];
  let m: RegExpExecArray | null;
  // « If it's a Goblin creature card, you may cast that card … » : la condition porte sur la carte exilée.
  if ((m = /^if (?:it's|that card is|the exiled card is|they're) an? (.+? card), (.+)$/i.exec(s))) {
    const f = filtreDe(m[1]!);
    if (!f) return null;
    filter = f;
    s = m[2]!;
  }
  if ((m = MANA.exec(s))) {
    if (/may spend mana/i.test(s.slice(m[1]!.length))) p.anyColor = true;
    else p.anyType = true;
    s = m[1]!;
  }
  if ((m = /^((?:until|during|for as long as) [^,]+), (?:and )?(.+)$/i.exec(s))) {
    duree = dureeDe(m[1]!);
    if (!duree) return null;
    s = m[2]!;
  }
  // « you may look at them, you may cast permanent spells from among them » (Arvinox) : regarder la carte va avec la permission (406.3).
  s = s.replace(/^you may look at (?:it|them|that card|those cards)(?:,| and|, and) you may /i, "you may ");
  if (!(m = /^(you|its owner|their owners|that player|they|the player) may (?:look at and )?(play|cast) (.+)$/i.exec(s))) return null;
  const sujet = m[1]!.toLowerCase();
  if (/owner/.test(sujet)) p.who = "owner";
  else if (sujet !== "you") p.who = "event";
  if (/cast/i.test(m[2]!)) p.castOnly = true;
  let obj = m[3]!;
  // Airbend (701.65a), Avatar Yangchen : « its owner may cast it for {2} rather than its mana cost ».
  if ((m = /^(.*?) for ((?:\{[^}]+\})+) rather than (?:its|their) mana costs?$/i.exec(obj)) && p.castOnly) {
    p.altCost = m[2]!;
    obj = m[1]!;
  }
  for (let encore = true; encore; ) {
    encore = false;
    if ((m = /^(.*?) without paying (?:its|their) mana costs?$/i.exec(obj)) && !p.free) {
      p.free = true;
      obj = m[1]!;
      encore = true;
    }
    if ((m = new RegExp(`^(.*?) (${DUREES_FIN})$`, "i").exec(obj)) && !duree) {
      duree = dureeDe(m[2]!);
      if (!duree) return null;
      obj = m[1]!;
      encore = true;
    }
    if ((m = /^(.*?) if (?:it's|they're) an? (.+? spells?)$/i.exec(obj)) && !filter.types) {
      const f = filtreDe(m[2]!);
      if (!f) return null;
      filter = { ...filter, ...f };
      obj = m[1]!;
      encore = true;
    }
    // Possibility Technician, Flameshape : « you may play it if you control a Kavu » : vérifié au moment de jouer la carte.
    if (!duree?.when && (m = /^(.*?) if (you control (?:an?|another) [A-Za-z ]+)$/i.exec(obj))) {
      const when = parseStaticCondition(m[2]!);
      if (!when) return null;
      siControle = when;
      obj = m[1]!;
      encore = true;
    }
    // « without paying its mana cost this turn » : la gratuité au milieu.
    if ((m = /^(.*?) without paying (?:its|their) mana costs? (.+)$/i.exec(obj)) && !p.free) {
      p.free = true;
      obj = `${m[1]!} ${m[2]!}`;
      encore = true;
    }
  }
  if (!duree) return null;
  const RESTE = "(?:those cards|them|the exiled cards|those exiled cards|(?:the )?cards exiled this way|the cards exiled this way)";
  if (/^~$/.test(obj) && duree.until === "exiled" && p.castOnly) p.from = "self";
  else if (/^(?:it|them|that card|those cards|the exiled cards?|(?:the )?cards exiled this way|the chosen cards?|that exiled card)(?: from exile)?$/i.test(obj)) p.from = "thisWay";
  else if (/^cards exiled with ~$/i.test(obj)) p.from = "exiledWith";
  else if (/^a card exiled with ~$/i.test(obj)) Object.assign(p, { from: "exiledWith", oneOf: true });
  else if (new RegExp(`^one of ${RESTE}$`, "i").test(obj)) Object.assign(p, { from: "thisWay", oneOf: true });
  else if (new RegExp(`^lands and cast spells from among ${RESTE}$`, "i").test(obj) && !p.castOnly) p.from = "thisWay";
  else if ((m = new RegExp(`^(a |an |up to one )?(?:(.+?) )?spells? from among (?:${RESTE}|(cards exiled with ~))$`, "i").exec(obj)) && p.castOnly) {
    if (m[2]) {
      if (/^permanent$/i.test(m[2])) filter = { ...filter, notTypes: ["instant", "sorcery"] };
      else {
        const f = filtreDe(m[2]);
        if (!f) return null;
        filter = { ...filter, ...f };
      }
    }
    p.from = m[3] ? "exiledWith" : "thisWay";
    if (m[1]) p.oneOf = true;
  } else return null;
  return { type: "permissionExil", from: p.from!, ...p, until: duree.until, ...(siControle ?? duree.when ? { when: siControle ?? duree.when } : {}), ...(Object.keys(filter).length > 0 ? { filter } : {}) };
}

/**
 * Le « may » de cette phrase est porté par l'effet (permission de jouer, lancer pendant la résolution, copie lancée) : le choix se fait en jouant la
 * carte ou en renonçant au lancer proposé, la capacité déclenchée elle-même n'est pas facultative (`triggers-corps.ts`).
 */
export function porteSonMay(phrase: string): boolean {
  const s = phrase.trim().replace(/\.$/, "");
  if (/^if you do, you may cast the copy\b/i.test(s) || /^you may copy (?:the exiled card|a card exiled with ~|an? [a-z ]+ card in it)$/i.test(s)) return true;
  if (/^for each copy, (?:the|that) player may cast the copy without paying its mana cost$/i.test(s)) return true;
  if (/^(?:then )?you may have [^"]+ become (?:a copy|copies) of /i.test(s)) return true;
  if (/^if you do\b/i.test(s)) return false;
  return /^(?:then )?you may cast (?:the cop(?:y|ies)|any number of (?:the copies|spells .*?from among the copies))\b/i.test(s) || /, (?:then|and) you may cast the copy\b/i.test(s) || /^you may look at (?:that card|it|those cards|them) for as long as (?:it remains|they remain) exiled$/i.test(s) || lirePermission(s) !== null || lireLancer(s, undefined, undefined) !== null;
}

/** « If you do, … » : une phrase simple, sans cible. */
function effetsSimples(text: string, cardName: string): Effect[] | null {
  const r = parseSpellEffects(text.charAt(0).toUpperCase() + text.slice(1), cardName);
  return r.unknown.length === 0 && r.targets.length === 0 && r.effects.length > 0 ? r.effects : null;
}

/** Combien de cartes exiler : une quantité commune, « the amount of damage dealt » (l'événement), « its mana value » (l'objet de l'événement). */
function combien(text: string): Amount | null {
  if (/^the amount of damage dealt$/i.test(text)) return "event";
  if (/^its mana value$/i.test(text)) return { q: { eventManaValue: true } };
  return quantityOf(text, -1);
}

const BIBLIOTHEQUE = "your library|that player's library|their library|(?:target opponent|target player)'s library";

/** Les exils qui précèdent une permission et qu'aucun autre lecteur ne lit : plusieurs cartes du dessus selon une quantité, une carte du cimetière au hasard. */
function lireExil(c: Lecture): boolean {
  const { result, target } = c;
  const s = c.s;
  let m: RegExpExecArray | null;
  const who = (lib: string | undefined): Who => {
    if (!lib || /^your/i.test(lib)) return "you";
    const cible = /^(target (?:opponent|player))/i.exec(lib);
    return cible ? { target: target(playerTarget(cible[1]!)) } : "event";
  };
  // Magus of the Mind (« shuffle your library, then exile the top X cards, where X is … »), Dragonhawk, Kotis.
  if ((m = new RegExp(`^(?:then )?exile the top X cards(?: of (${BIBLIOTHEQUE}))?, where X is (.+)$`, "i").exec(s)) && (m[1] || result.effects.at(-1)?.type === "shuffle")) {
    const count = combien(m[2]!);
    if (!count) return false;
    result.effects.push({ type: "exileTop", who: who(m[1]), count });
    return true;
  }
  // Neriv : « exile a number of cards from the top of your library equal to … » ; Rakdos : « exile cards equal to its mana value from the top of target player's library ».
  if ((m = new RegExp(`^(?:then )?exile (?:a number of )?cards from the top of (${BIBLIOTHEQUE}) equal to (.+)$`, "i").exec(s)) || (m = new RegExp(`^(?:then )?exile (?:a number of )?cards equal to (?<q>.+) from the top of (${BIBLIOTHEQUE})$`, "i").exec(s))) {
    const count = combien(m.groups?.q ?? m[2]!);
    if (!count) return false;
    result.effects.push({ type: "exileTop", who: who(m.groups?.q ? m[2] : m[1]), count });
    return true;
  }
  // Dream Pillager, Feldon : « exile that many cards from the top of your library » (la quantité de l'événement).
  if (/^(?:then )?exile that many cards from the top of your library$/i.test(s) && (result.effects.length === 0 || c.pendingPrevented)) {
    result.effects.push({ type: "exileTop", who: "you", count: "event" });
    return true;
  }
  // Mindleecher : « exile the top card of each opponent's library face down ».
  if (/^exile the top card of each opponent's library face down$/i.test(s)) {
    result.effects.push({ type: "exileTop", who: "opponents", count: 1, faceDown: true });
    return true;
  }
  // Extract Power : « Look at the top card of each player's library, then exile those cards face down. »
  if (/^look at the top card of each player's library$/i.test(s) && /^exile (?:those cards|them) face down\.?$/i.test(c.sentences[c.index + 1] ?? "")) {
    c.followUps.push(/^exile (?:those cards|them) face down$/i);
    result.effects.push({ type: "exileTop", who: "all", count: 1, faceDown: true });
    return true;
  }
  // Bruse Tarl : « exile the top card of your library. If it's a land card, create a 2/2 white Ox creature token. »
  const prev = result.effects.at(-1);
  if (prev?.type === "exileTop" && prev.count === 1 && (m = /^if (?:it's|that card is) an? ([a-z]+ card), (.+)$/i.exec(s)) && !/\bmay\b/i.test(m[2]!)) {
    const lu = parseSpellEffects(`Exile the top card of your library. If a ${m[1]!} was exiled this way, ${m[2]!}.`, c.cardName);
    if (lu.unknown.length > 0 || lu.targets.length > 0 || lu.effects.length < 2) return false;
    result.effects.push(...lu.effects.slice(1));
    return true;
  }
  // Mizzix's Mastery (surcharge) : « exile each card that's an instant or sorcery from your graveyard ».
  if ((m = /^exile each card that's an? ([a-z]+(?: or [a-z]+)?) from your graveyard$/i.exec(s))) {
    const filter = filtreDe(m[1]!);
    if (!filter) return false;
    result.effects.push({ type: "exileRandomGraveyard", who: "you", count: "all", filter });
    return true;
  }
  // Arcane Bombardment, Tersa, Kefka, Capricious Hellraiser : au hasard dans un ou plusieurs cimetières.
  const hasard =
    /^(?:then )?exile (an?|two|three|four) (.*?)cards? at random from (your graveyard|each opponent's graveyard)$/i.exec(s) ?? /^(?:then )?exile (an?|two|three|four) (.*?)cards? from (your graveyard) at random$/i.exec(s);
  if (hasard) {
    const filter = filtreDe(hasard[2]!);
    if (!filter) return false;
    result.effects.push({ type: "exileRandomGraveyard", who: /^your/i.test(hasard[3]!) ? "you" : "opponents", count: /^an?$/i.test(hasard[1]!) ? 1 : (amount(hasard[1]!) as number), filter });
    return true;
  }
  return false;
}

export function lirePermissionExil(c: Lecture): boolean {
  if (lireExil(c) || lireExilDeMain(c)) return true;
  const { result, sentences } = c;
  const s = c.s;
  const last = result.effects.at(-1);
  let m: RegExpExecArray | null;

  // Durnan of the Yawning Portal : « For as long as that card remains exiled, you may cast it. That spell has undaunted. »
  if (last?.type === "topRest" && /^for as long as that card remains exiled, you may cast it$/i.test(s)) {
    c.result.effects.push({ type: "playExiledFree", lands: false, paid: true });
    return true;
  }
  if (last?.type === "playExiledFree" && /^that spell has undaunted$/i.test(s)) {
    last.undaunted = true;
    return true;
  }
  // Les suites d'une permission.
  if (last?.type === "permissionExil" || last?.type === "playExiledThisTurn" || last?.type === "playExiledFree") {
    if (/^(?:mana of any type can be spent|you may spend mana as though it were mana of any color) to cast (?:spells this way|a spell this way|those spells|that spell|them|it)$/i.test(s)) {
      if (/any type/i.test(s)) last.anyType = true;
      else last.anyColor = true;
      return true;
    }
  }
  // Outrageous Robbery : « If you cast a spell this way, you may spend mana as though it were mana of any type to cast it. »
  if ((last?.type === "permissionExil" || last?.type === "playExiledFree") && (m = /^if you cast a spell this way, you may spend mana as though it were mana of any (type|color) to cast it$/i.exec(s))) {
    if (/type/i.test(m[1]!)) last.anyType = true;
    else last.anyColor = true;
    return true;
  }
  if (last?.type === "permissionExil") {
    if ((m = /^(?:a|each) spell cast this way costs \{(\d+)\} (more|less) to cast$/i.exec(s) ?? /^spells you cast this way cost \{(\d+)\} (more|less) to cast$/i.exec(s))) {
      last.costMore = parseInt(m[1]!, 10) * (/more/i.test(m[2]!) ? 1 : -1);
      return true;
    }
    if (/^each land played this way enters tapped$/i.test(s)) {
      last.landsTapped = true;
      return true;
    }
    if (/^if (?:that spell|a spell cast this way) would be put into (?:a|your|its owner's|their) graveyard, exile it instead$/i.test(s)) {
      last.exileInstead = true;
      return true;
    }
  }

  // « You may look at that card for as long as it remains exiled. » (Intet) : exilée face cachée par soi, on peut déjà la regarder (406.3).
  if (/^you may look at (?:that card|it|those cards|them) for as long as (?:it remains|they remain) exiled$/i.test(s) && last && "faceDown" in last && last.faceDown) return true;

  // « Choose a nonland card exiled this way. » (Author of Shadows)
  if ((m = /^choose an? (.+?) card (?:exiled this way|from among them|from among those cards)$/i.exec(s)) && rangExil(c) >= 0) {
    const f = filtreDe(m[1]!);
    if (!f) return false;
    result.effects.push({ type: "chooseExiledOne", filter: f });
    return true;
  }

  // Copies : « Copy it. You may cast the copy without paying its mana cost. »
  if (lireCopiesLancees(c)) return true;

  // Emet-Selch, Quistis Trepe, Tinybones : « you may cast target … card from … graveyard » sans durée : pendant la résolution, en payant son coût (608.2g).
  if ((m = /^(?:you may )?cast (target .+? card(?: with [^,.]+?)?) from (your|a|that player's) graveyard(, and mana of any type can be spent to cast that spell)?$/i.exec(s))) {
    const chezLui = /^that/i.test(m[2]!);
    const filter = parseGraveyardTarget(`${m[1]!} from ${chezLui ? "a" : m[2]!} graveyard`);
    if (!filter || (filter.types.length === 1 && filter.types[0] === "land")) return false;
    const n = c.target({ label: `${graveyardLabel(filter)}${chezLui ? " (du joueur blessé)" : ""}`, graveyard: filter, ...(chezLui ? { eventPlayer: true } : {}) });
    result.effects.push({ type: "castGraveyardFree", target: n, pay: true, ...(m[3] ? { anyType: true } : {}) });
    return true;
  }

  const permission = lirePermission(s);
  if (permission) {
    if (permission.from === "thisWay" && rangExil(c) < 0) return false;
    // « Otherwise, you may cast it … » : sûr seulement après « If it's a land card, … » (un lancer exclut déjà les terrains).
    if (/^otherwise\b/i.test(s) && !(permission.castOnly && /^if (?:it's|that card is) a land card, /i.test(sentences[c.index - 1] ?? ""))) return false;
    // Ce qu'une permission donnée au propriétaire ne dit pas ici : « that player / they » = le joueur de l'événement.
    // « you may exile that card … If you do, you may play that card … » : la condition est l'exil lui-même (sans carte exilée, rien à jouer).
    if (/^if you do\b/i.test(s) && rangExil(c) !== result.effects.length - 1) return false;
    result.effects.push(permission);
    return true;
  }
  return false;
}

const echapper = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const NOMBRE_COPIES = "(?: (twice|(?:three|four|five|X) times))?(?:, where X is ([^,]+))?";

/**
 * « [You may] copy [la carte exilée | une carte exilée avec la source | une carte de cette main] [N times]. [If you do,] you may cast [the copy | any number of the copies | up to N of the
 * copies] [without paying …]. » (707.12). Renoncer à copier revient à renoncer à lancer la copie : un seul choix, celui du lancer.
 */
function lireCopiesLancees(c: Lecture): boolean {
  const { result, sentences, followUps } = c;
  const s = c.s;
  let m: RegExpExecArray | null;
  const suivante = (sentences[c.index + 1] ?? "").replace(/\.$/, "");
  // Eye of the Storm : « Then that player copies each instant or sorcery card exiled with ~. For each copy, the player may cast the copy … »
  const autre = /^(?:then )?that player copies (each .+? card) exiled with ~$/i.exec(s);
  if (autre && /^for each copy, (?:the|that) player may cast the copy without paying its mana cost$/i.test(suivante)) {
    const filter = filtreDe(autre[1]!.replace(/^each /i, ""));
    if (!filter) return false;
    followUps.push(new RegExp(`^${echapper(suivante)}$`, "i"));
    result.effects.push({ type: "castCopies", from: "exiledWith", who: "event", filter });
    return true;
  }
  m = new RegExp(
    `^(?:then |if you do, |for each card exiled this way, )?(you may )?copy (?:(it|them|that card|those(?: exiled)? cards|the exiled cards?|each of them|each of those cards|each card exiled this way)|(?:each card|the card) exiled with ~|(a card exiled with ~)|an? ([a-z ]+? card) in it)${NOMBRE_COPIES}$`,
    "i",
  ).exec(s);
  if (!m) return false;
  const main = m[4];
  const revelee = result.targets.reduce((acc, t, i) => (t.player ? i : acc), -1);
  if (main && (revelee < 0 || !result.effects.some((e) => e.type === "revealHand"))) return false;
  const from = main ? { mainDe: revelee } : m[2] ? ("thisWay" as const) : ("exiledWith" as const);
  if (from === "thisWay" && rangExil(c) < 0 && !/^the exiled card$/i.test(m[2]!)) return false;
  const next = m[1] ? suivante.replace(/^if you do, /i, "") : suivante;
  const k = /^(?:then )?(?:you may )?cast (?:the copy|the copies|(any number of|up to (\w+) of) (?:the copies|spells (?:with total mana value (\w+) or less )?from among the copies))( if able)?(?: (?:(without paying (?:its|their) mana costs?)|by paying (\{[^ ]+\}) rather than paying (?:its|their) mana costs?))?$/i.exec(next);
  if (!k || (!/^(?:then )?you may /i.test(next) && !k[4])) return false;
  const max = k[2] ? amount(k[2]) : undefined;
  if (max !== undefined && typeof max !== "number") return false;
  let totalMv: Amount | undefined;
  if (k[3]) totalMv = /^X$/.test(k[3]) ? "X" : amount(k[3]);
  let nombre: Amount | undefined;
  if (m[5]) {
    const q = m[6] ? quantityOf(m[6], -1) : /^X/.test(m[5]) ? ("X" as const) : /^twice$/i.test(m[5]) ? 2 : amount(m[5].replace(/ times$/i, ""));
    if (q === null) return false;
    nombre = q;
  } else if (m[6]) return false;
  const filter = main ? filtreDe(main) : undefined;
  if (filter === null) return false;
  // « the exiled card » sans exil dans la résolution : celle que la source a exilée (607.2a : Surge to Victory, Massimo, Isochron Scepter).
  const pool = from === "thisWay" && rangExil(c) < 0 ? "exiledWith" : from;
  const effect: Extract<Effect, { type: "castCopies" }> = { type: "castCopies", from: pool, ...(m[3] || main ? { une: true as const } : {}), ...(nombre !== undefined ? { nombre } : {}), ...(max !== undefined ? { max } : {}), ...(filter ? { filter } : {}), ...(k[6] ? { altCost: k[6] } : k[5] ? {} : { pay: true }), ...(totalMv !== undefined ? { totalMv } : {}), ...(/^(?:then )?cast /i.test(next) ? { must: true } : {}) };
  const after = /^if you do, (.+)$/i.exec((sentences[c.index + 2] ?? "").replace(/\.$/, ""));
  followUps.push(new RegExp(`^${echapper(suivante)}$`, "i"));
  if (after) {
    const effects = effetsSimples(`${after[1]!}.`, c.cardName);
    if (!effects) return false;
    effect.ifCast = effects;
    followUps.push(/^if you do, .+$/i);
  }
  result.effects.push(effect);
  return true;
}

/** « [Then] you may exile an artifact or creature card [with mana value 2 or less] from your hand » (empreinte, 702… 607.2a : la carte est liée à la source). */
export const RE_EXIL_DE_MAIN = /^(?:then )?(you may )?exile an? ([a-z, ]+?) card(?: with mana value (?:(\d+)( or less| or greater)?|(X)))? from your hand$/i;

function lireExilDeMain(c: Lecture): boolean {
  const m = RE_EXIL_DE_MAIN.exec(c.s);
  const f = m ? filtreDe(m[2]!) : null;
  if (!m || !f || f.subtype) return false;
  const n = m[3] ? parseInt(m[3], 10) : 0;
  const filter: PermanentFilter = {
    types: f.types ?? [],
    notTypes: f.notTypes ?? [],
    ...(f.colors ? { colors: f.colors as PermanentFilter["colors"] } : {}),
    ...(m[5] ? { threshold: { stat: "manaValue" as const, cmp: "eq" as const, amount: "X" as const } } : m[3] ? (/less/i.test(m[4] ?? "") ? { maxManaValue: n } : { threshold: { stat: "manaValue" as const, cmp: m[4] ? ("ge" as const) : ("eq" as const), amount: n } }) : {}),
  };
  c.result.effects.push({ type: "imprint", notTypes: [], filter, ...(m[1] ? { optional: true as const } : {}) });
  return true;
}

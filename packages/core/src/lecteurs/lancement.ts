/**
 * Les déclencheurs de lancement (601.2i, « whenever … casts a spell ») : ce que les autres lecteurs ne lisent pas, en dernier recours
 *
 * Entrées, qui ne changent jamais une lecture existante :
 *   - `reecrireLigneLancement` (la ligne entière d'un déclencheur) : ce que l'événement nomme et que l'effet reprend ;
 *   - `corpsLancement` (corps d'un déclencheur) : la même chose dite autrement (`REECRITURES`), puis les corps lus d'un bloc (`lireEntier`) ;
 *   - `lireLancement` (une phrase) : effets propres à cette famille, exécutés par `spell-exec/lancement.ts`.
 * Le filtre du sort lancé est lu par `parseCastFilter` (`triggers-lancer.ts`).
 */
import { permanentLabel, parsePermanentFilter } from "../effects-filters.js";
import { capacitesLisibles } from "../effects-helpers.js";
import { knownKeyword } from "../effects-support.js";
import { parseSpellEffects } from "../effects.js";
import type { Amount, Effect, PermanentFilter, SpellEffects } from "../effects-types.js";
import { NUMBER_WORDS } from "../text.js";
import { quantityOf } from "../effects-variable.js";
import { parseXValue } from "../statics.js";
import type { Lecture } from "./contexte.js";

type Corps = { effects: SpellEffects; optional: boolean };
type LireCorps = (texte: string) => (Corps & Record<string, unknown>) | null;
type Reecriture = [RegExp, string | ((...a: string[]) => string)];

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const complet = (lu: SpellEffects): boolean => lu.unknown.length === 0 && (lu.effects.length > 0 || !!lu.modes);
const JUSQUA = "until end of turn";

/** La ligne du déclencheur, condition comprise. */
const LIGNES: Reecriture[] = [
  // Quirion Dryad, Sarkhan's Unsealing, Kiora, Lady Loki : une énumération, dont les virgules ne finissent pas l'événement.
  [/^(Whenever you cast (?:an?|your first) (?:[a-z]+ )*spell (?:that's|with power|with) )((?:[a-z0-9]+, )+)or ([^,]+), /i, (_, debut, liste, fin) => `${debut!}${liste!.replace(/, /g, " or ")}${fin!}, `],
  [/^(Whenever you cast (?:an?|your first) )((?:[A-Za-z]+, )+)or ([A-Z][a-z]+ spell\b)/, (_, debut, liste, fin) => `${debut!}${liste!.replace(/, /g, " or ")}${fin!}`],
  // The Fantastic Four.
  [/^(When(?:ever)? [^"•—]*?\bcast an? (?:[a-z]+ )?spell with power), toughness, or mana value (\d+), /i, "$1 or toughness or mana value $2, "],
  // Rose Noble.
  [/^(Whenever you cast an? [A-Z][a-z]+ spell or) (creature spell with doctor's companion, )/, "$1 a $2"],
  // Vance's Blasting Cannons.
  [/^(Whenever you cast your (?:second|third|fourth) spell) in a turn, /i, "$1 each turn, "],
  // Speedball : l'événement ne nomme que la source.
  [/^(Whenever a player casts a spell that targets ~, )(?:he|she) gets /i, "$1~ gets "],
  // Vengevine : « the second creature spell you cast this turn ».
  [/^Whenever you cast a spell, if it's the (second|third) (creature|noncreature) spell you cast this turn, /i, "Whenever you cast your $1 $2 spell each turn, "],
  // Captured by the Consulate : les cibles d'un sort ne changent pas en nombre une fois choisies (115.7).
  [/^(Whenever an? (?:opponent|player) casts a spell), if it has a single target, /i, "$1 with a single target, "],
  // The Fantastic Four : le nom de la carte est un pluriel.
  [/^When ~ enter and whenever /i, "When ~ enters and whenever "],
  [/^(When ~ enters and whenever [^"]*?• )~ deal (?=\d)/i, "$1~ deals "],
  // Orvar : ce que le sort cible ne change pas entre le lancement et la capacité mise sur la pile.
  [/^(Whenever you cast an instant or sorcery spell), if it (targets one or more other permanents you control), /i, "$1 that $2, "],
  // Pollywog Symbiote : un mot-clé du sort ne change pas entre le lancement et la résolution.
  [/^(Whenever you cast an? [a-z ]*spell), if it has (mutate|convoke|cascade), /i, "$1 with $2, "],
];

export const reecrireLigneLancement = (ligne: string): string => (/\bcasts? |^When ~ enter /i.test(ligne) ? LIGNES.reduce((x, [re, par]) => x.replace(re, par as string), ligne) : ligne);

const NUM = "one|two|three|four|five|six|seven|eight|nine|ten";

/** Le corps, dit comme les lecteurs l'attendent. */
const REECRITURES: Reecriture[] = [
  // --- Le sort de l'événement ---
  // Presence of the Master.
  [/^counter it(?=\.?$)/i, "counter that spell"],
  [/^that spell (deals damage to each opponent equal to )/i, "it $1"],
  [/\bthat spell's power is (\d+) or greater\b/gi, "that creature's power is $1 or greater"],
  [/\bwhere X is (?:the spell's mana value|the mana value of that spell)\b/gi, "where X is that spell's mana value"],
  [/\bwith mana value less than X from among them\b/i, "with lesser mana value from among them"],
  [/^(you lose life equal to )its mana value\b/i, "$1that spell's mana value"],
  // --- Deux ordres d'une même phrase, l'un après l'autre (608.2c) ---
  [/^~ becomes an artifact creature and gets (\S+) until end of turn\b/i, `~ becomes an artifact creature ${JUSQUA}. ~ gets $1 ${JUSQUA}`],
  [/^(put a \+1\/\+1 counter on ~) and (?:he|she|it|~) (gains [a-z ]+ until end of turn)\b/i, "$1. ~ $2"],
  [/^(~ gets \S+ until end of turn) and (deals \d+ damage to [^.]+)/i, "$1. ~ $2"],
  [/(~) also (gains [a-z ]+ until end of turn)\b/i, "$1 $2"],
  [/^(put a \+1\/\+1 counter on each legendary creature you control\. )They (gain [a-z ]+ until end of turn)\b/i, "$1Those creatures $2"],
  // Sauron, the Lord of the Rings.
  [/^(amass Orcs \d+), (mill \w+ cards), then return (an? .+? card from your graveyard to the battlefield)\b/i, (_, a, b, d) => `${a!}. ${cap(b!)}. Then return ${d!}`],
  // --- Marqueurs de la source, puis ce qu'elle devient ---
  [new RegExp(`\\bThen if (?:~ has|there are) (${NUM}) or more ([a-z]+) counters on (?:~|it), remove (?:them|those counters|those \\w+ counters) and transform (?:it|~)`, "i"), (_, n, k) => `Then if ~ has ${n!} or more ${k!} counters on it, remove all ${k!} counters from ~ and transform ~`],
  [new RegExp(`\\bThen if (?:~ has|there are) (${NUM}) or more ([a-z]+) counters on (?:~|it), you may remove (?:them|those counters) and transform (?:it|~)`, "i"), (_, n, k) => `Then if ~ has ${n!} or more ${k!} counters on it, you may remove all ${k!} counters from ~. If you do, transform ~`],
  [new RegExp(`\\bThen if (?:~ has|there are) (${NUM}) or more ([a-z]+) counters on (?:~|it), remove those counters and it deals`, "i"), (_, n, k) => `Then if ~ has ${n!} or more ${k!} counters on it, remove all ${k!} counters from ~ and ~ deals`],
  [new RegExp(`\\bThen if there are (${NUM}) or more ([a-z]+) counters on it, sacrifice it\\b`, "i"), (_, n, k) => `Then if ~ has ${n!} or more ${k!} counters on it, sacrifice ~`],
  [/(~ deals damage equal to the number of [a-z]+ counters on) it\b/i, "$1 ~"],
  // Torgal, Runadi.
  [/^that creature enters with an additional \+1\/\+1 counter on it for each (.+)$/i, (_, q) => `that creature enters with X additional +1/+1 counters on it, where X is the number of ${q!.replace(/\bDog and\/or Wolf\b/, "Dogs and/or Wolves")}`],
  // --- Divers ---
  // Speedball : l'effet propose lui-même de changer ou non chaque cible (115.7d).
  [/\. You may (choose new targets for that spell)\b/, (_, a) => `. ${cap(a!)}`],
  // Gandalf the Grey : « engager, dégager ou ne rien faire » est déjà le choix de l'effet.
  [/(• )You may tap or untap target permanent\b/, "$1Tap or untap target permanent"],
  // Hullbreaker Horror : « opponentControls » d'un sort veut dire « que tu ne contrôles pas ».
  [/\b(return target spell) you don't control\b/i, "$1 an opponent controls"],
  // Mentor's Guidance.
  [/^(copy it if you control an? )((?:[A-Za-z]+, )+)or ([A-Z][a-z]+)(?=\.?$)/i, (_, a, l, z) => `${a!}${l!.replace(/, /g, " or ")}${z!}`],
  // Gale.
  [/\bIf a spell cast from your graveyard this way would be put\b/, "If that spell would be put"],
  // Noyan Dar : la condition porte sur ce que le joueur a fait des marqueurs.
  [/^((?:you may )?put) three \+1\/\+1 counters on (target land you control)\. If you do, that land becomes a (\d+\/\d+ [A-Z][a-z]+) creature with haste that's still a land\b/i, "$1 three +1/+1 counters on $2. That land becomes a $3 creature with haste. It's still a land"],
  [/^change the target to enchanted creature if able\b/i, "change the target of that spell to enchanted creature"],
  // Pure Reflection.
  [/\bThen (that player creates an X\/X white Reflection creature token)/i, (_, a) => cap(a!)],
];

/** Les relectures en cours : un corps réécrit une fois ne l'est plus par ses propres relectures. */
let profondeur = 0;

export function corpsLancement(texte: string, parse: LireCorps): ReturnType<LireCorps> {
  if (profondeur >= 2) return null;
  profondeur++;
  try {
    const reecrit = REECRITURES.reduce((x, [re, par]) => x.replace(re, par as string), texte);
    if (reecrit !== texte) {
      const lu = parse(reecrit);
      if (lu && complet(lu.effects)) return lu;
    }
    return lireEntier(reecrit, parse);
  } finally {
    profondeur--;
  }
}

const corps = (effects: Effect[], optional = false): Corps => ({ effects: { targets: [], effects, unknown: [] }, optional });

/** Corps lus d'un bloc. */
function lireEntier(texte: string, parse: LireCorps): ReturnType<LireCorps> {
  const s = texte.replace(/\.$/, "");
  const complete = (t: string) => {
    const lu = parse(cap(t).replace(/\.?$/, "."));
    return lu && complet(lu.effects) ? lu : null;
  };
  /** Les effets d'une phrase sans cible, ni choix à annoncer. */
  const effetsDe = (t: string): Effect[] | null => {
    const lu = complete(t);
    return lu && !lu.optional && !lu.effects.modes && lu.effects.targets.length === 0 && Object.keys(lu).every((k) => ["effects", "optional"].includes(k)) ? lu.effects.effects : null;
  };
  let m: RegExpExecArray | null;
  // Dovescape, Pure Reflection : l'effet sur le sort ou la table, puis ce que crée le joueur de l'événement.
  if ((m = /^([^."]+)\. (That player creates [^."]+)$/i.exec(s))) {
    const [a, b] = [effetsDe(m[1]!), effetsDe(m[2]!)];
    if (a && b) return corps([...a, ...b]);
  }
  // Rashmi and Ragavan : la carte pas lancée tout de suite reste jouable ce tour-ci.
  if ((m = /^(exile the top card of target opponent's library) and (create a Treasure token)\. Then you may cast the exiled card (without paying its mana cost if it's a spell with .+?)\. If you don't cast it this way, you may cast it this turn$/i.exec(s))) {
    const lu = complete(`${m[1]!}. ${cap(m[2]!)}. You may cast that card ${m[3]!}`);
    const lancer = lu?.effects.effects.at(-1);
    return lu && lancer?.type === "castFree" ? { ...lu, effects: { ...lu.effects, effects: [...lu.effects.effects.slice(0, -1), { ...lancer, ifNotCast: [{ type: "playExiledThisTurn", castOnly: true }] }] } } : null;
  }
  // Sphinx-Bone Wand : la cible est choisie en mettant la capacité sur la pile (603.3d), les deux effets dépendent du même « you may ».
  if ((m = /^you may (put an? [a-z]+ counter on ~)\. If you do, (~ deals damage equal to the number of [a-z]+ counters on ~ to any target)$/i.exec(s))) {
    const lu = complete(`${m[1]!}. ${m[2]!}`);
    return lu && { ...lu, optional: true };
  }
  // Counterbalance, Powerbalance (701.20 : la révélation est facultative, la suite ne l'est pas).
  if (/^you may reveal the top card of your library\. If you do, counter that spell if it has the same mana value as the revealed card$/i.test(s)) return corps([{ type: "comparerLeDessus", sur: "valeur", alors: [{ type: "counterTriggering" }] }], true);
  if (/^you may reveal the top card of your library\. If you do, you may cast that card without paying its mana cost if the two spells have the same mana value$/i.test(s)) return corps([{ type: "comparerLeDessus", sur: "valeur", alors: [{ type: "castFree", from: "libraryTop", count: 1, reveal: true, filter: {} }] }], true);
  // Swindler's Scheme.
  if (/^you may reveal the top card of your library\. If it shares a card type with that spell, counter that spell and that opponent may cast the revealed card without paying its mana cost$/i.test(s)) return corps([{ type: "comparerLeDessus", sur: "type", alors: [{ type: "counterTriggering" }, { type: "preterLeDessus" }] }], true);
  // Gandalf, Westward Voyager.
  if ((m = /^each opponent reveals the top card of their library\. If any of those cards shares a card type with that spell, copy that spell, you may choose new targets for the copy, and (each opponent draws a card)\. Otherwise, (you draw a card)$/i.exec(s))) {
    const eux = effetsDe(m[1]!);
    const toi = effetsDe(m[2]!);
    return eux && toi && corps([{ type: "comparerLeDessus", adversaires: true, sur: "type", alors: [{ type: "copySpell", newTargets: true }, ...eux], sinon: toi }]);
  }
  // Possibility Storm.
  if (/^that player exiles it, then exiles cards from the top of their library until they exile a card that shares a card type with it\. That player may cast that card without paying its mana cost\. Then they put all cards exiled with ~ on the bottom of their library in a random order$/i.test(s)) return corps([{ type: "tempeteDeSorts" }]);
  // Lady Loki.
  if (/^exile it, then exile cards from the top of your library until you exile a nonland card\. ~ deals damage to each opponent equal to the difference between that spell's mana value and that nonland card's mana value\. You may cast that card without paying its mana cost$/i.test(s)) return corps([{ type: "exilerEtBlesserSelonEcart" }]);
  // Horn of Plenty : la suite de ce qui est payé est une capacité retardée de ce joueur (603.7).
  if ((m = /^they may pay ((?:\{[^}]+\})+)\. If the player does, they draw a card at the beginning of the next end step$/i.exec(s))) {
    const lu = complete(`that player may pay ${m[1]!}. If the player does, that player draws a card`);
    const apres = effetsDe("that player draws a card at the beginning of the next end step");
    if (!lu || !apres || lu.effects.effects.filter((e) => e.type === "draw").length !== 1) return null;
    return { ...lu, effects: { ...lu.effects, effects: lu.effects.effects.flatMap((e): Effect[] => (e.type === "draw" ? apres.map((x) => ({ ...x, ...(e.ifPaid !== undefined ? { ifPaid: e.ifPaid } : {}) }) as Effect) : [e])) } };
  }
  // Heartwood Storyteller, Standstill.
  if (/^each of that player's opponents may draw a card$/i.test(s)) return corps([{ type: "commeJoueur", who: "adversairesDeLui", facultatif: "piocher une carte ?", effets: [{ type: "draw", who: "you", count: 1 }] }]);
  if ((m = new RegExp(`^sacrifice ~\\. If you do, each of that player's opponents draws (${NUM}) cards$`, "i").exec(s))) {
    const lu = complete("sacrifice ~. If you do, draw a card");
    const suite = lu?.effects.effects.at(-1);
    if (!lu || suite?.type !== "reflexive" || suite.effects.effects.length !== 1) return null;
    const pioche: Effect = { type: "draw", who: "adversairesDeLui", count: NUMBER_WORDS[m[1]!.toLowerCase()]! };
    return { ...lu, effects: { ...lu.effects, effects: [...lu.effects.effects.slice(0, -1), { ...suite, effects: { ...suite.effects, effects: [pioche] } }] } };
  }
  // Mindmoil, Arjun.
  if (/^put the cards in your hand on the bottom of your library in any order, then draw that many cards$/i.test(s)) return corps([{ type: "wheelHand", who: "you" }]);
  // Master of Winds : au choix, à la résolution (608.2d).
  if ((m = /^(?:you may )?have ~'s base power and toughness become (\d+\/\d+) or (\d+\/\d+) until end of turn$/i.exec(s))) {
    const options = [m[1]!, m[2]!].map((pt) => ({ label: pt, effets: effetsDe(`~ has base power and toughness ${pt} until end of turn`) }));
    return options.every((o) => o.effets) ? corps([{ type: "choixDuJoueur", who: "you", options: options as { label: string; effets: Effect[] }[], ...(/^you may/i.test(s) ? { passer: true as const } : {}) }]) : null;
  }
  // Shackle Slinger : la cible telle qu'elle est à la résolution (608.2h).
  if ((m = /^choose target creature (an opponent controls|you don't control)\. If it's tapped, put a stun counter on it\. Otherwise, tap it$/i.exec(s))) {
    const lu = complete(`put a stun counter on target creature ${m[1]!}. Tap that creature`);
    if (!lu || lu.effects.effects.length !== 2) return null;
    const [marqueur, engager] = lu.effects.effects as [Effect, Effect];
    // Le marqueur d'abord : il ne change pas si la créature est engagée.
    return { ...lu, effects: { ...lu.effects, effects: [{ ...(marqueur as object), ifTargetIs: { target: 0, tapped: true } } as unknown as Effect, { ...(engager as object), ifTargetIs: { target: 0, tapped: true, not: true } } as unknown as Effect] } };
  }
  // The Lord of Pain : « another » : pas le joueur qui a lancé le sort.
  if ((m = /^choose another target player\. ~ deals damage equal to (that spell's mana value) to the chosen player$/i.exec(s))) {
    const lu = complete(`~ deals damage equal to ${m[1]!} to target player`);
    return lu && lu.effects.targets.length === 1 ? { ...lu, effects: { ...lu.effects, targets: [{ ...lu.effects.targets[0]!, label: "autre joueur que celui qui a lancé le sort", saufEvenement: true }] } } : null;
  }
  // Loki, God of Lies.
  if (/^gain control of that creature until end of turn\. If it's your turn, untap that creature and it gains haste until end of turn$/i.test(s)) {
    const lu = effetsDe("gain control of that creature until end of turn. Untap that creature. It gains haste until end of turn");
    const e = lu?.length === 1 ? lu[0]! : undefined;
    if (e?.type !== "takeControl") return null;
    const { untap: _u, haste: _h, ...sansSuite } = e;
    const tour = { kind: "self", state: "yourTurn" } as const;
    return corps([{ ...e, ifCond: tour }, { ...sansSuite, ifCond: { kind: "not", cond: tour } }] as Effect[]);
  }
  // Orvar : un des permanents ciblés, choisi à la résolution.
  if (/^create a token that's a copy of one of those permanents$/i.test(s)) return corps([{ type: "copierUneCibleDuSort" }]);
  // Cori-Steel Cutter.
  if ((m = /^(create an? [^."]+? creature token(?: with [a-z ]+)?)\. You may attach ~ to it$/i.exec(s))) {
    const lu = effetsDe(m[1]!);
    return lu && corps([...lu, { type: "attacherSourceAuJeton" }]);
  }
  // Ms. Marvel : une capacité gagnée n'est pas une CDA (604.3) : force de base recalculée en continu, couche 7b.
  if ((m = /^([^."]+)\. Until end of turn, ~ gains "~'s base power is equal to (the number of [^"]+?)\.?"$/i.exec(s))) {
    const avant = effetsDe(m[1]!);
    const compte = parseXValue(m[2]!);
    return avant && compte && corps([...avant, { type: "devientEnPlus", sur: "source", forme: { base: { compte, forceSeule: true } } }]);
  }
  // Kellan, the Kid.
  if ((m = /^you may cast a permanent spell with equal or lesser mana value from your hand without paying its mana cost\. If you don't, you may (put a land card from your hand onto the battlefield)$/i.exec(s))) {
    const terrain = effetsDe(m[1]!);
    return terrain && corps([{ type: "castFree", from: "hand", filter: { notTypes: ["land", "instant", "sorcery"], mv: { cmp: "le", amount: { q: { eventSpell: "manaValue" } } } }, ifNotCast: [{ type: "commeJoueur", who: "you", facultatif: "mettre une carte de terrain de ta main sur le champ de bataille ?", effets: terrain }] }]);
  }
  // Wumpus Aberration.
  if ((m = /^(target opponent) may (put a creature card from their hand onto the battlefield)$/i.exec(s))) {
    const lu = effetsDe(m[2]!.replace("their", "your"));
    return lu && { ...corps([{ type: "commeJoueur", who: { target: 0 }, facultatif: "mettre une carte de créature de ta main sur le champ de bataille ?", effets: lu }]), effects: { targets: [{ label: "adversaire", player: true, opponent: true }], effects: [{ type: "commeJoueur", who: { target: 0 }, facultatif: "mettre une carte de créature de ta main sur le champ de bataille ?", effets: lu }], unknown: [] } };
  }
  // Herigast.
  if ((m = /^you may exile your hand\. If you do, (.+)$/i.exec(s))) {
    const suite = effetsDe(m[1]!);
    return suite && corps([{ type: "exilerSaMain" }, ...suite], true);
  }
  // Spinerock Tyrant : la copie, puis les deux sorts.
  if ((m = /^you may copy it\. If you do, those spells gain (wither|lifelink|deathtouch)\. You may choose new targets for the copy$/i.exec(s))) return corps([{ type: "copySpell", newTargets: true }, { type: "donnerAuSort", mots: [cap(m[1]!.toLowerCase())], copies: true }], true);
  // Hullbreaker Horror (700.2d : zéro ou un mode).
  if ((m = /^choose up to one — (•.+)$/is.exec(s))) {
    const lu = complete(`choose one — ${m[1]!}`);
    return lu?.effects.modes ? { ...lu, effects: { ...lu.effects, modes: { ...lu.effects.modes, min: 0, aucun: true } } } : null;
  }
  return null;
}

/** « Knight creature with first strike », « Illusion creature with flying and "…" » : ce que la source devient, sans durée (611.2c). */
function devientCreature(c: Lecture, m: RegExpExecArray): boolean {
  const keywords: string[] = [];
  const abilities: string[] = [];
  let forme: { power?: number; toughness?: number; ptX?: true; ptFrom?: Amount } = m[1] ? { power: parseInt(m[1], 10), toughness: parseInt(m[2]!, 10) } : {};
  let couleurs = false;
  const reste = m[4] ?? "";
  const force = /^power and toughness each equal to (.+)$/i.exec(reste);
  if (force) {
    const q = quantityOf(force[1]!, -1);
    if (q === null || m[1]) return false;
    forme = { ptX: true, ptFrom: q };
  } else if (reste) {
    const textes: string[] = [];
    const masque = reste.replace(/"([^"]*)"/g, (_, t: string) => `§${textes.push(t.replace(/~/g, "this permanent").replace(/^t/, "T").replace(/\.?$/, ".")) - 1}`);
    for (const mot of masque.split(/, and |, | and /)) {
      const texte = /^§(\d+)$/.exec(mot);
      if (texte) abilities.push(textes[Number(texte[1])]!);
      else if (/^protection from each of that spell's colors$/i.test(mot)) couleurs = true;
      else if (/^protection from (?:white|blue|black|red|green)$/i.test(mot) || knownKeyword(mot.toLowerCase())) keywords.push(mot.toLowerCase());
      else return false;
    }
    if (abilities.length > 0 && !capacitesLisibles(abilities)) return false;
  }
  if (!m[1] && !forme.ptX) return false;
  c.result.effects.push({ type: "animate", self: true, ...forme, keywords, types: ["Creature"], subtypes: [m[3]!], setTypes: true, duration: "forever", ...(abilities.length > 0 ? { abilities } : {}), ...(couleurs ? { protectionDesCouleursDuSort: true } : {}) });
  return true;
}

/** Phrases que rien d'autre ne lit (dernier recours de `parseSpellEffects`). */
export function lireLancement(c: Lecture, phrase: string): boolean {
  const { result } = c;
  const pousser = (...e: Effect[]): true => {
    result.effects.push(...e);
    return true;
  };
  const p = phrase.replace(/\.$/, "");
  let m: RegExpExecArray | null;
  // Les enchantements endormis (Hidden, Opal, Veiled) : « ~ becomes a 3/3 Knight creature with first strike » ; plus un enchantement (205.1a).
  if ((m = /^~ becomes an? (?:(\d+)\/(\d+) )?([A-Z][a-z]+) creature(?: with (.+))?$/.exec(cap(p))) && devientCreature(c, m)) return true;
  if ((m = /^(?:that spell|it) gains ((?:deathtouch|lifelink|wither|infect|sunburst|bloodthirst \d+)(?: and (?:deathtouch|lifelink))?)$/i.exec(p))) return pousser({ type: "donnerAuSort", mots: m[1]!.split(" and ").map((k) => cap(k.toLowerCase())) });
  if (/^that spell gains rebound$/i.test(p)) return pousser({ type: "grantReboundEvent" });
  if (/^(?:you may )?choose new targets for that spell$/i.test(p)) return pousser({ type: "reciblerLeSort" });
  if (/^change the target of that spell to enchanted creature$/i.test(p)) return pousser({ type: "reciblerLeSort", hote: true });
  // Lilah : la suite « If you do, it becomes plotted » complète le remplacement (702.170c).
  const dernier = result.effects.at(-1);
  if (/^if you do, it becomes plotted$/i.test(p) && dernier?.type === "exileEventSpellOnResolve" && !dernier.revient) {
    result.effects.splice(-1, 1, { type: "exilerEnSeResolvant", complot: true });
    return true;
  }
  if ((m = new RegExp(`^exile that card with (an?|${NUM}) ([a-z]+) counters? on it instead of putting it into your graveyard as it resolves$`, "i").exec(p))) return pousser({ type: "exilerEnSeResolvant", marqueurs: { kind: m[2]!.toLowerCase(), n: /^an?$/i.test(m[1]!) ? 1 : NUMBER_WORDS[m[1]!.toLowerCase()]! } });
  if (/^then if the exiled card doesn't have suspend, it gains suspend$/i.test(p) && dernier?.type === "exilerEnSeResolvant" && dernier.marqueurs?.kind === "time") {
    dernier.suspension = true;
    return true;
  }
  // Goliath Daydreamer.
  if ((m = /^(?:you may )?cast a spell from among cards you own in exile with ([a-z]+) counters on them without paying its mana cost$/i.exec(p))) return pousser({ type: "castFree", from: "exil", marqueur: m[1]!.toLowerCase(), filter: {} });
  // Vial Smasher : le joueur tiré au hasard par la phrase d'avant.
  if ((m = /^~ deals damage equal to (.+?) to that player or a planeswalker that player controls$/i.exec(p)) && dernier?.type === "adversaireAuHasard") {
    const montant = quantityOf(m[1]!, -1);
    if (montant === null) return false;
    return pousser({ type: "blesserJoueurOuPlaneswalker", who: "event", montant });
  }
  // Jenson Carthalion ; Toph, Dathon : le sort de l'événement.
  if ((m = /^if (?:that spell|it) (?:was (all colors)|is an? ([A-Z][a-z]+))(?: spell)?, (.+)$/i.exec(p.replace(/^if it's an? /i, "if it is a "))) && (m[1] || /^[A-Z]/.test(m[2]!))) {
    const debut = result.effects.length;
    // Toph : « that land » est la cible de la phrase d'avant.
    const surLaCible = new RegExp(`^put an additional (\\+1/\\+1) counter on that land$`, "i").exec(m[3]!);
    const cible = result.targets.length - 1;
    // Essence Flux : « if it's a Spirit » parle de la cible, pas d'un sort lancé.
    if (cible >= 0 && !surLaCible) return false;
    if (surLaCible && result.targets[cible]?.permanent) result.effects.push({ type: "counterTarget", target: cible, kind: surLaCible[1]!, count: 1 });
    else {
      const lu = parseSpellEffects(cap(`${m[3]!}.`), "~");
      if (!complet(lu) || lu.modes || lu.targets.length > 0) return false;
      result.effects.push(...lu.effects);
    }
    for (let i = debut; i < result.effects.length; i++) result.effects[i] = { ...result.effects[i]!, ifEventEst: m[1] ? { nbCouleurs: 5 } : { sousType: m[2]! } } as Effect;
    return true;
  }
  // Joyful Stormsculptor : une bataille est défendue par son protecteur (310.8).
  if ((m = /^~ deals (\d+) damage to each opponent and each battle they protect$/i.exec(p))) return pousser({ type: "damageGroup", amount: parseInt(m[1]!, 10), permanents: [{ types: ["battle"], notTypes: [], protegeeParAdversaire: true }], players: "opponents" });
  // Rumbling Aftershocks.
  if ((m = /^(?:you may have ~ deal|have ~ deal|~ deals) damage to any target equal to (the number of times that spell was kicked|1 plus the number of instant and sorcery spells cast before that spell this turn)$/i.exec(p))) {
    const amount: Amount = /kicked$/i.test(m[1]!) ? { q: { eventSpell: "kicks" } } : { q: { eventAmount: true } };
    return pousser({ type: "damage", target: c.target({ label: "n'importe quelle cible", player: true, permanent: { types: ["creature", "planeswalker", "battle"], notTypes: [] } }), amount });
  }
  // Lozhan.
  if ((m = /^~ deals damage equal to (.+?) to any target that isn't a commander$/i.exec(p))) {
    const amount = quantityOf(m[1]!, -1);
    if (amount === null) return false;
    return pousser({ type: "damage", target: c.target({ label: "n'importe quelle cible sauf un commandant", player: true, permanent: { types: ["creature", "planeswalker", "battle"], notTypes: [], commander: false } }), amount });
  }
  // Anthousa.
  if ((m = new RegExp(`^up to (${NUM}) target lands you control each become (\\d+)/(\\d+) ([A-Z][a-z]+) creatures until end of turn$`, "i").exec(p))) {
    const permanent = parsePermanentFilter("land you control") as PermanentFilter;
    const debut = c.target({ label: permanentLabel(permanent), permanent, anyNumber: true, max: NUMBER_WORDS[m[1]!.toLowerCase()]!, distinct: true });
    c.followUps.push(/^they're still lands$/i);
    return pousser({ type: "animate", target: debut, each: true, power: parseInt(m[2]!, 10), toughness: parseInt(m[3]!, 10), types: ["Creature"], subtypes: [m[4]!], keywords: [] });
  }
  // Harness the Storm ; Gale, Waterdeep Prodigy (608.2g : lancée pendant la résolution, en payant ses coûts).
  if (/^(?:you may )?cast target card with the same name as that spell from your graveyard$/i.test(p)) return pousser({ type: "castGraveyardFree", target: c.target({ label: "carte de ton cimetière du même nom que le sort", graveyard: { types: [], whose: "you", memeNomQueLeSort: true } }), pay: true });
  if (/^(?:you may )?cast up to one target card of the other type from your graveyard$/i.test(p)) return pousser({ type: "castGraveyardFree", target: c.target({ label: "carte de l'autre type (éphémère ou rituel) de ton cimetière", upTo: true, graveyard: { types: ["instant", "sorcery"], whose: "you", autreTypeQueLeSort: true } }), pay: true });
  return false;
}

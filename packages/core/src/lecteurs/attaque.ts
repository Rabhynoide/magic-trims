/**
 * Les déclarations d'attaquants (508) : ce que les autres lecteurs ne lisent pas, en dernier recours
 *
 * Entrées, qui ne changent jamais une lecture existante :
 *   - `reecrireLigneAttaque` (la ligne entière d'un déclencheur) : « he gets », « attacks a player who controls … », le joueur attaquant ;
 *   - `corpsAttaque` (corps d'un déclencheur) : la même chose dite autrement (`REECRITURES`), « you may have it … », et les groupes nommés par le
 *     combat (`GROUPES` : « those creatures », « each creature defending player controls ») : remplacés par un sous-type convenu, lus par les lecteurs
 *     ordinaires, puis remis à la place de ce sous-type dans l'effet lu ;
 *   - `lireAttaque` (une phrase) : effets propres à cette famille.
 */
import { permanentLabel, parsePermanentFilter } from "../effects-filters.js";
import type { Effect, PermanentFilter, SpellEffects } from "../effects-types.js";
import { NUMBER_WORDS } from "../text.js";
import type { Lecture } from "./contexte.js";

type Corps = { effects: SpellEffects; optional: boolean };
type LireCorps = (texte: string) => (Corps & Record<string, unknown>) | null;
type Reecriture = [RegExp, string | ((...a: string[]) => string)];

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const complet = (lu: SpellEffects): boolean => lu.unknown.length === 0 && (lu.effects.length > 0 || !!lu.modes);
const JUSQUA = "until end of turn";

/** La ligne du déclencheur, condition comprise. */
const LIGNES: Reecriture[] = [
  // Owlbear Cub (508.3e, la qualité du joueur fait partie de l'événement).
  [/^(Whenever [^,]+? attacks a player) who (controls [^,]+), /i, "$1 while defending player $2, "],
  // Curse of Chaos, Jolene : « that attacking player » est le joueur de l'événement quand l'attaque n'est pas comptée par défenseur.
  [/^(Whenever a player attacks (?:enchanted player with|one or more of your opponents)[^"]*?)\bthat attacking player\b/i, "$1that player"],
  [/^(Whenever a player attacks enchanted player with[^"]*?)\bIf the player does\b/i, "$1If they do"],
  // Ever-Watching Threshold.
  [/^(Whenever an opponent attacks), if they attacked you and\/or a planeswalker you control, /i, "$1 you and/or one or more planeswalkers you control, "],
  // Breena, Ellie : par adversaire attaqué, « that attacking player » n'est pas le joueur de l'événement.
  [/^(Whenever a player attacks one of your opponents, [^"]*?)\bthat attacking player\b/i, "$1the attacking player"],
  // Heiko Yamazaki, Norika Yamazaki.
  [/\byou may cast (target [a-z]+ card) from your graveyard this turn\b/i, "choose $1 in your graveyard. You may cast that card this turn"],
  [/^(Whenever an opponent attacks with one or more creatures, [^"]*?)\bthat opponent\b/i, "$1that player"],
];

export const reecrireLigneAttaque = (ligne: string): string => {
  let t = LIGNES.reduce((x, [re, par]) => x.replace(re, par as string), ligne);
  // Killmonger, Luke Cage, Falcon, Ghost-Spider : « he », « she » reprennent la source (l'événement ne parle que d'elle).
  if (/^Whenever ~ [^"]*$/.test(t)) t = LIGNES_DE_SOI.reduce((x, [re, par]) => x.replace(re, par as string), t).replace(/\b(?:he|she) (?=gets |gains |deals )/gi, "~ ").replace(/\breturn (?:him|her) to\b/gi, "return it to").replace(/\b(on|to) (?:him|her)\b(?! owner| hand| controller)/gi, "$1 ~").replace(/\bto (?:his|her) owner's hand\b/gi, "to its owner's hand").replace(/\bif (?:his|her) (power|toughness) is\b/gi, "if ~'s $1 is");
  return t;
};

/** Seulement quand l'événement parle de la source (« Whenever ~ attacks … ») : « it » la reprend. */
const LIGNES_DE_SOI: Reecriture[] = [
  [/, you may have it (?=deal |assign )/i, ", you may have ~ "],
  [/, untap it and (?=all )/i, ", untap ~ and "],
  [/, it (?=doesn't untap during your next untap step|assigns no combat damage this turn and )/i, ", ~ "],
  [/, switch its (?=power and toughness)/i, ", switch ~'s "],
  [/, it (gains [a-z ]+ until end of turn) if (its power|you control)\b/i, (_, a, si) => `, ~ ${a!} if ${si === "its power" ? "~'s power" : si!}`],
  // Level Up (« ~ » est la créature qui a la capacité).
  [/\. Then if it has (power \d+ or greater), /i, (_, p) => `. If ~'s ${p!.replace("power ", "power is ")}, `],
  [/\bIf they do, untap it and\b/, "If they do, untap ~ and"],
];

const COULEUR = "white|blue|black|red|green";

/** Le corps, dit comme les lecteurs l'attendent. */
const REECRITURES: Reecriture[] = [
  // --- Groupes d'attaquants ---
  [/(^|[.,] )attacking ([A-Z][a-z]+s)( you control)? (get|gain) /g, (_, a, type, toi = "", v) => `${a!}all attacking ${type!}${toi} ${v!} `],
  [new RegExp(`^(attacking (?:${COULEUR}) creatures get \\S+) and (attacking (?:${COULEUR}) creatures get \\S+) ${JUSQUA}`, "i"), (_, a, b) => `${a!} ${JUSQUA}. ${cap(b!)} ${JUSQUA}`],
  [new RegExp(`\\bother (${COULEUR}) attacking (creatures)`, "gi"), "other attacking $1 $2"],
  [new RegExp(`\\buntap each other (${COULEUR}) attacking creature you control\\b`, "gi"), "untap all other attacking $1 creatures you control"],
  [/^([A-Z][a-z]+s) you control other than ~ get\b/, "Other $1 you control get"],
  // Captain America, Motivated Pony : les mêmes créatures attaquantes.
  [/\b(on each attacking creature)\. They (gain|get)\b/g, "$1. Attacking creatures $2"],
  [/^(attacking creatures get \S+ until end of turn)\. (If [^,.]+), untap those creatures and they get an additional (\S+) until end of turn\b/i, "$1. $2, untap all attacking creatures. $2, attacking creatures get $3 until end of turn"],
  // --- Joueur défenseur, joueur attaquant ---
  [/\bdeals? X damage to defending player, where X is ([^.]+)/i, "deals damage equal to $1 to defending player"],
  [/\bdeals? damage to defending player equal to the number of ([a-z]+) they control\b/i, "deals damage equal to the number of $1 defending player controls to defending player"],
  [/\bthe number of opponents being attacked\b/gi, "the number of players being attacked"],
  // Breena.
  [/^(the attacking player draws a card) and you (put two \S+ counters on a creature you control)\b/i, (_, a, b) => `${a!}. ${cap(b!)}`],
  [/^you and defending player each draw a card\b/i, "You draw a card. Defending player draws a card"],
  [/^(~ deals|it deals) (.+? to each .+?) that player controls\b/i, "$1 $2 defending player controls"],
  // --- Blessures de combat non infligées ---
  [/^~ (assigns no combat damage this turn) and (defending player|target )/i, (_, a, b) => `~ ${a!}. ${cap(b!)}`],
  [/ and (~ assigns no combat damage this turn)\b/i, ". $1"],
  // --- Deux ordres d'une même phrase, l'un après l'autre (608.2c) ---
  [/^untap ~ and (all [A-Z][a-z]+ you control)\b/, "Untap ~. Untap $1"],
  [/^untap it and it (can't be blocked)\b/i, "Untap that creature. That creature $1"],
  [/^(put a \+1\/\+1 counter on ~)\. Untap it\b/i, "$1. Untap ~"],
  [/^until end of turn, (~ gets \S+) and (creatures you control gain [a-z ]+)(?=\.|$)/i, (_, a, b) => `${a!} ${JUSQUA}. ${cap(b!)} ${JUSQUA}`],
  // --- La créature qui attaque ---
  [/^it (loses [a-z ]+ until end of turn)\b/i, "That creature $1"],
  // Viv Vision, Witch-Maw Nephilim : la condition après l'effet.
  [/(^|\. )(draw a card|~ gains [a-z ]+ until end of turn) if ~'s (power is \d+ or greater)(?=\.|$)/gi, (_, a, effet, si) => `${a!}If ~'s ${si!}, ${effet!}`],
  // --- Jetons ---
  [/\bcreate ((?:[A-Z][\w'-]*)(?: (?:of|the|[A-Z][\w'-]*))*), a (legendary \d+\/\d+ [^.]+? creature token)(?=\.|$)/g, "create a $2 named $1"],
  [/\bcreate a tapped and attacking (\d+\/\d+ [^."]+? creature token) with ("[^"]+")/gi, "create a $1 with $2 that's tapped and attacking"],
  // Echoing Assault, Owlbear Cub.
  [/\b(from among them onto the battlefield tapped and attacking) that player\b/i, "$1"],
  [/\. The token enters tapped and attacking that player\. Sacrifice it\b/i, ". It enters tapped and attacking. Sacrifice it"],
  [/^choose (target .+?)\. (Create a token that's a copy of) that creature\b/i, "$2 $1"],
  // --- Divers ---
  [/^(~ gets \S+) (for each card in your hand) until end of turn\b/i, "$1 until end of turn $2"],
  [/\bIf an? ([A-Z][a-z]+) is attacking, /g, "If an attacking $1 is on the battlefield, "],
  [/\bgain 1 life for each of those creatures\b/i, "gain 1 life for each other creature you control"],
  [/\bThe flashback cost is equal to that card's mana cost\b/i, "The flashback cost is equal to its mana cost"],
  [/\bThen put a \+1\/\+1 counter on that creature for each card you've discarded this turn\b/i, "Put X +1/+1 counters on that creature, where X is the number of cards you've discarded this turn"],
  [/^you may have it (deal damage equal to its power to you) and any target\b/i, "you may have it $1. ~ deals damage equal to its power to any target"],
];

/** Les groupes que nomme le combat : une expression, dite avec un sous-type convenu, puis remise dans l'effet lu. */
const GROUPES: [RegExp, (m: RegExpExecArray) => string | PermanentFilter | null][] = [
  // Finneas, Seasoned Dungeoneer.
  [/\beach other creature you control that's a token or an? ([A-Z][a-z]+)\b/, (m) => ({ ...parsePermanentFilter("creature you control")!, anyOf: [{ types: ["creature"], notTypes: [], token: true }, { types: ["creature"], notTypes: [], subtype: m[1]! }] })],
  // « each creature without flying defending player controls », « a creature that player controls » d'une attaque.
  [/\b((?:[a-z]+ )?(?:(?:attacking|untapped|tapped|nonland|nontoken|artifact) )*(?:[A-Z][a-z]+ token|creature|permanent|artifact|enchantment)s?(?: with(?:out)? (?:[a-z]+|power \d+ or (?:less|greater)))? defending player controls)\b/, (m) => m[1]!],
  [/\b((?:other |another )?creatures? attacking (?:your opponents and\/or planeswalkers they control|the same player or planeswalker))\b/i, (m) => m[1]!],
  [/\bcreatures? that's (attacking that player)\b/i, (m) => `creature ${m[1]!}`],
  [/\battacking creatures with flanking\b/i, (m) => m[0]],
  [/\btarget attacking ((?:[A-Z][a-z]+, )+or [A-Z][a-z]+)\b/, (m) => ({ ...parsePermanentFilter("attacking creature")!, anyOf: m[1]!.split(/, or |, /).map((subtype) => ({ types: ["creature"], notTypes: [], subtype })) })],
];
const ARTICLES = /^(?:each other|each|all|a|an|target|the|one|two|other|another|any) /i;

/** Remplace `subtype: joker` par le vrai filtre, partout dans l'effet lu ; faux s'il n'a pas été trouvé. */
function remettre(lu: SpellEffects, joker: string, vrai: PermanentFilter): boolean {
  let vu = false;
  const visite = (o: unknown): void => {
    if (Array.isArray(o)) return o.forEach(visite);
    if (!o || typeof o !== "object") return;
    const f = o as Record<string, unknown>;
    if (f.subtype === joker) {
      const { types: _t, notTypes: _n, subtype: _s, ...plus } = f;
      for (const k of Object.keys(f)) delete f[k];
      Object.assign(f, structuredClone(vrai), plus);
      vu = true;
      return;
    }
    Object.values(f).forEach(visite);
  };
  visite(lu);
  for (const t of lu.targets) if (t.permanent && t.label.includes(joker)) t.label = permanentLabel(t.permanent);
  return vu && !JSON.stringify(lu).includes(joker);
}

/** Le corps, avec les groupes du combat dits par un sous-type convenu ; `null` s'il n'y en a pas ou si l'effet n'est pas lu. */
function lireGroupes(texte: string, parse: LireCorps): ReturnType<LireCorps> {
  let t = texte;
  const vrais: [string, PermanentFilter][] = [];
  const poser = (debut: number, expression: string, nom: string | PermanentFilter): boolean => {
    const mots = ARTICLES.exec(expression)?.[0] ?? "";
    const noyau = typeof nom === "string" ? nom.replace(ARTICLES, "") : "";
    const pluriel = /\b(?:creature|permanent|artifact|enchantment|token)s\b/i.test(noyau);
    const vrai = typeof nom !== "string" ? nom : parsePermanentFilter(noyau.replace(/\b(creature|permanent|artifact|enchantment|token)s\b/i, "$1"));
    if (!vrai) return false;
    const joker = `Zz${String.fromCharCode(97 + vrais.length)}`;
    vrais.push([joker, vrai]);
    t = `${t.slice(0, debut)}${mots}${joker}${pluriel ? "s" : ""}${t.slice(debut + expression.length)}`;
    return true;
  };
  for (const [re, nom] of GROUPES)
    for (let k = 0, m = re.exec(t); m && k < 4; m = re.exec(t), k++) {
      const n = nom(m);
      if (!n || !poser(m.index, m[0], n)) return null;
    }
  // « those creatures get … », « they gain … » : le lot de l'événement, si aucune phrase d'avant ne nomme d'autres créatures.
  const lot = /^(?:those creatures|they)(?= (?:get|gain) )/i.exec(t);
  if (lot && !poser(0, lot[0], "creatures in that attack")) return null;
  if (vrais.length === 0) return null;
  t = t.replace(/(^|[.,] )(Zz[a-e]s) (get|gain)\b/g, "$1all $2 $3");
  const lu = parse(t);
  if (!lu || !complet(lu.effects)) return null;
  const copie = { ...lu, effects: structuredClone(lu.effects) };
  return vrais.every(([joker, vrai]) => remettre(copie.effects, joker, vrai)) ? copie : null;
}

/** « you may have it deal 1 damage to … [If you do, …] » : accepter, c'est faire faire la phrase à cet objet, puis la suite. */
function lireFaireFaire(texte: string, parse: LireCorps): ReturnType<LireCorps> {
  const m = /^you may have (~|it|that creature|enchanted creature) (deal|assign|gain|get|become) (.+)$/is.exec(texte);
  if (!m) return null;
  // « it » : la créature de l'événement (la source est déjà dite « ~ », voir `LIGNES_DE_SOI`).
  const sujet = /^it$/i.test(m[1]!) ? "that creature" : m[1]!;
  const suite = m[3]!.replace(/\. If you do, (\w)/i, (_, c: string) => `. ${c.toUpperCase()}`);
  if (/\bif you (?:do|don't)\b/i.test(suite)) return null;
  const lu = parse(`${cap(sujet)} ${m[2]!}s ${suite}`);
  return lu && !lu.optional && complet(lu.effects) ? { ...lu, optional: true } : null;
}

const corps = (effects: Effect[]): Corps => ({ effects: { targets: [], effects, unknown: [] }, optional: false });

/** Corps lus d'un bloc. */
function lireEntier(texte: string, parse: LireCorps): ReturnType<LireCorps> {
  const s = texte.replace(/\.$/, "");
  const complete = (t: string) => {
    const lu = parse(cap(t).replace(/\.?$/, "."));
    return lu && complet(lu.effects) ? lu : null;
  };
  let m: RegExpExecArray | null;
  // Ghired.
  if (/^populate\. The token enters tapped and attacking$/i.test(s)) {
    const lu = complete("populate");
    return lu && { ...lu, effects: { ...lu.effects, effects: lu.effects.effects.map((e) => (e.type === "populate" ? { ...e, attacking: true } : e)) } };
  }
  // Thunderous Orator : la même phrase pour chaque mot-clé.
  if ((m = /^~ gains (.+?) until end of turn if you control a creature with \1\. The same is true for (.+)$/i.exec(s))) {
    return complete([m[1]!, ...m[2]!.split(/, and |, | and /)].map((k) => `If you control a creature with ${k}, ~ gains ${k} until end of turn.`).join(" "));
  }
  // Shakedown Heavy : le défenseur accepte ou refuse d'abord (608.2d).
  if (/^defending player may have you draw a card\. If they do, untap ~ and remove it from combat$/i.test(s)) {
    const suite = complete("You draw a card. Untap ~ and remove it from combat");
    return suite && corps([{ type: "commeJoueur", who: "defending", facultatif: "faire piocher une carte au joueur attaquant (sa créature est alors dégagée et retirée du combat) ?", effets: [] }, ...suite.effects.effects.map((e) => ({ ...e, ifPaid: true }) as Effect)]);
  }
  // Curse of Shallow Graves : le jeton du joueur attaquant.
  if ((m = /^that player may (create an? (?:tapped )?[^."]+? token)$/i.exec(s))) {
    const lu = complete(m[1]!);
    return lu && lu.effects.targets.length === 0 ? corps([{ type: "commeJoueur", who: "event", facultatif: "créer ce jeton ?", effets: lu.effects.effects }]) : null;
  }
  // Erithizon : la cible est choisie par le joueur défenseur (601.2c).
  if ((m = /^(put a \+1\/\+1 counter on target creature) of defending player's choice$/i.exec(s))) {
    const lu = complete(m[1]!);
    return lu && lu.effects.targets.length === 1 ? { ...lu, effects: { ...lu.effects, targets: [{ ...lu.effects.targets[0]!, chosenByEvent: true }] } } : null;
  }
  // Drana, the Last Bloodchief ; O-Kagachi Made Manifest.
  if ((m = /^defending player chooses an? (.+?) card in your graveyard\. (?:You return that card to the battlefield with an additional \+1\/\+1 counter on it\. The creature is an? ([A-Z][a-z]+) in addition to its other types|Return that card to your hand\. ~ gets \+X\/\+0 until end of turn, where X is the mana value of that card)$/i.exec(s))) {
    const filtre = /^nonland$/i.test(m[1]!) ? { types: [], notTypes: ["land"] } : parsePermanentFilter(m[1]!);
    return filtre && corps([{ type: "choisirDansTonCimetiere", who: "defending", filtre, vers: m[2] ? "battlefield" : "hand", ...(m[2] ? { marqueurs: 1, devient: m[2] } : { bonusValeur: true }) }]);
  }
  // Contempt.
  if (/^return it and ~ to their owners' hands at end of combat$/i.test(s)) {
    const retour = (of: "event" | "self"): Effect => ({ type: "delayedObject", text: "return ~ to its owner's hand", step: "endCombat", of });
    return corps([retour("event"), retour("self")]);
  }
  // Rysorian Badger : « If you do » couvre les deux suites.
  if ((m = /^you may (exile up to two target creature cards from )defending player's( graveyard)\. If you do, (you gain 1 life for each card exiled this way)\. (~ assigns no combat damage this turn)$/i.exec(s))) {
    const lu = complete(`${m[1]!}an opponent's${m[2]!}. ${cap(m[3]!)}. ${m[4]!}`);
    const cible = lu?.effects.targets[0];
    return lu && cible?.graveyard ? { ...lu, optional: true, effects: { ...lu.effects, targets: [{ ...cible, label: "carte de créature du cimetière du joueur défenseur", graveyard: { ...cible.graveyard, whose: "defending" } }] } } : null;
  }
  // Strefan, Nick Fury : une carte de la main, « tapped and attacking » (508.4).
  if ((m = /^((?:.*?[,.] )?(?:you may )?put an? [^.,"]+? card(?: with mana value \d+ or less)? from your hand onto the battlefield)(?: tapped and attacking|\. It enters tapped and attacking and (gains [^.]+))(\..+)?$/i.exec(s))) {
    const lu = complete(`${m[1]!}${m[2] ? `. It ${m[2]}` : ""}${m[3] ?? ""}`);
    if (!lu || lu.effects.effects.filter((e) => e.type === "putFromHand").length !== 1) return null;
    return { ...lu, effects: { ...lu.effects, effects: lu.effects.effects.map((e): Effect => (e.type === "putFromHand" ? { ...e, attacking: true } : e.type === "pumpEvent" && !e.power && !e.toughness ? { type: "devientEnPlus", sur: "arrives", forme: { keywords: e.keywords ?? [] } } : e)) } };
  }
  return null;
}

/** Les relectures en cours : un corps réécrit une fois ne l'est plus par ses propres relectures. */
let profondeur = 0;

export function corpsAttaque(texte: string, parse: LireCorps): ReturnType<LireCorps> {
  if (profondeur >= 2) return null;
  profondeur++;
  try {
    return relireCorps(texte, parse);
  } finally {
    profondeur--;
  }
}

function relireCorps(texte: string, parse: LireCorps): ReturnType<LireCorps> {
  const lire = (t: string) => {
    const lu = parse(t);
    return lu && complet(lu.effects) ? lu : null;
  };
  // Owlbear Cub, Echoing Assault : « tapped and attacking that player ».
  const contreLui = /\btapped and attacking that player\b/i.test(texte);
  const reecrit = REECRITURES.reduce((x, [re, par]) => x.replace(re, par as string), texte);
  const lu = (reecrit !== texte ? lire(reecrit) : null) ?? lireEntier(reecrit, parse) ?? lireFaireFaire(reecrit, parse) ?? lireGroupes(reecrit, parse);
  if (!lu || !contreLui) return lu;
  return { ...lu, effects: { ...lu.effects, effects: lu.effects.effects.map((e): Effect => (e.type === "copyTarget" ? { ...e, contreLui: true } : e.type === "digPicks" ? { ...e, picks: e.picks.map((p) => (p.attacking ? { ...p, contreLui: true } : p)) } : e)) } };
}

/** Phrases que rien d'autre ne lit (dernier recours de `parseSpellEffects`). */
export function lireAttaque(c: Lecture, phrase: string): boolean {
  let m: RegExpExecArray | null;
  if ((m = /^goad target (Zz[a-e])$/i.exec(phrase))) {
    const permanent = parsePermanentFilter(m[1]!)!;
    c.result.effects.push({ type: "goad", targets: [c.target({ label: permanentLabel(permanent), permanent })] });
    return true;
  }
  // Marvo (701.30a).
  if (/^clash with defending player$/i.test(phrase)) {
    c.result.effects.push({ type: "clash", avec: "defending" });
    return true;
  }
  if ((m = /^defending player exiles (an?|two|three) (.+?)s? they control$/i.exec(phrase))) {
    const filtre = parsePermanentFilter(m[2]!);
    if (!filtre) return false;
    c.result.effects.push({ type: "exilerLesSiens", who: "defending", nombre: /^an?$/i.test(m[1]!) ? 1 : NUMBER_WORDS[m[1]!.toLowerCase()]!, filtre });
    return true;
  }
  if (/^defending player sacrifices a creature with the least power among creatures they control$/i.test(phrase)) {
    c.result.effects.push({ type: "sacrificeMany", who: "defending", count: 1, filter: { ...parsePermanentFilter("creature")!, controller: "you" }, leastPower: true });
    return true;
  }
  // Rakdos the Defiler (107.1a : la moitié, arrondie comme dit ; choisis à la résolution).
  if ((m = /^sacrifice half the (?:non-([A-Z][a-z]+) )?(permanent|creature|land)s you control, rounded (up|down)$/i.exec(phrase))) {
    const filter = parsePermanentFilter(`${m[1] ? `non-${m[1]} ` : ""}${m[2]!}`);
    if (!filter) return false;
    c.result.effects.push({ type: "sacrificeMany", who: "you", count: 1, fraction: 2, ...(/down/i.test(m[3]!) ? { roundDown: true } : {}), filter: { ...filter, controller: "you" } });
    return true;
  }
  if ((m = /^each opponent who doesn't control an? ([A-Z][a-z]+) loses (\d+) life$/i.exec(phrase))) {
    c.result.effects.push({ type: "life", who: { sansControle: parsePermanentFilter(m[1]!)! }, amount: -parseInt(m[2]!, 10) });
    return true;
  }
  if ((m = /^attach any number of target Equipment( you control)? to (~|it)$/i.exec(phrase)) && c.result.targets.length === 0) {
    const permanent = parsePermanentFilter(`Equipment${m[1] ?? ""}`)!;
    const debut = c.target({ label: permanentLabel(permanent), permanent, anyNumber: true, distinct: true });
    c.result.effects.push({ type: "attacherCibles", debut, a: m[2] === "~" ? "source" : "event" });
    return true;
  }
  // Guardian of the Ages : sans durée (611.2c).
  if ((m = /^(?:~|it) loses (defender|flying) and gains (trample|flying|vigilance)$/i.exec(phrase))) {
    c.result.effects.push({ type: "perdMotsCles", keywords: [m[1]!.toLowerCase()], duration: "forever" }, { type: "devientEnPlus", sur: "source", forme: { keywords: [m[2]!.toLowerCase()] }, duration: "forever" });
    return true;
  }
  // Frodo, Determined Hero.
  if ((m = /^attach target Equipment you control with mana value (\d+) or (\d+) to ~$/i.exec(phrase)) && parseInt(m[2]!, 10) === parseInt(m[1]!, 10) + 1) {
    const permanent = { ...parsePermanentFilter("Equipment you control")!, minManaValue: parseInt(m[1]!, 10), maxManaValue: parseInt(m[2]!, 10) };
    c.result.effects.push({ type: "attachTargetToSelf", target: c.target({ label: permanentLabel(permanent), permanent }) });
    return true;
  }
  if (/^attach ~ to that player$/i.test(phrase)) {
    c.result.effects.push({ type: "attacherAuJoueur", who: "event" });
    return true;
  }
  // The Fugitive Doctor (702.34a).
  if ((m = /^target instant or sorcery card in your graveyard gains flashback ((?:\{[^}]+\})+) until end of turn$/i.exec(phrase))) {
    c.result.effects.push({ type: "grantFlashback", target: c.target({ label: "carte d'éphémère ou de rituel de ton cimetière", graveyard: { types: ["instant", "sorcery"], whose: "you" } }), cout: m[1]! });
    return true;
  }
  return false;
}

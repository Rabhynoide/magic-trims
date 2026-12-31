// Effets de remplacement qui modifient des blessures (614.1a, 616) : « If [source] would deal [combat] damage [to X], it deals double /
// triple / that much damage plus N / minus N / half that damage … instead ». Lecture seule ici (pas d'import du moteur, pour éviter
// les cycles) ; l'application est dans `modifyDamage` (`statics.ts`), qui les range dans la file des remplacements (616.1).

import type { PermanentFilter } from "./effects-types.js";
import type { CountSpec } from "./statics-types.js";

const COLORS: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const CARD_TYPES = ["artifact", "creature", "enchantment", "land", "planeswalker", "battle", "instant", "sorcery", "kindred"];

/** Une forme de source : toutes les conditions doivent tenir (couleur parmi `colors`, un type parmi `types`, aucun de `notTypes`). */
interface DamageSourceAlt {
  colors?: string[];
  types?: string[];
  notTypes?: string[];
  /** « spell » : seulement un sort (éphémère ou rituel) ; « creature » : seulement un permanent créature. */
  kind?: "spell" | "creature" | "planeswalker";
}

export interface DamageModify {
  /** La source, du point de vue du contrôleur de l'effet. */
  source: {
    /** « you control », « an opponent controls », « sources you don't control ». */
    controller?: "you" | "opponents" | "notYou" | /** Bitter Feud : un des joueurs choisis, quand les blessures vont à l'autre. */ "choisi";
    /** Préventions (615) : un permanent de ce filtre (« by Walls », « by creatures with first strike »). */
    filter?: PermanentFilter;
    /** « of the chosen color » (Prismatic Ward) : la couleur choisie par le permanent qui porte l'effet (`chosenType`). */
    chosenColor?: boolean;
    /** Gideon's Intervention, Runed Halo : « sources with the chosen name » (`chosenType` du porteur). */
    nomChoisi?: true;
    /** « another » : pas le permanent qui porte l'effet. */
    other?: boolean;
    /** Armored Transport : « by creatures blocking it » ; Wall of Vapor : « by creatures it's blocking » (le porteur, au moment des blessures). */
    combatAvec?: "leBloque" | "quIlBloque";
    /** « ~ / this creature » : le permanent qui porte l'effet ; « equipped / enchanted creature » : celui auquel il est attaché. */
    self?: boolean;
    attached?: boolean;
    /** Une des formes (« red or artifact source » : deux formes). Absent : toute source. */
    alts?: DamageSourceAlt[];
    /** Uncivil Unrest : « with a +1/+1 counter on it » ; `"any"` : « with a counter on it » / « with counters on them » (Raphael, the Muscle). */
    withCounter?: string;
    /** Collective Inferno : « sources you control of the chosen type » (un type de créature du permanent qui porte l'effet, `chosenType`). */
    chosenType?: boolean;
    /** Obosh, the Preypiercer : « a source you control with an odd mana value ». */
    oddManaValue?: boolean;
  };
  combat?: boolean;
  noncombat?: boolean;
  /** Le destinataire ; absent : tout permanent ou joueur. */
  to?: {
    /** `choisi` : Sawhorn Nemesis, « the chosen player » (`chosenPlayers` du porteur). */
    player?: "you" | "opponents" | "any" | "enchanted" | "choisi";
    card?: { types?: string[]; controller?: "you" | "opponents" | "choisi"; self?: boolean; attached?: boolean; /** Préventions : le permanent touché correspond à ce filtre. */ filter?: PermanentFilter; /** « another » : pas le permanent qui porte l'effet. */ other?: boolean };
  };
  /** Seulement à partir de ce nombre de blessures (Divine Presence : « 4 or more damage »). */
  min?: number;
  /** Au plus ce nombre de blessures (Callous Giant : « 3 or less damage »). */
  max?: number;
  op: { kind: "multiply"; factor: number } | { kind: "plus"; n: number } | { kind: "minus"; n: number } | { kind: "half" } | { kind: "set"; n: number } | { kind: "holderPower" } | /** Fated Firepower, Hawkeye : « that much damage plus » un nombre compté au moment des blessures (`force` : la force du permanent qui porte l'effet). */ { kind: "plusCompte"; compte: CountSpec | "force" };
}

/**
 * Le nombre de blessures après l'effet. `power` : force actuelle du permanent qui porte l'effet (Ojer Axonil : « an amount … less than
 * ~'s power, … deals damage equal to ~'s power instead » ; sans permanent, rien ne change).
 */
export function applyDamageOp(op: DamageModify["op"], n: number, power?: number): number {
  switch (op.kind) {
    case "multiply":
      return n * op.factor;
    case "plus":
      return n + op.n;
    case "minus":
      return Math.max(0, n - op.n);
    case "half":
      return Math.floor(n / 2);
    case "set":
      return op.n;
    case "plusCompte":
      return n + Math.max(0, power ?? 0);
    case "holderPower":
      return power !== undefined && n < power ? power : n;
  }
}

/** Libellé français de l'opération (journal, choix d'ordre 616.1). */
export function damageOpLabel(op: DamageModify["op"]): string {
  switch (op.kind) {
    case "multiply":
      return op.factor === 2 ? "blessures doublées" : op.factor === 3 ? "blessures triplées" : `blessures ×${op.factor}`;
    case "plus":
      return `+${op.n} blessure${op.n > 1 ? "s" : ""}`;
    case "minus":
      return `−${op.n} blessure${op.n > 1 ? "s" : ""}`;
    case "half":
      return "moitié des blessures (arrondie à l'inférieur)";
    case "plusCompte":
      return "davantage de blessures";
    case "set":
      return `${op.n} blessure${op.n > 1 ? "s" : ""} à la place`;
    case "holderPower":
      return "blessures portées à sa force";
  }
}

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();

/** Un mot de source (« red », « artifact », « Giant », « noncreature », « instant ») ajouté à une forme ; faux si inconnu. */
function addWord(alt: DamageSourceAlt, w: string): boolean {
  const lw = w.toLowerCase();
  if (COLORS[lw]) return (alt.colors = [...(alt.colors ?? []), COLORS[lw]!]), true;
  if (lw.startsWith("non") && CARD_TYPES.includes(lw.slice(3))) return (alt.notTypes = [...(alt.notTypes ?? []), cap(lw.slice(3))]), true;
  if (CARD_TYPES.includes(lw)) return (alt.types = [...(alt.types ?? []), cap(lw)]), true;
  // Sous-type (Giant, Wizard, Lizard) : écrit avec une majuscule dans l'Oracle.
  if (/^[A-Z][a-z]+$/.test(w)) return (alt.types = [...(alt.types ?? []), w]), true;
  return false;
}

/** « red instant or sorcery spell », « red or artifact source », « Lizard, Mouse, Otter, or Raccoon », « Giant source », « creature ». */
function parseSourceNoun(text: string): DamageSourceAlt[] | null | undefined {
  const m = /^(.*?)\s*\b(source|spell|creature|planeswalker)$/i.exec(text) ?? /^(.+)$/.exec(text);
  const head = (m?.[2] ? m[1]! : text).trim();
  const noun = m?.[2]?.toLowerCase();
  const kind: DamageSourceAlt["kind"] = noun === "spell" ? "spell" : noun === "creature" ? "creature" : noun === "planeswalker" ? "planeswalker" : undefined;
  if (!head) return noun === "source" ? undefined : [{ ...(kind ? { kind } : {}) }];
  // Liste « A, B, or C » / « A or B » : une forme par membre si chaque membre est un seul mot de même nature (couleur ou type) ;
  // sinon « red instant or sorcery » : couleur commune + types en « ou ».
  const parts = head.split(/,? or |, /i).map((p) => p.trim()).filter(Boolean);
  if (parts.every((p) => !p.includes(" "))) {
    const allColors = parts.every((p) => COLORS[p.toLowerCase()]);
    const allTypes = parts.every((p) => !COLORS[p.toLowerCase()]);
    if (parts.length === 1 || allColors || allTypes) {
      const alt: DamageSourceAlt = kind ? { kind } : {};
      for (const p of parts) if (!addWord(alt, p)) return null;
      return [alt];
    }
    // « red or artifact » : une forme par membre.
    const alts: DamageSourceAlt[] = [];
    for (const p of parts) {
      const alt: DamageSourceAlt = kind ? { kind } : {};
      if (!addWord(alt, p)) return null;
      alts.push(alt);
    }
    return alts;
  }
  // « red instant or sorcery » : premier mot commun (couleur), puis les types en « ou ».
  const words = head.split(" ");
  const alt: DamageSourceAlt = kind ? { kind } : {};
  const first = words[0]!;
  if (!COLORS[first.toLowerCase()]) return null;
  addWord(alt, first);
  const rest = words.slice(1).join(" ").split(/,? or |, /i);
  for (const p of rest) if (p.includes(" ") || !addWord(alt, p)) return null;
  return [alt];
}

function parseSource(text: string): DamageModify["source"] | null {
  let t = text.trim();
  // Pyromancer's Gauntlet : « a red instant or sorcery spell you control or a red planeswalker you control » (même contrôleur, deux formes).
  const both = /^(an? .+?) you control or (an? .+?) you control$/i.exec(t);
  if (both) {
    const a = parseSource(both[1]!);
    const b = parseSource(both[2]!);
    if (!a?.alts || !b?.alts || a.other || b.other || a.withCounter || b.withCounter) return null;
    return { controller: "you", alts: [...a.alts, ...b.alts] };
  }
  if (/^(?:~|this creature|this permanent)$/i.test(t)) return { self: true };
  if (/^(?:equipped|enchanted) creature$/i.test(t)) return { attached: true };
  const src: DamageModify["source"] = {};
  let m: RegExpExecArray | null;
  if ((m = /^(.+?) with an? (\+1\/\+1|-1\/-1) counter on it$/i.exec(t))) {
    src.withCounter = m[2]!;
    t = m[1]!;
  } else if ((m = /^(.+?) with an? counter on it$/i.exec(t))) {
    src.withCounter = "any";
    t = m[1]!;
  }
  if ((m = /^(.+?) with an odd mana value$/i.exec(t))) {
    src.oddManaValue = true;
    t = m[1]!;
  }
  if ((m = /^(.+?) of the chosen type$/i.exec(t))) {
    src.chosenType = true;
    t = m[1]!;
  }
  if ((m = /^(.+?) you control$/i.exec(t))) {
    src.controller = "you";
    t = m[1]!;
  }
  if ((m = /^another (.+)$/i.exec(t))) {
    src.other = true;
    t = m[1]!;
  } else if ((m = /^(?:an?|any) (.+)$/i.exec(t))) t = m[1]!;
  else return null;
  const alts = parseSourceNoun(t);
  if (alts === null) return null;
  if (alts) src.alts = alts;
  return src;
}

/** Le destinataire lu après « to ». */
function parseRecipient(text: string): DamageModify["to"] | null {
  const t = text.trim().toLowerCase();
  switch (t) {
    case "a permanent or player":
    case "a player or permanent":
      return undefined;
    case "you":
      return { player: "you" };
    case "an opponent":
      return { player: "opponents" };
    case "a player":
      return { player: "any" };
    case "enchanted player":
      return { player: "enchanted" };
    case "an opponent or a permanent an opponent controls":
      return { player: "opponents", card: { controller: "opponents" } };
    case "the chosen player":
      return { player: "choisi" };
    case "the chosen player or a permanent they control":
      return { player: "choisi", card: { controller: "choisi" } };
    case "a permanent":
      return { card: {} };
    case "a creature":
      return { card: { types: ["Creature"] } };
    case "a creature an opponent controls":
      return { card: { types: ["Creature"], controller: "opponents" } };
    case "a player or battle":
      return { player: "any", card: { types: ["Battle"] } };
    case "a creature you control":
      return { card: { types: ["Creature"], controller: "you" } };
    case "a creature, battle, or opponent":
      return { player: "opponents", card: { types: ["Creature", "Battle"] } };
    case "equipped creature":
    case "enchanted creature":
      return { card: { attached: true } };
    case "~":
    case "this creature":
      return { card: { self: true } };
  }
  return null;
}

/** Le complément après le verbe : « to that permanent or player », « to that player », « to you »… (rappel du destinataire). */
const RECALL = /^(?: to (?:that (?:permanent or player|player or permanent|player|permanent|creature|planeswalker|player or battle)|you|~|this creature|equipped creature|enchanted creature))?$/i;

/** Lit une phrase de modification de blessures ; `turn` : la phrase dit « this turn » (sort ou capacité résolus). */
export function parseDamageModify(sentence: string): { mod: DamageModify; turn: boolean } | null {
  let s = sentence.trim().replace(/\.$/, "");
  // 614.1a : « Double all damage that creature sources you control would deal » (Absorbing Man and Titania), « … equipped creature would deal » (Mjölnir), « … creatures you
  // control with counters on them would deal » (Raphael) = « If a creature you control … would deal damage, it deals double that damage instead ».
  const dbl = /^double all damage (?:that )?(.+?) would deal$/i.exec(s);
  if (dbl) {
    const who = dbl[1]!
      .replace(/^(.+?) sources you control(.*)$/i, "a $1 you control$2")
      .replace(/^creatures (.+)$/i, "a creature $1")
      .replace(/^sources (.+)$/i, "a source $1")
      .replace(/ with counters on them$/i, " with a counter on it");
    s = `if ${who} would deal damage, it deals double that damage instead`;
  }
  // Ojer Axonil : « would deal an amount of noncombat damage less than ~'s power to an opponent, that source deals damage equal to ~'s power instead ».
  const m = /^(?:if|each time) (.+?) would deal (?:(an amount of) )?(combat |noncombat )?(?:(\w+) or more )?damage(?: (less than ~'s power))?( this turn)?(?: to (.+?))?( this turn)?, (?:it|that source|that spell|that creature|~|this creature) deals (.+?) instead$/i.exec(s);
  if (!m) return null;
  const [, srcText, amountOf, kindText, minText, lessThanPower, turnA, toText, turnB, opText] = m;
  if (!!amountOf !== !!lessThanPower) return null;
  const source = parseSource(srcText!);
  if (!source) return null;
  let to: DamageModify["to"] | null = undefined;
  if (toText) {
    to = parseRecipient(toText);
    if (to === null) return null;
  }
  let min: number | undefined;
  if (minText) {
    min = /^\d+$/.test(minText) ? parseInt(minText, 10) : undefined;
    if (min === undefined) return null;
  }
  // L'opération, puis le rappel du destinataire et « this turn » éventuel.
  let op: DamageModify["op"] | undefined;
  let rest = "";
  let r: RegExpExecArray | null;
  if ((r = /^(double|triple) that damage(.*)$/i.exec(opText!))) {
    op = { kind: "multiply", factor: r[1]!.toLowerCase() === "double" ? 2 : 3 };
    rest = r[2]!;
  } else if ((r = /^twice that much damage(.*)$/i.exec(opText!))) {
    op = { kind: "multiply", factor: 2 };
    rest = r[1]!;
  } else if ((r = /^that much damage (plus|minus) (\d+)(.*)$/i.exec(opText!))) {
    const n = parseInt(r[2]!, 10);
    op = r[1]!.toLowerCase() === "plus" ? { kind: "plus", n } : { kind: "minus", n };
    rest = r[3]!;
  } else if ((r = /^half that damage, rounded down,?(.*)$/i.exec(opText!))) {
    op = { kind: "half" };
    rest = r[1]!;
  } else if ((r = /^(\d+) damage(.*)$/i.exec(opText!)) && min !== undefined) {
    // « 3 or more damage …, it deals 2 damage » : seulement avec un seuil (sinon ce n'est pas une modification de « that damage »).
    op = { kind: "set", n: parseInt(r[1]!, 10) };
    rest = r[2]!;
  } else if ((r = /^damage equal to ~'s power(.*)$/i.exec(opText!)) && lessThanPower) {
    op = { kind: "holderPower" };
    rest = r[1]!;
  }
  if (!op || (lessThanPower && op.kind !== "holderPower")) return null;
  const turnC = / this turn$/i.test(rest);
  rest = rest.replace(/ this turn$/i, "");
  if (!RECALL.test(rest)) return null;
  const mod: DamageModify = { source, ...(kindText?.trim().toLowerCase() === "combat" ? { combat: true } : {}), ...(kindText?.trim().toLowerCase() === "noncombat" ? { noncombat: true } : {}), ...(to ? { to } : {}), ...(min !== undefined ? { min } : {}), op };
  return { mod, turn: !!(turnA || turnB || turnC) };
}

/**
 * 615 : une prévention statique générale (« If a red source would deal damage to you, prevent 2 of that damage », « If damage would be dealt to ~
 * while it has a +1/+1 counter on it, prevent that damage and remove that many +1/+1 counters from it », « Prevent all damage that would be dealt
 * to enchanted creature by artifact sources »), ou un remplacement complet (« If damage would be dealt to ~, put that many -1/-1 counters on it instead »).
 */
export interface DamagePrevent {
  who: Pick<DamageModify, "source" | "combat" | "noncombat" | "to" | "max"> & { /** Well-Laid Plans : la source et la créature touchée partagent une couleur. */ memeCouleur?: true };
  /** Ce qui est prévenu : tout (absent), N blessures, ou tout sauf N. */
  amount?: number;
  /** « prevent X of that damage, where X is … » (Shield of the Avatar) : compté au moment des blessures. */
  compte?: CountSpec;
  /** Rock Hydra : au plus autant de blessures que de marqueurs de cette sorte sur le porteur (la suite les retire). */
  parMarqueur?: string;
  allBut?: number;
  /** 614.1a : les blessures sont remplacées, pas prévenues (« … instead ») : s'applique aussi à des blessures qui ne peuvent pas être prévenues. */
  replace?: boolean;
}

interface PreventDeps {
  filter: (text: string) => PermanentFilter | null;
  count?: (text: string) => CountSpec | null;
}

const SMALL: Record<string, number> = { one: 1, two: 2, three: 3 };
const small = (t: string): number => SMALL[t.toLowerCase()] ?? parseInt(t, 10);

/** Le destinataire d'une prévention : ceux de `parseRecipient`, puis « you [and|or] [another] X you control », « another X you control », « creatures ». */
function preventTo(text: string, deps: PreventDeps): DamageModify["to"] | null {
  const known = parseRecipient(text);
  if (known !== null) return known;
  let t = text.trim();
  let m: RegExpExecArray | null;
  if (/^players$/i.test(t)) return { player: "any" };
  let you = false;
  if ((m = /^you (?:and\/or|and|or) (.+)$/i.exec(t))) {
    you = true;
    t = m[1]!;
  }
  let other = false;
  if ((m = /^(?:another|other) (.+)$/i.exec(t))) {
    other = true;
    t = m[1]!;
  } else t = t.replace(/^an? /i, "");
  if (/\btarget\b|\bthat\b|~/i.test(t)) return null;
  const filter = deps.filter(t);
  return filter ? { ...(you ? { player: "you" as const } : {}), card: { filter, ...(other ? { other: true } : {}) } } : null;
}

/** Les sources d'une prévention « by … » (au pluriel) ; `null` si elles ne sont pas lues. */
function preventBy(text: string, deps: PreventDeps): DamageModify["source"] | null {
  let t = text.trim();
  let m: RegExpExecArray | null;
  if (/^sources you don't control$/i.test(t)) return { controller: "notYou" };
  if (/^sources your opponents control$/i.test(t)) return { controller: "opponents" };
  if (/^sources you control$/i.test(t)) return { controller: "you" };
  if (/^creatures blocking (?:it|~)$/i.test(t)) return { combatAvec: "leBloque" };
  if (/^creatures (?:it's|~ is) blocking$/i.test(t)) return { combatAvec: "quIlBloque" };
  if (/^sources of the (?:last )?chosen color$/i.test(t)) return { chosenColor: true };
  if (/^instant and sorcery spells$/i.test(t)) return { alts: [{ kind: "spell" }] };
  if ((m = /^(white|blue|black|red|green|artifact) sources$/i.exec(t))) return parseSource(`a ${m[1]!} source`);
  if (/\bblocking\b|\btarget|\bthat\b|~/i.test(t)) return null;
  const filter = deps.filter(t);
  return filter ? { filter } : null;
}

/** Lit une prévention statique ; `tail` : la suite (615.5) à lire par l'appelant ; `whenText` : « while … », vérifié au moment des blessures. */
export function parseDamagePrevent(line: string, deps: PreventDeps): { spec: DamagePrevent; tail: string; whenText?: string } | null {
  const l = line.trim().replace(/\.$/, "").replace(/^if (.+?) would be dealt (combat |noncombat )?damage\b/i, "If $2damage would be dealt to $1");
  const kind = (t: string | undefined) => (/^combat/i.test(t ?? "") ? { combat: true } : /^noncombat/i.test(t ?? "") ? { noncombat: true } : {});
  let m: RegExpExecArray | null;
  // « If [source] would deal [combat] damage to [destinataire], prevent that damage / N of that damage / all but N of that damage. [suite] »
  if ((m = /^if (.+?) would deal (combat |noncombat )?(?:(\d+) or less )?damage(?: to (.+?))?, prevent (?:(that damage)|(all but )?(\d+|one|two|three) (?:of that damage|damage that (?:source|spell|creature) would deal to that (?:permanent or player|player or permanent)))((?:[.,]| and) .+)?$/i.exec(l))) {
    const opp = /^(an? .+) an opponent controls$/i.exec(m[1]!);
    const source = parseSource(opp ? opp[1]! : m[1]!);
    const to = m[4] ? preventTo(m[4], deps) : undefined;
    if (!source || (opp && source.controller) || to === null) return null;
    if (opp) source.controller = "opponents";
    const n = m[7] ? small(m[7]) : undefined;
    return { spec: { who: { source, ...kind(m[2]), ...(to ? { to } : {}), ...(m[3] ? { max: parseInt(m[3], 10) } : {}) }, ...(n !== undefined ? (m[6] ? { allBut: n } : { amount: n }) : {}) }, tail: m[8] ?? "" };
  }
  // Shield of the Avatar : « If [source] would deal damage to [destinataire], prevent X of that damage, where X is [décompte]. »
  if ((m = /^if (.+?) would deal (combat |noncombat )?damage to (.+?), prevent X of that damage, where X is (.+)$/i.exec(l))) {
    const source = parseSource(m[1]!);
    const to = preventTo(m[3]!, deps);
    const compte = deps.count?.(m[4]!.replace(/^the number of /i, ""));
    return source && to && compte ? { spec: { who: { source, ...kind(m[2]), to }, compte }, tail: "" } : null;
  }
  // Rock Hydra : « For each 1 damage that would be dealt to ~, if it has a +1/+1 counter on it, remove a +1/+1 counter from it and prevent that 1 damage. »
  if ((m = /^for each 1 damage that would be dealt to ~, if it has an? (\S+) counter on it, remove an? (\S+) counter from it and prevent that 1 damage$/i.exec(l)) && m[1] === m[2]) {
    return { spec: { who: { source: {}, to: { card: { self: true } } }, parMarqueur: m[1]! }, tail: ` and remove that many ${m[1]!} counters from it` };
  }
  // Well-Laid Plans : « Prevent all damage that would be dealt to a creature by another creature if they share a color. »
  if ((m = /^prevent all (combat |noncombat )?damage that would be dealt to a creature by another creature if they share a color$/i.exec(l))) {
    return { spec: { who: { source: { alts: [{ kind: "creature" }] }, ...kind(m[1]), to: { card: { types: ["Creature"] } }, memeCouleur: true } }, tail: "" };
  }
  // « If damage would be dealt to [destinataire] [while …], prevent that damage[. suite] »
  if ((m = /^if (combat |noncombat )?damage would be dealt to (.+?)(?: while ([^,]+))?, prevent that damage((?:[.,]| and) .+)?$/i.exec(l))) {
    const to = preventTo(m[2]!, deps);
    return to ? { spec: { who: { source: {}, ...kind(m[1]), to } }, tail: m[4] ?? "", ...(m[3] ? { whenText: m[3] } : {}) } : null;
  }
  // 614.1a : « If damage would be dealt to [destinataire], [autre chose] instead »
  if ((m = /^if (combat |noncombat )?damage would be dealt to (.+?), ((?:put|that player exiles) .+) instead$/i.exec(l))) {
    const to = preventTo(m[2]!, deps);
    return to ? { spec: { who: { source: {}, ...kind(m[1]), to }, replace: true }, tail: ` and ${m[3]!}` } : null;
  }
  // « Prevent all [combat] damage that would be dealt [to X] [by Y] », « Prevent all damage that ~ would deal to X »
  if ((m = /^prevent all (combat |noncombat )?damage that ~ would deal to (.+)$/i.exec(l))) {
    const to = preventTo(m[2]!, deps);
    return to ? { spec: { who: { source: { self: true }, ...kind(m[1]), to } }, tail: "" } : null;
  }
  if ((m = /^prevent all (combat |noncombat )?damage that would be dealt(?: to (.+?))?(?: by (.+))?$/i.exec(l)) && (m[2] || m[3]) && !/\b(?:this turn|this combat|and dealt|during|for as long)\b/i.test(l)) {
    const to = m[2] ? preventTo(m[2], deps) : undefined;
    const source = m[3] ? preventBy(m[3], deps) : {};
    return to !== null && source ? { spec: { who: { source, ...kind(m[1]), ...(to ? { to } : {}) } }, tail: "" } : null;
  }
  return null;
}

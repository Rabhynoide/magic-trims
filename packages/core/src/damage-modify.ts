// Effets de remplacement qui modifient des blessures (614.1a, 616) : « If [source] would deal [combat] damage [to X], it deals double /
// triple / that much damage plus N / minus N / half that damage … instead ». Lecture seule ici (pas d'import du moteur, pour éviter
// les cycles) ; l'application est dans `modifyDamage` (`statics.ts`), qui les range dans la file des remplacements (616.1).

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
    /** « you control » ; « controlled by an opponent » n'existe pas encore dans les cartes lues. */
    controller?: "you";
    /** « another » : pas le permanent qui porte l'effet. */
    other?: boolean;
    /** « ~ / this creature » : le permanent qui porte l'effet ; « equipped / enchanted creature » : celui auquel il est attaché. */
    self?: boolean;
    attached?: boolean;
    /** Une des formes (« red or artifact source » : deux formes). Absent : toute source. */
    alts?: DamageSourceAlt[];
    /** Uncivil Unrest : « with a +1/+1 counter on it ». */
    withCounter?: string;
  };
  combat?: boolean;
  noncombat?: boolean;
  /** Le destinataire ; absent : tout permanent ou joueur. */
  to?: {
    player?: "you" | "opponents" | "any" | "enchanted";
    card?: { types?: string[]; controller?: "you" | "opponents"; self?: boolean; attached?: boolean };
  };
  /** Seulement à partir de ce nombre de blessures (Divine Presence : « 4 or more damage »). */
  min?: number;
  op: { kind: "multiply"; factor: number } | { kind: "plus"; n: number } | { kind: "minus"; n: number } | { kind: "half" } | { kind: "set"; n: number } | { kind: "holderPower" };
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
    case "a permanent":
      return { card: {} };
    case "a creature":
      return { card: { types: ["Creature"] } };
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
const RECALL = /^(?: to (?:that (?:permanent or player|player or permanent|player|permanent|creature|planeswalker)|you|~|this creature|equipped creature|enchanted creature))?$/i;

/** Lit une phrase de modification de blessures ; `turn` : la phrase dit « this turn » (sort ou capacité résolus). */
export function parseDamageModify(sentence: string): { mod: DamageModify; turn: boolean } | null {
  const s = sentence.trim().replace(/\.$/, "");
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

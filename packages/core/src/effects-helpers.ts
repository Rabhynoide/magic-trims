/** Petits lecteurs partagés : jetons, copies, surcharge, escalade. */
import { counterKey } from "./counters.js";
import { COLORS, parsePermanentFilter, permanentLabel, playerTarget } from "./effects-filters.js";
import type { CopyExcept, PermanentFilter, SpellEffects, TargetSpec, TokenSpec } from "./effects-types.js";

/** Clé du marqueur nommé dans un texte Oracle (voir counters.ts) ; garde son ancien nom pour les lecteurs de motifs. */
export const counterKind = counterKey;

/**
 * Ce que touchent des blessures de zone : « creature without flying and each player », « other creature », « creature and planeswalker
 * your opponents control », « opponent and each creature and planeswalker they control ». `null` si une partie n'est pas lue
 * (« that player controls », « it blocked », « creature dealt damage this way »).
 */
export function parseDamageGroup(text: string): { permanents: PermanentFilter[]; players?: "all" | "opponents"; other?: boolean } | null {
  let t = text.trim();
  if (/\b(?:target|that|those|this way|chosen|defending|blocked|blocking it)\b/i.test(t)) return null;
  let controller: PermanentFilter["controller"];
  const suffix = / (they control|your opponents control|an opponent controls|you don't control|you control)$/i.exec(t);
  if (suffix) {
    controller = /^you control$/i.test(suffix[1]!) ? "you" : "notYou";
    t = t.slice(0, suffix.index);
  }
  let other = false;
  let players: "all" | "opponents" | undefined;
  const permanents: PermanentFilter[] = [];
  for (let item of t.split(/,\s*(?:and\s+)?|\s+and\s+(?:each\s+)?/).map((x) => x.trim()).filter(Boolean)) {
    item = item.replace(/^each /i, "");
    if (/^(?:other )(creatures?)$/i.test(item) || /^other\b/i.test(item)) {
      other = true;
      item = item.replace(/^other /i, "");
    }
    if (/^players?$/i.test(item)) players = "all";
    else if (/^(?:of )?(?:your )?opponents?$/i.test(item)) players = "opponents";
    else {
      const filter = parsePermanentFilter(item);
      if (!filter) return null;
      permanents.push(controller ? { ...filter, controller } : filter);
    }
  }
  if (!players && permanents.length === 0) return null;
  // « each creature and each player » : « each player » comprend déjà les adversaires.
  return { permanents, ...(players ? { players } : {}), ...(other ? { other: true } : {}) };
}

/** Cibles de blessures : « any target », « target creature or planeswalker »… */
export function damageTarget(text: string): TargetSpec | null {
  const t = text.toLowerCase();
  if (t === "any target") {
    return { label: "n'importe quelle cible", player: true, permanent: { types: ["creature", "planeswalker", "battle"], notTypes: [] } };
  }
  if (t === "target player" || t === "target opponent") return playerTarget(t);
  if (t === "target player or planeswalker" || t === "target opponent or planeswalker") {
    return { label: "joueur ou planeswalker", player: true, permanent: { types: ["planeswalker"], notTypes: [] } };
  }
  const m = /^target (.+)$/.exec(t);
  const filter = m && parsePermanentFilter(m[1]!);
  return filter ? { label: permanentLabel(filter), permanent: filter } : null;
}

export function parseToken(text: string): TokenSpec | null {
  // « 1/1 white Soldier creature token », « 2/2 black Zombie creature tokens with deathtouch ».
  const m = /^(\d+|x)\/(\d+|x) (.+?) (artifact )?creature tokens?(?: with (.+))?$/i.exec(text);
  if (!m) return null;
  const words = m[3]!.split(/ and |\s+/).filter(Boolean);
  const colors: string[] = [];
  const subtypes: string[] = [];
  for (const w of words) {
    const lower = w.toLowerCase();
    if (lower === "colorless") continue;
    if (lower === "artifact") return null;
    if (COLORS[lower]) colors.push(COLORS[lower]!);
    else if (/^[A-Z]/.test(w)) subtypes.push(w);
    else return null;
  }
  const quoted = [...(m[5] ?? "").matchAll(/"([^"]+)"/g)].map((q) => q[1]!);
  const plain = (m[5] ?? "").replace(/(?:,? and |, )?"[^"]+"/g, "").trim();
  const keywords = plain ? plain.split(/, and |, | and /).map((k) => k.trim().replace(/^\w/, (c) => c.toUpperCase())) : [];
  return { power: m[1]!.toUpperCase(), toughness: m[2]!.toUpperCase(), colors, subtypes, keywords, ...(quoted.length > 0 ? { abilities: quoted } : {}), artifact: !!m[4] };
}

/** Lit « except … » d'une copie ; `null` si une partie n'est pas comprise. */
export const COPY_COLORS: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };

export function parseCopyExcept(text: string): CopyExcept | null {
  const out: CopyExcept = {};
  for (const raw of text.split(/,? and (?=it(?:'s| isn't| has| gains) )|, (?=it(?:'s| has) )/i)) {
    const part = raw.trim();
    let m: RegExpExecArray | null;
    if (/^it(?:'s not| isn't) legendary$/i.test(part)) {
      out.nonLegendary = true;
    } else if ((m = /^it's (white|blue|black|red|green)$/i.exec(part))) {
      out.setColors = [COPY_COLORS[m[1]!.toLowerCase()]!];
    } else if (/^it has no mana cost$/i.test(part)) {
      out.noManaCost = true;
    } else if ((m = /^it's a (\d+)\/(\d+) (white|blue|black|red|green) ([A-Z][a-z]+) with no mana cost$/i.exec(part))) {
      // Éternisation (702.129a) : « it's a 4/4 black Zombie with no mana cost » (le sous-type s'ajoute aux autres).
      out.power = m[1]!;
      out.toughness = m[2]!;
      out.setColors = [COPY_COLORS[m[3]!.toLowerCase()]!];
      out.subtypes = [...(out.subtypes ?? []), m[4]!];
      out.noManaCost = true;
    } else if (/^it (?:has|gains) haste$/i.test(part)) {
      out.haste = true;
    } else if ((m = /^it has "(.+)"$/i.exec(part))) {
      // Mercurial Pretender : une capacité entre guillemets, ajoutée au texte de la copie.
      (out.abilities ??= []).push(m[1]!.replace(/\.?$/, "."));
    } else if ((m = /^it (?:has|gains) ((?:haste|changeling|dethrone|myriad|defender|shadow|wither|infect|intimidate|fear|flash)(?:(?:, | and |, and )(?:changeling|dethrone|myriad|defender|shadow|wither|infect|intimidate|fear|flash|haste))*)$/i.exec(part))) {
      out.keywords = [...(out.keywords ?? []), ...m[1]!.toLowerCase().split(/, and |, | and /)];
    } else if ((m = /^it's (\d+)\/(\d+)$/i.exec(part))) {
      out.power = m[1]!;
      out.toughness = m[2]!;
    } else if ((m = /^it (?:has|gains) ((?:flying|vigilance|lifelink|trample|reach|menace|deathtouch|first strike|double strike|indestructible|hexproof)(?:(?:, | and |, and )(?:flying|vigilance|lifelink|trample|reach|menace|deathtouch|first strike|double strike|indestructible|hexproof))*)$/i.exec(part))) {
      out.keywords = [...(out.keywords ?? []), ...m[1]!.toLowerCase().split(/, and |, | and /)];
    } else if ((m = /^it's an? (?:(\d+)\/(\d+) )?((?:(?:white|blue|black|red|green)(?:,? and |, | ))*)((?:[A-Za-z]+ )*?[A-Za-z]+) in addition to its other (?:colors and types|types)$/i.exec(part))) {
      if (m[1]) {
        out.power = m[1];
        out.toughness = m[2]!;
      }
      const colors = (m[3] ?? "").split(/,? and |, | /).filter(Boolean).map((c) => COPY_COLORS[c.toLowerCase()]!);
      if (colors.length > 0) out.colors = colors;
      for (const w of m[4]!.split(" ")) {
        if (/^(artifact|creature|enchantment|land)$/i.test(w)) (out.types ??= []).push(w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
        else if (/^[A-Z][a-z]+$/.test(w)) (out.subtypes ??= []).push(w);
        else return null;
      }
    } else {
      return null;
    }
  }
  return out;
}

/** Lit les effets d'un éphémère ou d'un rituel. */
/** Coût de surcharge (« Overload {6}{U} »), s'il y en a un. */
export function overloadCost(oracleText: string): string | undefined {
  return /^overload ((?:\{[^}]+\})+)/im.exec(oracleText)?.[1];
}

/**
 * Le texte du sort lancé avec surcharge : sans la ligne de surcharge,
 * « target » remplacé par « each » (règle 702.96b).
 */
export function overloadedText(oracleText: string): string {
  return oracleText
    .split("\n")
    .filter((line) => !/^overload \{/i.test(line))
    .join("\n")
    .replace(/\btarget\b/g, "each")
    .replace(/\bTarget\b/g, "Each");
}

/** Escalade (702.120a) : « Escalate {1} », « Escalate—Tap an untapped creature you control. » (le texte de rappel est déjà retiré). */
const ESCALATE_LINE = /^escalate\s*(?:—|-)?\s*(.+?)\.?$/i;

export function parseEscalate(line: string): NonNullable<SpellEffects["escalate"]> | null {
  const m = ESCALATE_LINE.exec(line.trim());
  if (!m) return null;
  if (/^(?:\{[^}]+\})+$/.test(m[1]!)) return { mana: m[1]! };
  const tap = /^tap an untapped (.+)$/i.exec(m[1]!);
  const filter = tap && parsePermanentFilter(tap[1]!);
  return filter ? { tap: { ...filter, controller: "you" } } : null;
}

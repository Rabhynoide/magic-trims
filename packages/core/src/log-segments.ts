/**
 * Découpe d'une ligne du journal pour l'afficher en couleur : noms de cartes
 * (zoom au survol), noms de joueurs, pertes et gains de points de vie,
 * blessures, nombres. Pure (pas de DOM) pour être testée ici.
 */

export type LogSegmentKind = "text" | "card" | "player" | "loss" | "gain" | "number";

export interface LogSegment {
  kind: LogSegmentKind;
  text: string;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Pas de lettre ni de chiffre collé avant ou après (« Ours » ne prend pas « Oursins »). */
const bounded = (alts: string[]) => `(?<![\\p{L}\\p{N}])(?:${alts.join("|")})(?![\\p{L}\\p{N}])`;

const LOSS = String.raw`(?:perd(?:ent)?|paie(?:nt)?)\s+\d+\s+(?:PV|points?\s+de\s+vie)|inflige(?:nt)?\s+\d+\s+blessures?`;
const GAIN = String.raw`gagne(?:nt)?\s+\d+\s+(?:PV|points?\s+de\s+vie)`;
const NUMBER = String.raw`(?<![\p{L}\p{N}{])[+-]?\d+(?:\/[+-]?\d+)?(?![\p{L}\p{N}}])`;

const cache = new Map<string, RegExp>();

/** Segments de `text`, avec les noms de cartes `cards` et de joueurs `players` à repérer. */
export function logSegments(text: string, cards: string[], players: string[]): LogSegment[] {
  const key = `${cards.join("\u0000")}\u0001${players.join("\u0000")}`;
  let re = cache.get(key);
  if (!re) {
    const byLength = (list: string[]) => [...new Set(list.filter((n) => n.trim().length > 1))].sort((a, b) => b.length - a.length).map(escape);
    const c = byLength(cards);
    const p = byLength(players);
    const parts = [
      c.length > 0 ? `(?<card>${bounded(c)})` : null,
      p.length > 0 ? `(?<player>${bounded(p)})` : null,
      `(?<loss>${LOSS})`,
      `(?<gain>${GAIN})`,
      `(?<number>${NUMBER})`,
    ].filter(Boolean);
    re = new RegExp(parts.join("|"), "gu");
    if (cache.size > 50) cache.clear();
    cache.set(key, re);
  }
  const out: LogSegment[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    const index = m.index ?? 0;
    if (index > last) out.push({ kind: "text", text: text.slice(last, index) });
    const groups = m.groups ?? {};
    const kind = (["card", "player", "loss", "gain", "number"] as const).find((k) => groups[k] !== undefined) ?? "text";
    out.push({ kind, text: m[0] });
    last = index + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}

/** Genre de ligne du journal : début de tour, changement d'étape, ou ligne ordinaire. */
export function logLineKind(text: string): "turn" | "step" | "plain" {
  if (/^Tour \d+/.test(text)) return "turn";
  if (/ passe à (?:l'étape|la (?:seconde )?phase)/.test(text)) return "step";
  return "plain";
}

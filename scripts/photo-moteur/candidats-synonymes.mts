// Candidats de synonymes : lignes Oracle non lues qui ne diffèrent que d'UN mot d'une ligne déjà lue (substitution, insertion ou suppression).
// Les chiffres, le mana et le nom de la carte sont normalisés. Sortie : les écarts (mot non lu → mot lu) classés par nombre de cartes Commander.
// Usage : npx tsx scripts/photo-moteur/candidats-synonymes.mts [oracle-cards.jsonl] [sortie.json]
import { readFileSync, writeFileSync } from "node:fs";
import { oracleCards } from "./oracle-cache.mts";
const root = process.env.ROOT ?? process.cwd();
const { cardSupport } = await import(root + "/packages/core/src/effects.ts");
const oracle = await oracleCards(process.argv[2]);
const out = process.argv[3] ?? "candidats-synonymes.json";
const norm = (t: string) => t.toLowerCase().replace(/\{[^}]+\}/g, "M").replace(/\b\d+\b/g, "N").replace(/\s+/g, " ").trim();
type Row = { line: string; typeLine: string; name: string; cards: number };
const rows = new Map<string, Row>();
for (const l of readFileSync(oracle, "utf8").split("\n").filter(Boolean)) {
  const r = JSON.parse(l);
  if (r.legalities?.commander !== "legal") continue;
  const faces = r.card_faces?.length ? r.card_faces : [r];
  for (const f of faces) {
    for (const line of String(f.oracle_text ?? "").split("\n")) {
      const t = line.replace(/\([^)]*\)/g, "").trim();
      if (!t || t.split(" ").length > 30) continue;
      const key = norm(t.split(f.name ?? r.name).join("~"));
      const row = rows.get(key);
      if (row) row.cards++;
      else rows.set(key, { line: t, typeLine: f.type_line ?? r.type_line ?? "", name: f.name ?? r.name, cards: 1 });
    }
  }
}
const read = new Set<string>();
const unread = new Map<string, Row>();
for (const [k, row] of rows) {
  try {
    const s = cardSupport({ name: row.name, typeLine: row.typeLine, oracleText: row.line } as any);
    (s.level === "full" ? read : unread.set(k, row) && null)?.add?.(k);
  } catch {}
}
// Index des lignes lues par « contexte » : la ligne privée d'un groupe de 0 à 4 mots consécutifs (le « milieu »).
// Deux lignes de même contexte dont les milieux diffèrent sont des variantes d'une même tournure.
const MAX = 4, MIN_CTX = 4;
const ctxKeys = (w: string[]) => {
  const keys: [string, string][] = [];
  for (let i = 0; i <= w.length; i++)
    for (let n = 0; n <= MAX && i + n <= w.length; n++) {
      if (w.length - n < MIN_CTX) continue;
      keys.push([`${i}|${w.slice(0, i).join(" ")}|${w.slice(i + n).join(" ")}`, w.slice(i, i + n).join(" ")]);
    }
  return keys;
};
const idx = new Map<string, Map<string, string>>();
for (const k of read) for (const [key, mid] of ctxKeys(k.split(" "))) { let m = idx.get(key); if (!m) idx.set(key, (m = new Map())); if (!m.has(mid)) m.set(mid, k); }
const found = new Map<string, { n: number; ex: string; lue: string }>();
for (const [k, row] of unread) {
  const w = k.split(" ");
  if (w.length < 6 || k.startsWith("•")) continue;
  for (const [key, mid] of ctxKeys(w)) {
    const m = idx.get(key);
    if (!m) continue;
    for (const [other, lue] of m) {
      if (other === mid || (!mid && !other)) continue;
      const pair = `« ${mid} » → « ${other} »`;
      const e = found.get(pair) ?? { n: 0, ex: row.line, lue };
      e.n += row.cards;
      found.set(pair, e);
    }
  }
}
const list = [...found].sort((a, b) => b[1].n - a[1].n);
writeFileSync(out, JSON.stringify(list));
console.log("lignes distinctes", rows.size, "lues", read.size, "non lues", unread.size, "variantes", list.length);
for (const [k, e] of list.slice(0, Number(process.env.TOP ?? 70))) console.log(e.n, k, "|", e.ex.slice(0, 80));

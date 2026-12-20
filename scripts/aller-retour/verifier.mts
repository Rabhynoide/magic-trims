// Test aller-retour de la lecture Oracle (#845) : une carte « full » a toutes ses phrases reconnues, mais rien ne dit qu'elles sont bien lues.
// On compare ce que dit le texte à ce que contient la lecture, ligne par ligne, sur toutes les cartes Commander « full » du bulk :
//  1. nombres, dans les deux sens : un nombre du texte absent de la lecture (« draw three cards » lu sans 3), un nombre de la lecture absent du texte ;
//  2. lignes lues en partie : une capacité lue sur la ligne, mais une partie de la ligne reste dans `unknown` (cardSupport la compte pourtant « auto »).
// Usage : npx tsx scripts/aller-retour/verifier.mts [rapport.json]   (bulk : voir photo-moteur/oracle-cache.mts, ou ORACLE=<fichier>)
// Le rapport liste chaque carte suspecte avec la ligne et l'écart ; il reste des faux positifs (nombre porté par le nom de l'effet :
// « two or more spells » des loups-garous, coven, impending), à trier à la main. Étapes suivantes : voir #845.
import { readFileSync, writeFileSync } from "node:fs";
import { oracleCards } from "../photo-moteur/oracle-cache.mts";
const root = process.env.ROOT ?? process.cwd();
const { cardSupport, parseSpellEffects } = await import(root + "/packages/core/src/effects.ts");
const { parsePermanentAbilities } = await import(root + "/packages/core/src/triggers.ts");
const lines = readFileSync(await oracleCards(), "utf8").split("\n").filter(Boolean);
const WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, twenty: 20 };
// Mots qui ne servent qu'au retour (lecture → texte) : souvent portés par le nom de l'effet (« double strike », « twice that many »).
const WORDS_RETOUR: Record<string, number> = { twice: 2, thrice: 3, double: 2, doubled: 2, triple: 3, tripled: 3, half: 2, second: 2, third: 3, fourth: 4, fifth: 5, tenth: 10, twelfth: 12 };
const CONSTANTES: [RegExp, number][] = [[/max speed/i, 4], [/full party/i, 4]];
const ROMAN: Record<string, number> = { II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7 };
function textNumbers(t: string, braces: boolean): Set<number> {
  const out = new Set<number>();
  if (braces) {
    for (const m of t.matchAll(/\{(\d+)\}/g)) out.add(+m[1]!);
    for (const m of t.matchAll(/((\{[A-Z]\})\2+)/g)) out.add(m[1]!.length / m[2]!.length);
  }
  const s = t.replace(/\{[^}]*\}/g, " ");
  for (const m of s.matchAll(/[+-]?(\d+)\/[+-]?(\d+)/g)) { out.add(+m[1]!); out.add(+m[2]!); }
  for (const m of s.matchAll(/\b[dD]?(\d+)\b/g)) out.add(+m[1]!);
  for (const m of s.matchAll(/\b([a-z]+)\b/gi)) { const w = m[1]!.toLowerCase(); const v = WORDS[w] ?? (braces ? WORDS_RETOUR[w] : undefined); if (v) out.add(v); }
  if (braces) for (const [re, v] of CONSTANTES) if (re.test(s)) out.add(v);
  // « third from the top » : position 2 comptée depuis 0.
  if (braces) for (const m of s.matchAll(/\b(second|third|fourth|fifth) from the top/gi)) out.add(WORDS_RETOUR[m[1]!.toLowerCase()]! - 1);
  for (const m of s.matchAll(/(?:^|\n)((?:[IV]+, )*[IV]+) —/g)) for (const r of m[1]!.split(", ")) if (ROMAN[r]) out.add(ROMAN[r]!);
  return out;
}
// Bornes : « fewer than five » → 4, « more than three » → 4 (lecture seulement).
function bornes(t: string): Set<number> {
  const out = new Set<number>();
  for (const m of t.matchAll(/\b(?:fewer|less) than (\w+)/gi)) { const v = WORDS[m[1]!.toLowerCase()] ?? +m[1]!; if (v) out.add(v - 1); }
  for (const m of t.matchAll(/\b(?:more|greater) than (\w+)/gi)) { const v = WORDS[m[1]!.toLowerCase()] ?? +m[1]!; if (!isNaN(v)) out.add(v + 1); }
  return out;
}
const SKIP = /(?:^|\.)(target|targets#?|index|faceIndex|on|max|maxWithCommander)$/;
function leaves(o: any, path: string, acc: [string, number][]) {
  if (o == null) return;
  if (typeof o === "number") { acc.push([path, o]); return; }
  // Texte gardé tel quel dans la lecture (capacité donnée entre guillemets, corps d'un retardé) : ses nombres, en chiffres ou en lettres.
  if (typeof o === "string") { for (const v of textNumbers(o, false)) acc.push([path + "~", v]); return; }
  if (Array.isArray(o)) { if (/targets$/.test(path) && o.length > 1) acc.push([path + "#", o.length]); o.forEach((v) => leaves(v, path, acc)); return; }
  if (typeof o === "object") for (const [k, v] of Object.entries(o)) { if (k === "unknown") continue; leaves(v, path ? path + "." + k : k, acc); }
}
function compare(text: string, full: string, parsed: any, out: string[]) {
  const acc: [string, number][] = []; leaves(parsed, "", acc);
  const fwd = textNumbers(text, false);
  const back = new Set([...textNumbers(full, true), ...bornes(full)]);
  const pn = new Set(acc.map(([, v]) => Math.abs(v)));
  for (const [p, v] of acc) { const a = Math.abs(v); if (a > 1 && a < 99 && !SKIP.test(p) && !back.has(a)) out.push(`lecture ${p}=${v} absent du texte`); }
  const bo = bornes(text);
  for (const v of fwd) if (v > 1 && !pn.has(v) && ![...bo].some((b) => pn.has(b) && Math.abs(b - v) === 1)) out.push(`texte ${v} absent de la lecture`);
}
const stats: Record<string, number> = {};
const report: any[] = [];
let n = 0;
for (const l of lines) {
  const r = JSON.parse(l);
  if (r.legalities?.commander !== "legal" || ["token", "art_series", "emblem"].includes(r.layout)) continue;
  const faces = r.card_faces?.length > 1 ? r.card_faces.map((f: any) => ({ name: f.name, typeLine: f.type_line ?? r.type_line, oracleText: f.oracle_text ?? "" })) : [{ name: r.name, typeLine: r.type_line ?? "", oracleText: r.oracle_text ?? "" }];
  const data = { name: r.name, typeLine: r.type_line ?? faces[0].typeLine, oracleText: r.oracle_text ?? faces.map((f: any) => f.oracleText).join("\n//\n"), ...(faces.length > 1 ? { faces } : {}) };
  let s; try { s = cardSupport(data as any); } catch { continue; }
  if (s.level !== "full") continue;
  n++;
  const ecarts: { ligne: string; e: string }[] = [];
  for (const f of faces) {
    const nameRe = f.name;
    const sansRappel = (t: string) => t.replace(/\([^)]*\)/g, "");
    if (/\b(Instant|Sorcery)\b/.test(f.typeLine)) {
      const out: string[] = []; compare(sansRappel(f.oracleText).split(nameRe).join("~"), f.oracleText, parseSpellEffects(f.oracleText, f.name, { alternative: true }), out);
      for (const e of out) ecarts.push({ ligne: "(sort)", e });
      continue;
    }
    for (const line of f.oracleText.split("\n")) {
      if (!line.trim()) continue;
      const p = parsePermanentAbilities(line, f.name, f.typeLine);
      if (!p.triggers.length && !p.activated.length && !p.statics.length) continue; // lu ailleurs (mots-clés, mana, coûts)
      const out: string[] = []; compare(sansRappel(line).split(nameRe).join("~"), line, p, out);
      if (p.unknown.length && (p.triggers.length || p.statics.length)) out.push(`ligne lue en partie : « ${p.unknown.join(" / ")} »`);
      for (const e of out) ecarts.push({ ligne: line, e });
    }
  }
  if (ecarts.length) { report.push({ name: r.name, ecarts }); for (const e of new Set(ecarts.map((x) => x.e.startsWith("ligne lue") ? "ligne lue en partie" : x.e.replace(/=-?\d+|\d+/g, "N")))) stats[e] = (stats[e] ?? 0) + 1; }
}
console.log("cartes full", n, "avec écart", report.length);
console.log(Object.entries(stats).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, v]) => `${v}\t${k}`).join("\n"));
writeFileSync(process.argv[2] ?? "/tmp/ar.json", JSON.stringify(report, null, 1));

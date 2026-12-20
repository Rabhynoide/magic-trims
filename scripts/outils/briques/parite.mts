// Parité de lecture d'un lot de briques combinables (#846) : la lecture d'une référence (worktree), normalisée vers la nouvelle forme,
// doit être identique à la lecture actuelle, face par face, sur tout le bulk. Lots 1 à 3 : brique « durée » ; lots 4 et 5 : brique « sujet » ; lot 6 : brique « instead » ; lot 7 : brique « unless … pays » ; lot 8 : restes.
//   git worktree add /tmp/ref origin/main && ln -s $PWD/node_modules /tmp/ref/node_modules
//   REF=/tmp/ref npx tsx scripts/outils/briques/parite.mts <oracle-cards.jsonl>
// Pour un lot suivant : adapter `norm` (ancienne forme → nouvelle).
import { readFileSync } from "node:fs";
const A = `${process.env.REF ?? "/tmp/ref"}/packages/core/src`, B = `${process.cwd()}/packages/core/src`;
const ea = await import(A + "/effects.ts"), ta = await import(A + "/triggers.ts");
const eb = await import(B + "/effects.ts"), tb = await import(B + "/triggers.ts");
// Lots 1 à 5 (briques « durée » et « sujet ») : voir l'historique git de ce fichier. Lot 6 (brique « instead ») : les conditions
// niées `ifNotKicked`, `ifNotGift`, `ifNotPaid`, `ifNotMainPhase`, `ifNotCastAlt` deviennent `false` / `{ not }` sur la condition.
function norm(o: any): any {
  if (Array.isArray(o)) return o.map(norm);
  if (o && typeof o === "object") {
    const r: any = {};
    for (const [k, v] of Object.entries(o)) r[k] = norm(v);
    for (const k of ["Kicked", "Gift", "Paid", "MainPhase"]) if (r[`ifNot${k}`]) { if (`if${k}` in r) r.__conflit = true; r[`if${k}`] = false; delete r[`ifNot${k}`]; }
    // Lot 8 (restes) : Satya `delayedAtEnd.unlessEnergyMv` → `unless`, Uro `sacrificeSelf.unlessEscaped` → `ifEscaped: false`.
    if (r.type === "delayedAtEnd" && r.unlessEnergyMv) { delete r.unlessEnergyMv; r.unless = { payer: "you", energy: "manaValue" }; }
    if (r.type === "sacrificeSelf" && r.unlessEscaped) { delete r.unlessEscaped; r.ifEscaped = false; }
    // Lot 7 (brique « unless … pays ») : `counter.unlessPay` / `unlessPayPer` deviennent `counter.unless` (le `Unless` des déclenchées).
    if (r.type === "counter" && (r.unlessPay || r.unlessPayPer)) { r.unless = { payer: "targetController", ...(r.unlessPay ? { mana: r.unlessPay } : {}), ...(r.unlessPayPer ? { manaPer: r.unlessPayPer } : {}) }; delete r.unlessPay; delete r.unlessPayPer; }
    if (r.ifNotCastAlt) { if ("ifCastAlt" in r) r.__conflit = true; r.ifCastAlt = { not: r.ifNotCastAlt }; delete r.ifNotCastAlt; }
    return r;
  }
  return o;
}
const canon = (o: any) => JSON.stringify(o, (_k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v));
let n = 0, diff = 0;
for (const l of readFileSync(process.argv[2]!, "utf8").split("\n")) {
  if (!l) continue; const r = JSON.parse(l);
  if (["token", "art_series", "emblem"].includes(r.layout)) continue;
  const faces = r.card_faces?.length > 1 ? r.card_faces.map((f: any) => ({ name: f.name, typeLine: f.type_line ?? r.type_line, oracleText: f.oracle_text ?? "" })) : [{ name: r.name, typeLine: r.type_line ?? "", oracleText: r.oracle_text ?? "" }];
  for (const f of faces) {
    const spell = /\b(Instant|Sorcery)\b/.test(f.typeLine);
    let a, b;
    try {
      a = spell ? ea.parseSpellEffects(f.oracleText, f.name, { alternative: true }) : ta.parsePermanentAbilities(f.oracleText, f.name, f.typeLine);
      b = spell ? eb.parseSpellEffects(f.oracleText, f.name, { alternative: true }) : tb.parsePermanentAbilities(f.oracleText, f.name, f.typeLine);
    } catch (e) { console.log("ERR", r.name, String(e).slice(0, 100)); diff++; continue; }
    n++;
    if (canon(norm(a)) !== canon(b)) { diff++; if (diff <= 10) console.log("DIFF", r.name); }
  }
}
console.log("faces", n, "différences", diff);

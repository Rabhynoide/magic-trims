// Parité de lecture d'un lot de briques combinables (#846) : la lecture d'une référence (worktree), normalisée vers la nouvelle forme,
// doit être identique à la lecture actuelle, face par face, sur tout le bulk. Lots 1 à 3 : brique « durée ».
//   git worktree add /tmp/ref origin/main && ln -s $PWD/node_modules /tmp/ref/node_modules
//   REF=/tmp/ref npx tsx scripts/outils/briques/parite.mts <oracle-cards.jsonl>
// Pour un lot suivant : adapter `norm` (ancienne forme → nouvelle).
import { readFileSync } from "node:fs";
const A = `${process.env.REF ?? "/tmp/ref"}/packages/core/src`, B = `${process.cwd()}/packages/core/src`;
const ea = await import(A + "/effects.ts"), ta = await import(A + "/triggers.ts");
const eb = await import(B + "/effects.ts"), tb = await import(B + "/triggers.ts");
const TYPES = new Set(["pumpTarget", "grantAll", "animate", "setBasePT", "loseAllAbilities", "delayedTrigger", "grantTriggerSelf", "becomeCopy", "othersBecomeCopy", "addCardTypes", "preventDamage"]);
function norm(o: any): any {
  if (Array.isArray(o)) return o.map(norm);
  if (o && typeof o === "object") {
    const r: any = {};
    for (const [k, v] of Object.entries(o)) r[k] = norm(v);
    if (TYPES.has(r.type)) {
      const d = r.forever ? "forever" : r.untilNextTurn ? "untilYourNextTurn" : r.whileControlSource ? "whileControlSource" : undefined;
      delete r.forever; delete r.untilNextTurn; delete r.whileControlSource;
      if (d) r.duration = d;
    }
    // (lot 2, takeControl : l'absence de champ voulait dire « pour toujours » ; règle retirée, la référence est maintenant main après le lot 2.)
    if (r.type === "emblem" && !r.duration) { r.duration = r.untilYourNextTurn ? "untilYourNextTurn" : "forever"; delete r.untilYourNextTurn; }
    if (r.type === "playExiledThisTurn" && (r.untilNextTurnEnd || r.untilNextEndStep)) { r.duration = r.untilNextTurnEnd ? "untilEndOfYourNextTurn" : "untilYourNextEndStep"; delete r.untilNextTurnEnd; delete r.untilNextEndStep; }
    if (r.type === "token" && (r.hasteEOT || r.hasteForever)) { r.gainsHaste = r.hasteForever ? { duration: "forever" } : {}; delete r.hasteEOT; delete r.hasteForever; }
    if (r.type === "noMaxHandSize" && (r.duration === "game" || r.duration === "nextTurn")) r.duration = r.duration === "game" ? "forever" : "untilYourNextTurn";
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

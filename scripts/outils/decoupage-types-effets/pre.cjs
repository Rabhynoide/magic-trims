// Prétraitement : coupe l'union `EffectBase` de effects-types.ts en EffectPart1..N (aux frontières de membres). Usage : node pre.cjs <racine> [N]
const fs = require("fs");
const root = process.argv[2], N = +(process.argv[3] || 8);
const f = root + "/packages/core/src/effects-types.ts";
const L = fs.readFileSync(f, "utf8").split("\n");
const start = L.findIndex((l) => l.startsWith("type EffectBase ="));
let end = start + 1; while (!L[end].endsWith(";") || !/^  \| /.test(L.slice(start + 1, end + 1).reverse().find((l) => /^  \| /.test(l)) ?? "")) end++;
// fin de l'union = première ligne finissant par « ; » à indentation de membre après le dernier membre : on cherche la ligne « winIfLibraryAtMost »
end = L.findIndex((l) => l.includes('type: "winIfLibraryAtMost"'));
if (!L[end].endsWith(";")) throw new Error("fin de l'union non trouvée");
const starts = []; for (let i = start + 1; i <= end; i++) if (/^  \| /.test(L[i])) starts.push(i);
const total = end - start; const cuts = [start + 1];
for (let k = 1; k < N; k++) { const target = start + 1 + Math.round((total * k) / N); let c = starts.find((s) => s >= target); while (/^\s*(\/\*\*|\*|\/\*)/.test(L[c - 1])) c--; if (c > cuts[cuts.length - 1]) cuts.push(c); }
cuts.push(end + 1);
const out = L.slice(0, start);
const parts = [];
for (let k = 0; k < cuts.length - 1; k++) {
  const seg = L.slice(cuts[k], cuts[k + 1]); const name = "EffectPart" + (k + 1); parts.push(name);
  if (k < cuts.length - 2) { seg[seg.length - 1] = seg[seg.length - 1] + ";"; }
  out.push("type " + name + " =", ...seg, "");
}
out.push("type EffectBase = " + parts.join(" | ") + ";");
out.push(...L.slice(end + 1));
fs.writeFileSync(f, out.join("\n"));
console.log(parts.length, "parties", cuts);

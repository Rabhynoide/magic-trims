import { readFileSync } from "node:fs";
const { cardSupport } = await import(process.cwd() + "/packages/core/src/effects.ts");
const names = new Set(process.argv.slice(2));
const found = new Set<string>();
for (const l of readFileSync("/mnt/project-files/donnees/oracle-cards-20261201100205.jsonl","utf8").split("\n")) {
  if (!l) continue; const r = JSON.parse(l); if (!names.has(r.name) || found.has(r.name)) continue; found.add(r.name);
  const faces = r.card_faces?.length ? r.card_faces : [r];
  const text = r.oracle_text ?? faces.map((f:any)=>f.oracle_text).join("\n//\n");
  const s = cardSupport({ name: r.name, typeLine: r.type_line ?? faces[0].type_line, oracleText: text } as any);
  console.log("##", r.name, s.level, "\n" + text + "\n -> unknown:", JSON.stringify(s.unknown));
}

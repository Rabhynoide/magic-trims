// Photo du moteur sur toutes les cartes Oracle : niveau, phrases non lues, et empreinte des lectures (effets + capacités).
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { oracleCards } from "./oracle-cache.mts";
const root = process.env.ROOT ?? process.cwd();
const { cardSupport } = await import(root + "/packages/core/src/effects.ts");
const { parseSpellEffects } = await import(root + "/packages/core/src/effects.ts");
const { parsePermanentAbilities } = await import(root + "/packages/core/src/triggers.ts");
const out = process.argv[2]!;
const oracle = await oracleCards(process.argv[3]); // en cache dans /mnt/project-files/donnees/ (voir oracle-cache.mts)
const lines = readFileSync(oracle, "utf8").split("\n").filter(Boolean);
const res: Record<string, any> = {};
for (const l of lines) {
  const r = JSON.parse(l);
  if (r.layout === "token" || r.layout === "art_series" || r.layout === "emblem" || /Card|Token/.test(r.type_line ?? "") && !r.oracle_text && !r.card_faces) continue;
  const faces = (r.card_faces ?? []).filter((f: any) => f.oracle_text !== undefined).map((f: any) => ({ name: f.name, typeLine: f.type_line ?? r.type_line, oracleText: f.oracle_text ?? "" }));
  const data = { name: r.name, typeLine: r.type_line ?? faces[0]?.typeLine ?? "", oracleText: r.oracle_text ?? faces.map((f: any) => f.oracleText).join("\n//\n"), ...(faces.length > 1 ? { faces } : {}) };
  try {
    const s = cardSupport(data as any);
    const fs = faces.length > 1 ? faces : [data];
    const parsed = fs.map((f: any) => /\b(Instant|Sorcery)\b/.test(f.typeLine) ? parseSpellEffects(f.oracleText, f.name, { alternative: true }) : parsePermanentAbilities(f.oracleText, f.name, f.typeLine));
    const h = createHash("md5").update(JSON.stringify(parsed)).digest("hex").slice(0, 12);
    res[r.name] = { l: s.level, u: s.unknown, h, c: r.legalities?.commander === "legal" };
  } catch (e) { res[r.name] = { err: String(e).slice(0, 200) }; }
}
writeFileSync(out, JSON.stringify(res));
const v = Object.values(res);
const cmd = v.filter((x: any) => x.c);
console.log("cartes", v.length, "full", v.filter((x: any) => x.l === "full").length, "| commander", cmd.length, "full", cmd.filter((x: any) => x.l === "full").length, "partial", cmd.filter((x: any) => x.l === "partial").length, "erreurs", v.filter((x: any) => x.err).length);

import { it } from "vitest";
import { writeFileSync } from "node:fs";
import { parsePermanentAbilities, parseSpellEffects } from "../src/index.js";
import { real } from "./ahoy-aide.js";
it("x", () => {
  const out: string[] = [];
  for (const n of (process.env.CARDS ?? "").split("|")) {
    if (n.startsWith("TXT:")) { out.push(n + " => " + JSON.stringify(parseSpellEffects(n.slice(4), "X"))); continue; }
    const c = real(n);
    const a = /Instant|Sorcery/.test(c.typeLine) ? parseSpellEffects(c.oracleText!, c.name) : parsePermanentAbilities(c.oracleText!, c.name, c.typeLine);
    out.push(n + "\n" + JSON.stringify(a));
  }
  writeFileSync("/tmp/w/t2.txt", out.join("\n"));
});

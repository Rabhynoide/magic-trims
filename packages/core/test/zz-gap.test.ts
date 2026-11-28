// @ts-nocheck
import { it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { writeFileSync } from "node:fs";
import deck from "./kotori-oracle.json" with { type: "json" };
it("gaps", () => {
  const out: string[] = [];
  for (const c of deck as any[]) { const s = cardSupport(c); if (s.level !== "full") out.push(`${c.name} [${s.level}]\n  ` + s.unknown.join("\n  ")); }
  writeFileSync("/tmp/claude-0/s/gaps.txt", out.join("\n"));
});

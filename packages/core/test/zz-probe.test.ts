// @ts-nocheck
import { it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { readFileSync, writeFileSync } from "node:fs";
it("probe", () => {
  const items = JSON.parse(readFileSync("/tmp/claude-0/s/probe.json", "utf8")) as { t: string; o: string }[];
  writeFileSync("/tmp/claude-0/s/probe.out", items.map((i) => `${i.o.slice(0, 70)} => ${JSON.stringify(cardSupport({ name: "Test Card", typeLine: i.t, oracleText: i.o } as never))}`).join("\n"));
});

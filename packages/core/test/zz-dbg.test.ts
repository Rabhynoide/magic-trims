import { it } from "vitest";
import { parseSpellEffects, cardSupport } from "../src/effects.js";
import { real } from "./mister-fantastic-helpers.js";
it("d", () => {
  const c = real("Collective Effort");
  console.log("RES", JSON.stringify(parseSpellEffects(c.oracleText, c.name)), JSON.stringify(cardSupport(c)));
});

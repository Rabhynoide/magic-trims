import { it } from "vitest";
import { parseSpellEffects } from "../src/effects.js";
it("r", () => {
  for (const t of ["Mill three cards, then return a creature or planeswalker card from your graveyard to your hand.", "Mill three cards", "Return a creature or planeswalker card from your graveyard to your hand"]) {
  const r = parseSpellEffects(t, "N"); console.log("RPT", t, JSON.stringify(r)); }
});

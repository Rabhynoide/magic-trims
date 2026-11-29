import { it } from "vitest";
import { parsePermanentAbilities } from "../src/triggers.js";
it("d", () => {
  const r3 = parsePermanentAbilities("At the beginning of your upkeep, you may cast that card without paying its mana cost. If that spell would be put into your graveyard, exile it instead.", "Power Pack", "");
  console.log("RES3", JSON.stringify(r3));
});

import { describe, expect, it } from "vitest";
import { cardSupport, parseSpellEffects } from "../src/effects.js";

describe("corps des capacités réflexes", () => {
  it("lit « deals N damage to target non-Dragon creature » (Glorybringer)", () => {
    const r = parseSpellEffects("~ deals 4 damage to target non-Dragon creature an opponent controls.", "~");
    expect(r.unknown).toEqual([]);
    expect(r.effects[0]?.type).toBe("damage");
  });
  it("Glorybringer, Rhonas's Stalwart et Anep sont gérées", () => {
    const g = cardSupport({ name: "Glorybringer", typeLine: "Creature — Dragon", oracleText: "Flying, haste\nYou may exert this creature as it attacks. When you do, it deals 4 damage to target non-Dragon creature an opponent controls." } as any);
    expect(g.level).toBe("full");
    const r = cardSupport({ name: "Rhonas's Stalwart", typeLine: "Creature — Jackal", oracleText: "Vigilance\nYou may exert this creature as it attacks. When you do, it gets +1/+1 until end of turn and can't be blocked by creatures with power 2 or less this turn." } as any);
    expect(r.level).toBe("full");
  });
});

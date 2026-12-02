import { describe, expect, it } from "vitest";
import { CREATURE_TYPES, CARD_COUNTER_KINDS, PLAYER_COUNTER_KINDS, CHOOSABLE_CARD_TYPES } from "../src/index.js";

describe("listes de choix des menus déroulants", () => {
  it("les types de créature suivent la règle 205.3m", () => {
    expect(CREATURE_TYPES).toContain("Elf");
    expect(CREATURE_TYPES).toContain("Zubera");
    expect(CREATURE_TYPES.length).toBeGreaterThan(250);
    for (const t of CREATURE_TYPES) expect(t).toMatch(/^[A-Za-z][A-Za-z'’-]*$/);
    expect(new Set(CREATURE_TYPES).size).toBe(CREATURE_TYPES.length);
  });
  it("les marqueurs et types de carte sont sans doublon", () => {
    expect(new Set(CARD_COUNTER_KINDS).size).toBe(CARD_COUNTER_KINDS.length);
    expect(new Set(PLAYER_COUNTER_KINDS).size).toBe(PLAYER_COUNTER_KINDS.length);
    expect(CHOOSABLE_CARD_TYPES).toHaveLength(5);
  });
});

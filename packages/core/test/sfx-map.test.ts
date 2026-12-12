import { describe, expect, it } from "vitest";
import { sfxBatch, sfxFor } from "../../app/src/renderer/src/sfx-map.js";

describe("effets sonores", () => {
  it("associe un son aux événements", () => {
    expect(sfxFor({ kind: "draw", playerId: "a", count: 1 })).toBe("draw");
    expect(sfxFor({ kind: "leave", cardId: "c", to: "exile", owner: "a" })).toBe("exile");
    expect(sfxFor({ kind: "leave", cardId: "c", to: "hand", owner: "a" })).toBeNull();
    expect(sfxFor({ kind: "resolve", cardId: "c", to: "battlefield" })).toBeNull();
    expect(sfxFor({ kind: "damage", target: { player: "a" }, amount: 3, heal: true, big: false })).toBe("heal");
    expect(sfxFor({ kind: "end", result: "draw" })).toBeNull();
  });
  it("ne joue qu'un son par nom dans une rafale", () => {
    const d = { kind: "damage", target: { player: "a" }, amount: 1, heal: false, big: false } as const;
    expect(sfxBatch([d, d, { kind: "draw", playerId: "a", count: 2 }, d])).toEqual(["damage", "draw"]);
  });
});

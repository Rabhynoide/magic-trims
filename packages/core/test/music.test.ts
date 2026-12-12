import { describe, expect, it } from "vitest";
import { pisteSuivante } from "../../app/src/renderer/src/music-liste.js";

describe("musique d'ambiance", () => {
  it("ne rejoue pas le même morceau deux fois de suite", () => {
    expect(pisteSuivante(3, 1, () => 1 / 3)).toBe(2);
    expect(pisteSuivante(3, 0, () => 0.9)).toBe(2);
    expect(pisteSuivante(2, 1, () => 0.9)).toBe(0);
  });
  it("un seul morceau : toujours lui", () => {
    expect(pisteSuivante(1, 0)).toBe(0);
    expect(pisteSuivante(0, null)).toBe(0);
  });
});

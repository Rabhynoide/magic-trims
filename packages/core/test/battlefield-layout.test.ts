import { describe, expect, it } from "vitest";
import { CARD_RATIO, battlefieldCardWidth } from "../src/index.js";

describe("taille des cartes du champ de bataille", () => {
  it("prend la taille maximale quand il y a de la place", () => {
    expect(battlefieldCardWidth(1200, 600, [{ count: 3, tapped: 0 }, { count: 0, tapped: 0 }, { count: 4, tapped: 0 }])).toBe(160);
  });

  it("rapetisse quand une rangée se remplit", () => {
    const peu = battlefieldCardWidth(1200, 600, [{ count: 4, tapped: 0 }]);
    const beaucoup = battlefieldCardWidth(1200, 600, [{ count: 12, tapped: 0 }]);
    expect(beaucoup).toBeLessThan(peu);
    // 12 cartes et 11 écarts tiennent sur la ligne.
    expect(12 * beaucoup + 11 * 6).toBeLessThanOrEqual(1200);
    expect(12 * (beaucoup + 1) + 11 * 6).toBeGreaterThan(1200);
  });

  it("tient compte de la hauteur : les rangées remplies s'empilent", () => {
    const w = battlefieldCardWidth(2000, 300, [{ count: 2, tapped: 0 }, { count: 1, tapped: 0 }, { count: 3, tapped: 0 }]);
    expect(3 * w * CARD_RATIO + 2 * 13).toBeLessThanOrEqual(300);
  });

  it("une carte engagée occupe sa hauteur en largeur (pas de chevauchement)", () => {
    const sans = battlefieldCardWidth(500, 1000, [{ count: 5, tapped: 0 }]);
    const avec = battlefieldCardWidth(500, 1000, [{ count: 5, tapped: 5 }]);
    expect(avec).toBeLessThan(sans);
    expect(5 * avec * CARD_RATIO + 4 * 6).toBeLessThanOrEqual(500);
  });

  it("ne descend pas sous le minimum (le champ de bataille défile alors)", () => {
    expect(battlefieldCardWidth(300, 100, [{ count: 40, tapped: 0 }])).toBe(40);
  });
});

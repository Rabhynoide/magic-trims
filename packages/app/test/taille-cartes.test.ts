import { describe, expect, it } from "vitest";
import { ECART, tailleVignettes } from "../src/renderer/src/screens/table/taille-cartes";

describe("taille des vignettes du champ de bataille", () => {
  it("grandit jusqu'au maximum quand la table est peu remplie", () => {
    expect(tailleVignettes(1200, 500, 2, [1, 2])).toEqual({ creature: { w: 170, h: 204 }, bas: { w: 120, h: 86 } });
  });

  it("garde chaque rangée sur une ligne tant que les vignettes restent lisibles", () => {
    const { creature, bas } = tailleVignettes(600, 300, 7, [2, 4]);
    expect(7 * creature.w + 6 * ECART).toBeLessThanOrEqual(600);
    expect(6 * bas.w + 5 * ECART).toBeLessThanOrEqual(600);
    expect(creature.h + bas.h + ECART).toBeLessThanOrEqual(300);
  });

  it("replie les rangées sur une table chargée, sans descendre sous le minimum", () => {
    const { creature } = tailleVignettes(460, 300, 20, [3, 5]);
    expect(20 * creature.w).toBeGreaterThan(460);
    expect(creature.w).toBeGreaterThanOrEqual(34);
    expect(tailleVignettes(100, 40, 30, [10, 20]).creature.w).toBe(34);
  });

  it("ne laisse pas les créatures du joueur passer sous 56 × 64 dans un champ étroit", () => {
    const sans = tailleVignettes(440, 155, 10, [3, 5]).creature;
    expect(sans.h).toBeLessThan(64);
    const avec = tailleVignettes(440, 155, 10, [3, 5], 176, true).creature;
    expect(avec.w).toBeGreaterThanOrEqual(56);
    expect(avec.h).toBeGreaterThanOrEqual(64);
  });

  it("ne change rien dans un champ large", () => {
    expect(tailleVignettes(1200, 200, 30, [3, 5], 176, true)).toEqual(tailleVignettes(1200, 200, 30, [3, 5], 176));
  });
});

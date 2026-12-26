import { describe, expect, it } from "vitest";
import { arret, bilan, partNouveau, placesNouveau, planPaires, PAIRES_MIN } from "../../../scripts/bots/duel-logique.mjs";

describe("duel ancien bot contre nouveau", () => {
  it("échange les places à la seconde partie d'une paire", () => {
    expect(placesNouveau(4, 0)).toEqual([true, false, true, false]);
    expect(placesNouveau(4, 1)).toEqual([false, true, false, true]);
  });

  it("prolonge le même plan quand on demande plus de paires", () => {
    const court = planPaires(9, 2, 7, 5);
    expect(planPaires(9, 2, 30, 5).slice(0, 7)).toEqual(court);
    expect(court.every((p) => new Set(p.ordre).size === 2)).toBe(true);
  });

  it("partage une partie sans vainqueur selon les places", () => {
    expect(partNouveau([0], [true, false])).toBe(1);
    expect(partNouveau([1], [true, false])).toBe(0);
    expect(partNouveau([], [true, false])).toBe(0.5);
  });

  it("s'arrête dès que l'écart est net, dans un sens ou dans l'autre", () => {
    const fort = Array.from({ length: 500 }, (_, i) => (i % 3 === 0 ? 0.5 : 1));
    expect(arret(fort, 0.05)).toMatchObject({ verdict: "meilleur", paires: PAIRES_MIN });
    expect(arret(fort.map((s) => 1 - s), 0.05)).toMatchObject({ verdict: "pas-de-gain", paires: PAIRES_MIN });
    expect(arret(Array<number>(100).fill(0.5), 0.05).verdict).toBe("pas-de-gain");
  });

  it("ne conclut pas trop tôt, ni au-delà d'une paire pas encore finie", () => {
    expect(bilan(Array<number>(PAIRES_MIN - 1).fill(1), 0.05).verdict).toBe("indecis");
    expect(arret([1, 1, undefined, ...Array<number>(100).fill(1)], 0.05)).toMatchObject({ paires: 2, verdict: "indecis" });
  });
});

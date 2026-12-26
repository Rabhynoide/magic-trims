import { describe, expect, it } from "vitest";
import { eloNiveaux, forceDecks, planDecks, proposerDepart, wilson } from "../../../scripts/bots/classement-logique.mjs";

describe("classement des decks et des niveaux de bot", () => {
  it("le plan donne à chaque deck autant de parties à chaque ronde et se reproduit", () => {
    const plan = planDecks(10, 4, 3, 5);
    expect(plan).toHaveLength(9);
    expect(planDecks(10, 4, 3, 5)).toEqual(plan);
    for (const p of plan) expect(new Set(p.ordre).size).toBe(4);
    const vus = Array<number>(10).fill(0);
    for (const p of plan) for (const d of p.ordre) vus[d]!++;
    expect(Math.min(...vus)).toBeGreaterThanOrEqual(3);
  });

  it("l'intervalle de Wilson se resserre avec le nombre de parties", () => {
    const petit = wilson(5, 20), grand = wilson(50, 200);
    expect(grand.haut - grand.bas).toBeLessThan(petit.haut - petit.bas);
    expect(petit.bas).toBeLessThan(0.25);
    expect(petit.haut).toBeGreaterThan(0.25);
  });

  it("le taux de victoire compte toutes les places ; une partie sans vainqueur n'est une victoire pour personne", () => {
    const f = forceDecks([
      { decks: ["A", "B"], vainqueurs: ["A"], fin: "victoire" },
      { decks: ["A", "B"], vainqueurs: ["A"], fin: "victoire" },
      { decks: ["A", "B"], vainqueurs: [], fin: "limite" },
    ], ["A", "B"]);
    expect(f[0]).toMatchObject({ deck: "A", parties: 3, victoires: 2, sansVainqueur: 1 });
    expect(f[1]).toMatchObject({ deck: "B", victoires: 0 });
  });

  it("la proposition de départ varie les couleurs parmi les decks de niveau proche", () => {
    const mk = (deck: string, taux: number, identite: string[]) => ({ deck, parties: 100, victoires: Math.round(taux * 100), sansVainqueur: 0, taux, ...wilson(Math.round(taux * 100), 100), identite });
    const forces = [mk("a", 0.25, ["W"]), mk("b", 0.26, ["U"]), mk("c", 0.24, ["B"]), mk("d", 0.25, ["R"]), mk("e", 0.27, ["G"]), mk("f", 0.25, ["G"]), mk("g", 0.6, ["W", "U"]), mk("h", 0.05, ["B", "R"])];
    const { choisis } = proposerDepart(forces);
    expect(choisis.length).toBeGreaterThanOrEqual(5);
    expect(choisis.map((c) => c.deck)).not.toContain("g");
    expect(choisis.map((c) => c.deck)).not.toContain("h");
    expect(new Set(choisis.flatMap((c) => c.identite)).size).toBe(5);
  });

  it("l'Elo place le niveau qui gagne le plus au-dessus, et ancre le premier à 1000", () => {
    const niveaux = ["facile", "moyen", "difficile"];
    const rs = [
      ...Array.from({ length: 30 }, () => ({ niveaux, vainqueurs: ["difficile"], fin: "victoire" })),
      ...Array.from({ length: 12 }, () => ({ niveaux, vainqueurs: ["moyen"], fin: "victoire" })),
      ...Array.from({ length: 4 }, () => ({ niveaux, vainqueurs: ["facile"], fin: "victoire" })),
      { niveaux, vainqueurs: [], fin: "limite" },
    ];
    const e = eloNiveaux(rs, niveaux, "facile");
    expect(e.facile).toBe(1000);
    expect(e.moyen).toBeGreaterThan(e.facile!);
    expect(e.difficile).toBeGreaterThan(e.moyen!);
  });
});

import { describe, expect, it } from "vitest";
import { logLineKind, logSegments } from "../src/index.js";

describe("couleurs du journal", () => {
  it("repère cartes, joueurs, blessures et nombres", () => {
    const s = logSegments("Foudre inflige 3 blessures à Bruno.", ["Foudre", "Ours"], ["Alice", "Bruno"]);
    expect(s).toEqual([
      { kind: "card", text: "Foudre" },
      { kind: "text", text: " " },
      { kind: "loss", text: "inflige 3 blessures" },
      { kind: "text", text: " à " },
      { kind: "player", text: "Bruno" },
      { kind: "text", text: "." },
    ]);
  });

  it("pertes et gains de PV, nombres et +1/+1", () => {
    const s = logSegments("Alice gagne 4 PV, Bruno perd 2 points de vie et met 1 marqueur +1/+1.", [], ["Alice", "Bruno"]);
    expect(s.filter((x) => x.kind !== "text")).toEqual([
      { kind: "player", text: "Alice" },
      { kind: "gain", text: "gagne 4 PV" },
      { kind: "player", text: "Bruno" },
      { kind: "loss", text: "perd 2 points de vie" },
      { kind: "number", text: "1" },
      { kind: "number", text: "+1/+1" },
    ]);
  });

  it("préfère le nom le plus long et respecte les limites de mots", () => {
    const s = logSegments("Ours géant attaque. Oursins ne compte pas.", ["Ours", "Ours géant"], []);
    expect(s.filter((x) => x.kind === "card").map((x) => x.text)).toEqual(["Ours géant"]);
  });

  it("ne colore pas les symboles de mana", () => {
    const s = logSegments("Alice ajoute {2}.", [], ["Alice"]);
    expect(s.some((x) => x.kind === "number")).toBe(false);
  });

  it("genre de ligne", () => {
    expect(logLineKind("Tour 3 : Alice.")).toBe("turn");
    expect(logLineKind("Alice passe à l'étape de pioche.")).toBe("step");
    expect(logLineKind("Alice pioche une carte.")).toBe("plain");
  });
});

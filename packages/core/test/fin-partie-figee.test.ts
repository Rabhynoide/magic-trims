import { describe, expect, it } from "vitest";
import { applyAction } from "../src/index.js";
import { newTestGame } from "./helpers.js";

describe("Fin de partie (104.1)", () => {
  it("après la victoire, plus aucune action n'est acceptée, même du gagnant", () => {
    let g = newTestGame(2);
    const r = applyAction(g, { actorId: "p2", action: { type: "concede" } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    g = r.state;
    for (const actorId of ["p1", "p2"]) {
      const t = applyAction(g, { actorId, action: { type: "nextStep" } });
      expect(t).toEqual({ ok: false, error: "La partie est terminée." });
      const p = applyAction(g, { actorId, action: { type: "passPriority" } });
      expect(p.ok).toBe(false);
    }
  });
});

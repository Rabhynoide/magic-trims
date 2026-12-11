import { describe, expect, it } from "vitest";
import { applyAction } from "../src/reducer.js";
import { viewFor } from "../src/view.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { place } from "./delina-helpers.js";

describe("Cartes révélées (#366) : la vue les montre à côté de la pile", () => {
  it("révéler une carte à tous la met dans la vue de chacun, sans fuite si elle n'est montrée qu'à un joueur", () => {
    let g: GameState = newTestGame(3);
    let id: string;
    [g, id] = place(g, fakeCard("Secrète", { typeLine: "Creature — Bear", manaCost: "" }), "hand", "p1", 0);
    expect(viewFor(g, "p2").reveal).toBeUndefined();

    const r1 = applyAction(g, { actorId: "p1", action: { type: "revealCards", cardIds: [id], to: ["p2"] } });
    if (!r1.ok) throw new Error(String(r1.error));
    expect(viewFor(r1.state, "p2").reveal?.cards.map((c) => c.instanceId)).toEqual([id]);
    expect(viewFor(r1.state, "p3").reveal).toBeUndefined();

    const r2 = applyAction(g, { actorId: "p1", action: { type: "revealCards", cardIds: [id], to: "all" } });
    if (!r2.ok) throw new Error(String(r2.error));
    const v = viewFor(r2.state, "p3").reveal!;
    expect(v.playerId).toBe("p1");
    expect(v.seq).toBe(1);
    expect(v.cards).toHaveLength(1);
  });

  it("révéler le dessus de sa bibliothèque montre les cartes à tous", () => {
    const g: GameState = newTestGame(2);
    const r = applyAction(g, { actorId: "p1", action: { type: "revealLibraryTop", count: 2 } });
    if (!r.ok) throw new Error(String(r.error));
    expect(viewFor(r.state, "p2").reveal?.cards).toHaveLength(2);
  });
});

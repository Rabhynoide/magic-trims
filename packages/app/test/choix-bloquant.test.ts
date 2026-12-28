import { describe, expect, it } from "vitest";
import type { GameView } from "@magic-trims/core";
import { choixBloquant } from "../src/renderer/src/screens/table/attendus";

const pile = (...objets: object[]) => ({ stack: objets.map((o, i) => ({ instanceId: `c${i}`, controllerId: "alice", ...o })) }) as unknown as Pick<GameView, "stack">;

describe("choix qui bloque la pile", () => {
  it("rien à choisir : la priorité peut passer", () => {
    expect(choixBloquant(pile())).toBeNull();
    expect(choixBloquant(pile({}, { modes: { chosen: [0] }, scry: { done: true }, ability: {} }))).toBeNull();
  });
  it("désigne le joueur qui choisit, pas toujours le contrôleur", () => {
    expect(choixBloquant(pile({ ability: { needsTargets: true } }))).toBe("alice");
    expect(choixBloquant(pile({ ability: { needsTargets: true, targetChooser: "bruno" } }))).toBe("bruno");
    expect(choixBloquant(pile({ cardChoice: { playerId: "bruno" } }))).toBe("bruno");
    expect(choixBloquant(pile({ ability: { awaitingDecision: true, decider: "bruno" } }))).toBe("bruno");
    expect(choixBloquant(pile({}, { modes: {} }))).toBe("alice");
  });
});

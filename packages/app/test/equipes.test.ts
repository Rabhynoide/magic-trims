import { describe, expect, it } from "vitest";
import type { GameView, LobbyState } from "@magic-trims/core";
import { estCoequipier, numeroEquipe } from "../src/renderer/src/screens/table/equipes";

// En partie, les équipes sont rangées dans l'ordre du tour (tiré au hasard) : ici, celle de Chloé et David joue en premier.
const partie = { viewerId: "chloe", teams: [["david", "chloe"], ["alice", "bruno"]] } as unknown as GameView;
const salon = (teams?: string[][]) =>
  ({ players: ["alice", "bruno", "chloe", "david"].map((id) => ({ id })), config: { mode: "teams", ...(teams ? { teams } : {}) } }) as unknown as LobbyState;

describe("équipes en partie", () => {
  it("gardent le numéro du salon, quel que soit l'ordre du tour", () => {
    expect(["alice", "bruno", "chloe", "david"].map((id) => numeroEquipe(partie, id, salon()))).toEqual([1, 1, 2, 2]);
  });
  it("suivent les équipes choisies par l'hôte", () => {
    expect(["alice", "chloe"].map((id) => numeroEquipe(partie, id, salon([["chloe", "david"], ["alice", "bruno"]])))).toEqual([2, 1]);
  });
  it("sans salon (replay), l'ordre de la partie", () => {
    expect(["alice", "chloe"].map((id) => numeroEquipe(partie, id, null))).toEqual([2, 1]);
  });
  it("disent qui est mon coéquipier", () => {
    expect(["alice", "chloe", "david"].map((id) => estCoequipier(partie, id))).toEqual([false, false, true]);
  });
});

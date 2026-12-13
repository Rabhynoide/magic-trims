import { describe, expect, it } from "vitest";
import { viewFor } from "../src/view.js";
import type { GameState } from "../src/types.js";
import { applyAction } from "../src/reducer.js";
import { newTestGame } from "./helpers.js";
import { playableIds, timingBlockedIds } from "../src/playable.js";

/** Remplace le texte d'une carte de la main du joueur (type, coût) pour le test. */
function setHand(g: GameState, playerId: string, n: number, extra: { typeLine: string; manaCost?: string; oracleText?: string }): string {
  const id = g.players[playerId]!.zones.hand[n]!;
  const data = g.cardData[g.cards[id]!.cardId]!;
  Object.assign(data, extra);
  return id;
}

/** Avance jusqu'à la première phase principale du joueur actif. */
function toMain(g: GameState): GameState {
  const r = applyAction(g, { actorId: g.turn.activePlayerId, action: { type: "nextStep", to: "main1" } });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("cartes jouables (contour lumineux)", () => {
  it("un terrain est jouable à sa phase principale, pas hors timing ni après le terrain du tour", () => {
    let g = newTestGame(2);
    const active = g.turn.activePlayerId;
    const other = g.turnOrder.find((p) => p !== active)!;
    const land = setHand(g, active, 0, { typeLine: "Basic Land — Forest", manaCost: "" });
    const foreign = setHand(g, other, 0, { typeLine: "Basic Land — Forest", manaCost: "" });
    g = toMain(g);
    expect(g.turn.step).toBe("main1");
    expect(playableIds(viewFor(g, active)).has(land)).toBe(true);
    // Le joueur dont ce n'est pas le tour n'a rien de jouable, et ne voit pas la main de l'autre.
    expect(playableIds(viewFor(g, other)).has(foreign)).toBe(false);
    expect(playableIds(viewFor(g, other)).has(land)).toBe(false);
    expect(playableIds(viewFor(g, active)).has(foreign)).toBe(false);
    g.players[active]!.landsPlayed = 1;
    expect(playableIds(viewFor(g, active)).has(land)).toBe(false);
  });

  it("un sort sans éclair n'est pas jouable à l'étape de pioche, un éphémère l'est avec la priorité", () => {
    let g = newTestGame(2);
    const active = g.turn.activePlayerId;
    const sorcery = setHand(g, active, 0, { typeLine: "Sorcery", manaCost: "{0}", oracleText: "You gain 1 life." });
    const instant = setHand(g, active, 1, { typeLine: "Instant", manaCost: "{0}", oracleText: "You gain 1 life." });
    g = toMain(g);
    const main = playableIds(viewFor(g, active));
    expect(main.has(sorcery)).toBe(true);
    expect(main.has(instant)).toBe(true);
    g.turn.step = "upkeep";
    const upkeep = playableIds(viewFor(g, active));
    expect(upkeep.has(sorcery)).toBe(false);
    expect(upkeep.has(instant)).toBe(true);
  });

  it("grise (timing) le terrain et le rituel à l'entretien et en réponse, pas l'éphémère ni un terrain jouable", () => {
    let g = newTestGame(2);
    const active = g.turn.activePlayerId;
    const other = g.turnOrder.find((p) => p !== active)!;
    const land = setHand(g, active, 0, { typeLine: "Basic Land — Forest", manaCost: "" });
    const sorcery = setHand(g, active, 1, { typeLine: "Sorcery", manaCost: "{0}", oracleText: "You gain 1 life." });
    const instant = setHand(g, active, 2, { typeLine: "Instant", manaCost: "{0}", oracleText: "You gain 1 life." });
    g = toMain(g);
    expect(timingBlockedIds(viewFor(g, active)).size).toBe(0);
    g.turn.step = "upkeep";
    const upkeep = timingBlockedIds(viewFor(g, active));
    expect(upkeep.has(land)).toBe(true);
    expect(upkeep.has(sorcery)).toBe(true);
    expect(upkeep.has(instant)).toBe(false);
    // Le joueur dont ce n'est pas le tour : ses propres rituels sont grisés, rien sur la main des autres.
    g.turn.step = "main1";
    expect(timingBlockedIds(viewFor(g, other)).has(land)).toBe(false);
  });
});

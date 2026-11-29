import { describe, expect, it } from "vitest";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

const confluence: CardData = fakeCard("Mana Confluence", {
  typeLine: "Land",
  oracleText: "{T}, Pay 1 life: Add one mana of any color.",
});

describe("Journal : coût en PV d'un terrain de mana", () => {
  it("Mana Confluence : la perte de 1 PV est écrite dans le journal", () => {
    let g: GameState = newTestGame(2);
    const id = g.players.p1!.zones.hand[0]!;
    g = structuredClone(g);
    const cardId = g.cards[id]!.cardId;
    g.cardData[cardId] = { ...confluence, id: cardId };
    const moved = applyAction(g, { actorId: "p1", action: { type: "moveCard", cardId: id, to: "battlefield", force: true } });
    if (!moved.ok) throw new Error(moved.error);
    const before = moved.state.players.p1!.life;
    const r = applyAction(moved.state, { actorId: "p1", action: { type: "tapForMana", cardId: id, choice: 0 } });
    if (!r.ok) throw new Error(r.error);
    expect(r.state.players.p1!.life).toBe(before - 1);
    expect(r.state.log.at(-1)!.message).toMatch(/engage Mana Confluence pour \{.\} en payant 1 PV \(\d+ PV\)\.$/);
  });
});

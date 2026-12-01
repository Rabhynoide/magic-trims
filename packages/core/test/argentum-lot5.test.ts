import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { newTestGame } from "./helpers.js";
import { act, inHand, mana, put, real, refuse, resolveAll, toMain } from "./argentum-helpers.js";

describe("Pile et cibles (lot 5 argentum)", () => {
  it("Stifle : contrecarre une capacité déclenchée (Feral Ghoul), pas un sort", () => {
    for (const name of ["Stifle", "Disallow"]) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let ghoul: string, stifle: string;
    [g, ghoul] = put(g, "p1", real("Feral Ghoul"));
    [g, stifle] = inHand(g, "p1", real("Stifle"));
    g = act(g, "p1", { type: "moveCard", cardId: ghoul, to: "graveyard", force: true });
    const trigger = g.stack.find((id) => g.cards[id]!.ability)!;
    expect(trigger).toBeDefined();
    g = mana(g, "p1", "U");
    expect(refuse(g, "p1", { type: "castSpell", cardId: stifle, targets: [{ kind: "card", id: stifle }] })).toBeTruthy();
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: stifle, targets: [{ kind: "card", id: trigger }] }));
    expect(g.cards[trigger]).toBeUndefined();
    expect(g.players.p2!.counters.rad).toBeUndefined();
    expect(g.cards[stifle]!.zone).toBe("graveyard");
  });
});

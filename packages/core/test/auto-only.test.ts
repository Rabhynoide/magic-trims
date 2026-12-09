import { describe, expect, it } from "vitest";
import { allDecksFullySupported, cardSupport } from "../src/index.js";
import { applyAction as applyActionCore } from "../src/reducer.js";
import { applyAction } from "./preparation.js";
import { fakeCard, newTestGame } from "./helpers.js";

describe("jeu manuel désactivé quand tous les decks sont à 100 % (autoOnly)", () => {
  it("allDecksFullySupported : vrai si toutes les cartes sont gérées, faux sinon", () => {
    const vanilla = fakeCard("Grizzly Bears", { typeLine: "Creature — Bear", oracleText: "" });
    expect(cardSupport(vanilla).level).toBe("full");
    const strange = fakeCard("Carte étrange", { typeLine: "Creature — Bear", oracleText: "Flibbertigibbet the zorp wombat." });
    expect(cardSupport(strange).level).not.toBe("full");
    const full = { commanders: [vanilla], cards: [{ card: vanilla, quantity: 3 }] };
    const bad = { commanders: [vanilla], cards: [{ card: vanilla, quantity: 3 }, { card: strange, quantity: 1 }] };
    expect(allDecksFullySupported([full])).toBe(true);
    expect(allDecksFullySupported([full, bad])).toBe(false);
    expect(allDecksFullySupported([])).toBe(false);
  });

  it("le moteur ne connaît plus les actions « à la main » : elles sont refusées, les actions de jeu restent permises", () => {
    const g = newTestGame(2, 1);
    const me = g.turn.activePlayerId;
    for (const action of [
      { type: "draw", count: 1 },
      { type: "moveTopOfLibrary", count: 1, to: "graveyard" },
      { type: "adjustLife", playerId: me, delta: 1 },
      { type: "adjustPoison", playerId: me, delta: 1 },
      { type: "setMonarch", playerId: me },
    ] as const) {
      const r = applyActionCore(g, { actorId: me, action: action as never });
      expect(r.ok, action.type).toBe(false);
    }
    expect(applyActionCore(g, { actorId: me, action: { type: "rollDie", sides: 6 } }).ok).toBe(true);
    expect(applyActionCore(g, { actorId: me, action: { type: "nextStep" } }).ok).toBe(true);
  });

  it("les aides de montage d'état des tests restent utilisables", () => {
    const g = newTestGame(2, 1);
    const me = g.turn.activePlayerId;
    expect(applyAction(g, { actorId: me, action: { type: "adjustLife", playerId: me, delta: 1 } }).ok).toBe(true);
  });
});

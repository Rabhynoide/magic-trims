import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { counterKey, counterLabel } from "../src/counters.js";
import { parseSpellEffects } from "../src/effects.js";
import { parseStaticLine } from "../src/statics.js";
import { applyAction } from "../src/reducer.js";
import type { GameState } from "../src/types.js";
import { newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

// Un marqueur n'a qu'une clé, quelle que soit la façon de le nommer (texte Oracle, saisie en français, ancien nom).
describe("Noms des marqueurs (counters.ts)", () => {
  it.each([
    ["stun", "stun"],
    ["Stun", "stun"],
    ["étourdissement", "stun"],
    ["time", "time"],
    ["temps", "time"],
    ["oil", "oil"],
    ["huile", "oil"],
    ["shield", "shield"],
    ["bouclier", "shield"],
    ["charge", "charge"],
    ["flying", "flying"],
    ["+1/+1", "+1/+1"],
    // Stockés en français depuis toujours (parties sauvegardées, interface, tests) : la clé ne change pas.
    ["loyalty", "loyauté"],
    ["loyauté", "loyauté"],
    ["lore", "savoir"],
    ["savoir", "savoir"],
    ["age", "âge"],
    ["âge", "âge"],
  ])("« %s » → clé « %s »", (word, key) => {
    expect(counterKey(word)).toBe(key);
  });

  it("le libellé français d'une clé : étourdissement, bouclier, temps…", () => {
    expect(counterLabel("stun")).toBe("étourdissement");
    expect(counterLabel("shield")).toBe("bouclier");
    expect(counterLabel("time")).toBe("temps");
    expect(counterLabel("charge")).toBe("charge");
    expect(counterLabel("loyauté")).toBe("loyauté");
    expect(counterLabel("flying")).toBe("flying");
  });

  it("la clé lue dans un texte Oracle est celle que le moteur lit (time, stun, oil)", () => {
    for (const kind of ["time", "oil", "stun", "charge"]) {
      const r = parseSpellEffects(`Put a ${kind} counter on ~.`, "Carte test");
      expect(r.unknown, kind).toEqual([]);
      expect(r.effects, kind).toEqual([{ type: "counterSelf", kind, count: 1 }]);
    }
  });

  it("« enters with … counters » utilise la même clé que « put … counters »", () => {
    for (const kind of ["time", "oil", "stun", "charge", "shield"]) {
      expect(parseStaticLine(`~ enters with two ${kind} counters on it`)).toMatchObject({ kind: "entersWithCounters", counter: kind, count: 2 });
    }
  });

  it("un marqueur ajouté à la main se range sous la même clé (« étourdissement » = « stun »)", () => {
    let g = newTestGame(2, 9);
    const id = g.players.p1!.zones.hand[0]!;
    g = act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true });
    g = act(g, "p1", { type: "adjustCardCounter", cardId: id, kind: "étourdissement", delta: 1 });
    g = act(g, "p1", { type: "adjustCardCounter", cardId: id, kind: "stun", delta: 1 });
    expect(g.cards[id]!.counters).toEqual({ stun: 2 });
    g = act(g, "p1", { type: "adjustCardCounter", cardId: id, kind: "Stun", delta: -2 });
    expect(g.cards[id]!.counters).toEqual({});
  });
});

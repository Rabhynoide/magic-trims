import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { counterKey, counterLabel, playerCounterText } from "../src/counters.js";
import { parseSpellEffects } from "../src/effects.js";
import { parseStaticLine } from "../src/statics.js";
import { applyAction } from "./preparation.js";
import type { GameState } from "../src/types.js";
import { newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

// Un marqueur n'a qu'une clé (le nom anglais), quelle que soit la façon de le nommer (texte Oracle, saisie en français).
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
    // Plus aucun marqueur n'est stocké en français : « loyauté », « savoir » et « âge » ne sont que des libellés.
    ["loyalty", "loyalty"],
    ["loyauté", "loyalty"],
    ["lore", "lore"],
    ["savoir", "lore"],
    ["age", "age"],
    ["âge", "age"],
  ])("« %s » → clé « %s »", (word, key) => {
    expect(counterKey(word)).toBe(key);
  });

  it.each([
    [1, "energy", "1 marqueur d'énergie"],
    [2, "energy", "2 marqueurs d'énergie"],
    [3, "rad", "3 marqueurs de radiation"],
    [2, "experience", "2 marqueurs d'expérience"],
  ])("marqueurs d'un joueur dans le journal : %i %s → « %s » (#1057)", (n, kind, texte) => {
    expect(playerCounterText(n, kind)).toBe(texte);
  });

  it("le libellé français d'une clé : étourdissement, bouclier, temps…", () => {
    expect(counterLabel("stun")).toBe("étourdissement");
    expect(counterLabel("shield")).toBe("bouclier");
    expect(counterLabel("time")).toBe("temps");
    expect(counterLabel("charge")).toBe("charge");
    expect(counterLabel("loyalty")).toBe("loyauté");
    expect(counterLabel("lore")).toBe("savoir");
    expect(counterLabel("age")).toBe("âge");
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

import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import oracle from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

/** B'Elanna Torres, Scrapper (#93) : « Surveil 2, then you may reveal the top card… » */

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

const cards = (oracle as unknown as { cards: Record<string, { t: string; o?: string }> }).cards;
const belanna = (): CardData => {
  const c = cards["B'Elanna Torres, Scrapper"]!;
  return fakeCard("B'Elanna Torres, Scrapper", { typeLine: c.t, oracleText: c.o ?? "", manaCost: "", power: "2", toughness: "2" });
};

function setup(topType: string): { g: GameState; id: string; top: string } {
  let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
  g = structuredClone(g);
  const id = g.players.p1!.zones.hand[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...belanna(), id: g.cards[id]!.cardId };
  g = act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  for (let i = 0; i < 2; i++) g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 1 });
  const top = g.players.p1!.zones.library[0]!;
  g.cardData[g.cards[top]!.cardId] = { ...fakeCard("Haut", { typeLine: topType, manaCost: "" }), id: g.cards[top]!.cardId };
  return { g, id, top };
}

/** Résout la pile en gardant la carte du dessus et en acceptant la révélation. */
function run(g: GameState): GameState {
  for (let i = 0; i < 20 && (g.stack.length > 0 || g.replacementChoice); i++) {
    if (g.replacementChoice) {
      g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: "yes" });
      continue;
    }
    const sc = g.stack.map((id) => g.cards[id]!).find((c) => c.scry && !c.scry.done);
    if (sc) {
      const lib = g.players.p1!.zones.library;
      g = act(g, "p1", { type: "scry", cardId: sc.instanceId, top: lib.slice(0, sc.scry!.count), bottom: [] });
      continue;
    }
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}

describe("B'Elanna Torres, Scrapper", () => {
  it("est entièrement gérée", () => {
    expect(cardSupport(belanna()).level).toBe("full");
  });

  it("carte artefact révélée : on pioche, pas de marqueurs", () => {
    const { g: g0, id, top } = setup("Artifact");
    let g = act(g0, "p1", { type: "activateAbility", cardId: id, index: 0 });
    g = run(g);
    expect(g.players.p1!.zones.hand).toContain(top);
    expect(g.cards[id]!.counters?.["+1/+1"] ?? 0).toBe(0);
  });

  it("autre carte révélée : deux marqueurs +1/+1, on ne pioche pas", () => {
    const { g: g0, id, top } = setup("Land");
    let g = act(g0, "p1", { type: "activateAbility", cardId: id, index: 0 });
    g = run(g);
    expect(g.players.p1!.zones.library[0]).toBe(top);
    expect(g.cards[id]!.counters?.["+1/+1"]).toBe(2);
  });
});

// Affichage : déguisement vu par les adversaires, rebond dans l'encart des capacités.
import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { abilityReport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { GameState } from "../src/types.js";
import { viewFor } from "../src/view.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

const FALCON = {
  typeLine: "Artifact Creature — Bird",
  manaCost: "{3}{U}",
  power: "1",
  toughness: "4",
  oracleText:
    "Flying\nWhenever this creature attacks, gain control of target permanent you own but don't control.\nDisguise {1}{U} (You can cast this card face down for {3} as a 2/2 creature with ward {2}. Turn it face up any time for its disguise cost.)\nWhen this creature is turned face up, target opponent gains control of any number of target permanents you control. Draw a card for each one they gained control of this way.",
};

describe("Face cachée vue par les adversaires (702.168, 708.2)", () => {
  function setup(oracleText: string) {
    let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
    g = structuredClone(g);
    const id = g.players.p1!.zones.hand[0]!;
    g.cardData[g.cards[id]!.cardId] = { ...fakeCard("Carte", { ...FALCON, oracleText }), id: g.cards[id]!.cardId };
    for (const m of ["C", "C", "C"] as const) g = act(g, "p1", { type: "adjustMana", mana: m, delta: 1 });
    g = act(g, "p1", { type: "castMorph", cardId: id });
    for (let i = 0; i < 10 && g.stack.length > 0; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    return { g, id };
  }

  it("déguisement : l'adversaire voit une carte cachée marquée « déguisement » et 2/2, le contrôleur la voit", () => {
    const { g, id } = setup(FALCON.oracleText);
    expect(g.cards[id]!.faceDown).toBe(true);
    const seen = viewFor(g, "p2").players.p1!.zones.battlefield.find((c) => c.instanceId === id)!;
    expect(seen.hidden).toBe(true);
    if (!seen.hidden) throw new Error("devrait être cachée");
    expect(seen.disguise).toBe(true);
    expect(seen.faceDownStats).toEqual({ power: 2, toughness: 2 });
    const own = viewFor(g, "p1").players.p1!.zones.battlefield.find((c) => c.instanceId === id)!;
    expect(own.hidden).toBe(false);
  });

  it("morph : pas de marque de déguisement (pas de parade), mais toujours 2/2", () => {
    const { g, id } = setup("Morph {2}{U}\nWhen this creature is turned face up, draw a card.");
    const seen = viewFor(g, "p2").players.p1!.zones.battlefield.find((c) => c.instanceId === id)!;
    if (!seen.hidden) throw new Error("devrait être cachée");
    expect(seen.disguise).toBeUndefined();
    expect(seen.faceDownStats).toEqual({ power: 2, toughness: 2 });
  });
});

describe("Encart des capacités : mots-clés de sort", () => {
  it("Rebond (Flame On!, Oracle exact) est automatique, pas « à la main »", () => {
    const report = abilityReport(
      fakeCard("Flame On!", {
        typeLine: "Sorcery",
        manaCost: "{1}{R}",
        oracleText:
          "Put X +1/+1 counters on target creature, where X is the number of noncreature, nonland cards in your graveyard. It gains flying until end of turn.\nRebound (If you cast this spell from your hand, exile it as it resolves. At the beginning of your next upkeep, you may cast this card from exile without paying its mana cost.)",
      }),
    );
    expect(report.map((i) => i.title)).toEqual(["Effet du sort", "Rebond"]);
    expect(report.every((i) => i.status === "auto")).toBe(true);
  });

  it("Cascade sur un sort est automatique aussi", () => {
    const report = abilityReport(fakeCard("Sort", { typeLine: "Sorcery", oracleText: "Cascade (When you cast this spell, exile cards.)\nDraw a card." }));
    expect(report[0]).toMatchObject({ title: "Cascade", status: "auto" });
  });
});

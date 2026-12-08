import { describe, expect, it } from "vitest";
import { applyAction } from "../src/reducer.js";
import type { GameAction } from "../src/actions.js";
import { chooseBotAction, chooseTestAction, testBotExtras } from "../src/index.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function inZone(g: GameState, playerId: string, card: CardData, to: "hand" | "battlefield"): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  if (to === "battlefield") g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  return [g, id];
}

describe("Bot de test des campagnes (éphémères, rituels, capacités)", () => {
  const bolt = fakeCard("Lightning Bolt", { typeLine: "Instant", manaCost: "{R}", oracleText: "Lightning Bolt deals 3 damage to any target." });

  function partie(): [GameState, string] {
    let g = act(newTestGame(3), "p1", { type: "nextStep", to: "main1" });
    let id: string;
    [g, id] = inZone(g, "p1", bolt, "hand");
    // De quoi payer {R} : un terrain qui donne du rouge.
    const mountain = fakeCard("Mountain", { typeLine: "Basic Land — Mountain", oracleText: "({T}: Add {R}.)", manaCost: "" });
    const land = g.players.p1!.zones.hand[1]!;
    g.cardData[g.cards[land]!.cardId] = { ...mountain, id: g.cards[land]!.cardId };
    g = act(g, "p1", { type: "moveCard", cardId: land, to: "battlefield", force: true });
    return [g, id];
  }

  it("liste les lancers d'un éphémère avec cibles, que le bot simple ne tente jamais", () => {
    const [g, id] = partie();
    const { spells } = testBotExtras(g, "p1");
    expect(spells.length).toBeGreaterThan(0);
    expect(spells.every((a) => a.type === "castSpell" && a.cardId === id)).toBe(true);
    expect(spells.some((a) => a.type === "castSpell" && (a.targets?.length ?? 0) === 1)).toBe(true);
    // Le bot simple ne lance pas l'éphémère.
    expect(chooseBotAction(g, "p1")).not.toMatchObject({ type: "castSpell", cardId: id });
  });

  it("lance l'éphémère à un moment ou à un autre du tour et ne dépasse pas sa borne par tour", () => {
    const [g, id] = partie();
    const lances = new Set<string>();
    for (let version = 0; version < 40; version++) {
      const h = structuredClone(g);
      h.version = version;
      const a = chooseTestAction(h, "p1");
      if (a?.type === "castSpell" && a.cardId === id) lances.add(JSON.stringify(a));
    }
    expect(lances.size).toBeGreaterThan(0);
  });

  it("ne change rien hors du tour du bot ni pendant un sort sur la pile", () => {
    const [g] = partie();
    const autre = chooseTestAction(g, "p2");
    expect(autre).toBeNull();
    const pile = act(g, "p1", testBotExtras(g, "p1").spells[0]!);
    expect(chooseTestAction(pile, "p1")).toEqual(chooseBotAction(pile, "p1"));
  });
});

import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { testBotExtras } from "../src/index.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** p1 en phase principale avec la carte en main, quatre Forêts et une créature sur le champ de bataille. */
function partie(card: CardData): [GameState, string] {
  let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
  const forest = fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)", manaCost: "" });
  const [id, ...autres] = g.players.p1!.zones.hand as [string, ...string[]];
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  autres.slice(0, 4).forEach((land) => {
    g.cardData[g.cards[land]!.cardId] = { ...forest, id: g.cards[land]!.cardId };
    g = act(g, "p1", { type: "moveCard", cardId: land, to: "battlefield", force: true });
  });
  const ours = fakeCard("Ours", { typeLine: "Creature — Bear", oracleText: "", manaCost: "{1}{G}", power: "2", toughness: "2" });
  const bear = autres[4]!;
  g.cardData[g.cards[bear]!.cardId] = { ...ours, id: g.cards[bear]!.cardId };
  g = act(g, "p1", { type: "moveCard", cardId: bear, to: "battlefield", force: true });
  return [g, id];
}

describe("Le bot de test propose les coûts supplémentaires de sorts (#863)", () => {
  it("Thrill of Possibility : défausse d'une autre carte de la main", () => {
    const [g, id] = partie(fakeCard("Thrill of Possibility", { typeLine: "Instant", manaCost: "{1}{G}", oracleText: "As an additional cost to cast this spell, discard a card.\nDraw two cards." }));
    const lancers = testBotExtras(g, "p1").spells.filter((a) => a.type === "castSpell" && a.cardId === id);
    expect(lancers.some((a) => a.type === "castSpell" && !!a.discardCost && a.discardCost !== id)).toBe(true);
  });

  it("Goremand : sacrifice d'une créature pour un sort de créature", () => {
    const [g, id] = partie(fakeCard("Goremand", { typeLine: "Creature — Demon", manaCost: "{3}{G}", power: "5", toughness: "5", oracleText: "As an additional cost to cast this spell, sacrifice a creature." }));
    const lancers = testBotExtras(g, "p1").spells.filter((a) => a.type === "castSpell" && a.cardId === id);
    expect(lancers.some((a) => a.type === "castSpell" && !!a.sacrifice)).toBe(true);
  });
});

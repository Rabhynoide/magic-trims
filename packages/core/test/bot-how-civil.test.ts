import { describe, expect, it } from "vitest";
import { applyAction, type GameAction } from "./preparation.js";
import { chooseBotAction } from "../src/bot.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import deck from "./blast-oracle.json" with { type: "json" };

// The Second Doctor (« How Civil of You ») : piocher interdit d'attaquer son contrôleur au tour suivant. La réponse conseillée
// (celle des bots) est de refuser la carte quand on a une créature pour attaquer, sinon les bots ne l'attaquaient plus jamais (#456).
const doctor = (deck as CardData[]).find((c) => c.name === "The Second Doctor")!;

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function put(g: GameState, owner: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[owner]!.zones.hand[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, owner, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  return [g, id];
}

/** Avance jusqu'à la question « combien de cartes piocher » posée à p2. */
function untilChoice(g: GameState): GameState {
  for (let i = 0; i < 40 && g.replacementChoice?.playerId !== "p2"; i++) {
    if (g.replacementChoice) g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: g.replacementChoice.recommended });
    else if (g.triggerOrder?.length) g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
    else if (g.priority) g = act(g, g.priority.playerId, { type: "passPriority" });
    else g = act(g, g.turn.activePlayerId, { type: "nextStep" });
  }
  return g;
}

describe("How Civil of You : le bot adverse ne pioche pas s'il a de quoi attaquer (#456)", () => {
  it("adversaire avec une créature : réponse conseillée 0 carte, et il pourra attaquer", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", doctor);
    [g] = put(g, "p2", fakeCard("Ours", { typeLine: "Creature — Bear", manaCost: "{1}{G}", power: "2", toughness: "2" }));
    g = untilChoice(g);
    expect(g.replacementChoice?.playerId).toBe("p2");
    expect(g.replacementChoice?.recommended).toBe("0");
    const hand = g.players.p2!.zones.hand.length;
    g = act(g, "p2", chooseBotAction(g, "p2")!);
    expect(g.players.p2!.zones.hand.length).toBe(hand);
    expect((g.attackBans ?? []).some((b) => b.attacker === "p2")).toBe(false);
  });

  it("adversaire sans créature : il pioche (rien à perdre)", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", doctor);
    g = untilChoice(g);
    expect(g.replacementChoice?.recommended).toBe("1");
  });
});

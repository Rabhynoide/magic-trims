import { describe, expect, it } from "vitest";
import { chooseBotAction } from "../src/bot.js";
import { newTestGame } from "./helpers.js";

// Benchmark de bots (Grand Larceny#23) : une question de remplacement (mana supplémentaire de Fortified Village) posée pendant un
// lancer en attente bloquait la partie, le bot répondant « declineCast » (refusé tant que la question reste sans réponse).
describe("bot : choix de remplacement pendant un lancer en attente", () => {
  it("répond d'abord à la question de remplacement", () => {
    const g = newTestGame(2);
    const cardId = g.players.p1!.zones.hand[0]!;
    g.pendingCast = { stackBefore: [], cardId, playerId: "p1", declined: "hand" } as never;
    g.replacementChoice = {
      playerId: "p1", what: "test", kind: "choice", options: [{ id: "G", label: "{G}" }, { id: "W", label: "{W}" }], recommended: "G",
      envelope: { actorId: "p1", action: { type: "castSpell", cardId } }, answers: [],
    } as never;
    expect(chooseBotAction(g, "p1")).toEqual({ type: "chooseReplacement", optionId: "G" });
  });
});

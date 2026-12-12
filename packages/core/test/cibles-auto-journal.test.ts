import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { viewFor } from "../src/view.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("cible choisie d'office : annonce structurée dans le journal", () => {
  it("une capacité déclenchée à cible unique porte `aim` (source et cible), visible dans la vue de chaque joueur", () => {
    let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
    const id = g.players.p1!.zones.hand[0]!;
    g.cardData[g.cards[id]!.cardId] = fakeCard("Sentinelle", { typeLine: "Enchantment", oracleText: "At the beginning of combat on your turn, target opponent loses 1 life.", id: g.cards[id]!.cardId });
    g = act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true });
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    const entry = g.log.find((e) => e.message.startsWith("Capacité de Sentinelle"));
    expect(entry?.message).toContain("(cible : ");
    expect(entry?.aim).toEqual({ sourceId: id, targets: [{ kind: "player", id: "p2" }] });
    // Les cibles sont publiques : la vue de l'adversaire les reçoit aussi.
    const seen = viewFor(g, "p2").log.find((e) => e.seq === entry!.seq);
    expect(seen?.aim).toEqual(entry!.aim);
  });
});

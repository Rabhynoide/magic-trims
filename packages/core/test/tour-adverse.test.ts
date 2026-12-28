import { describe, expect, it } from "vitest";
import { suivre, type Suivi } from "../../app/src/renderer/src/tour-adverse.js";
import { viewFor } from "../src/view.js";
import { applyAction, type GameAction } from "./preparation.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import type { GameState } from "../src/types.js";

const ours = fakeCard("Ours", { typeLine: "Creature — Bear", manaCost: "{0}", manaValue: 0, power: "2", toughness: "2" });
const trait = fakeCard("Trait", { typeLine: "Instant", manaCost: "{0}", manaValue: 0, oracleText: "Destroy target creature." });

function appliquer(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("aides des tours adverses", () => {
  function partie(): { g: GameState; a: string; b: string } {
    const g = newTestGame(2);
    const [a, b] = g.turnOrder as [string, string];
    return { g, a, b };
  }

  /** Met une carte de test dans une zone du joueur. */
  function poser(g: GameState, joueur: string, data: typeof ours, zone: "hand" | "battlefield"): { g: GameState; id: string } {
    const id = g.players[joueur]!.zones.library.at(-1)!;
    const next = structuredClone(g);
    next.cardData[data.id] = data;
    next.cards[id] = { ...next.cards[id]!, cardId: data.id };
    const moved = appliquer(next, joueur, { type: "moveCard", cardId: id, to: zone });
    return { g: moved, id };
  }

  it("un sort adverse est signalé quand il arrive sur la pile, puis raconté au début de mon tour", () => {
    let { g, a, b } = partie();
    const mien = poser(g, a, ours, "battlefield");
    g = mien.g;
    const sort = poser(g, b, trait, "hand");
    g = sort.g;
    let suivi: Suivi | null = null;
    const voir = () => {
      const r = suivre(suivi, viewFor(g, a));
      suivi = r.suivi;
      return r.sorts;
    };
    voir();
    g = endTurn(g, g.turn.activePlayerId);
    expect(voir()).toEqual([]);
    g = appliquer(g, b, { type: "castSpell", cardId: sort.id, targets: [{ kind: "card", id: mien.id }] });
    const sorts = voir();
    expect(sorts).toHaveLength(1);
    expect(sorts[0]!.meVise).toBe(true);
    // Déjà vu : pas signalé deux fois.
    expect(voir()).toEqual([]);
    while (g.stack.length > 0) {
      g = appliquer(g, g.priority!.playerId, { type: "passPriority" });
      voir();
    }
    expect(suivi!.resume).toBeNull();
    g = endTurn(g, g.turn.activePlayerId);
    voir();
    const resume = suivi!.resume!;
    expect(resume.toi).toMatchObject([{ genre: "permanent", vers: "cimetiere", carte: { id: mien.id } }]);
    expect(resume.adversaires).toHaveLength(1);
    expect(resume.adversaires[0]!.lances.map((c) => c.id)).toEqual([sort.id]);
    expect(suivi!.ferme).toBe(false);
  });

  it("rien à raconter : pas de résumé", () => {
    let { g, a } = partie();
    let suivi = suivre(null, viewFor(g, a)).suivi;
    g = endTurn(g, g.turn.activePlayerId);
    suivi = suivre(suivi, viewFor(g, a)).suivi;
    g = endTurn(g, g.turn.activePlayerId);
    suivi = suivre(suivi, viewFor(g, a)).suivi;
    expect(suivi.resume).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, place, real, resolveAll, toMain } from "./delina-helpers.js";

// Anticausal Vestige : « put a permanent card … from your hand onto the battlefield tapped » : jamais un éphémère ni un rituel (110.1, 400.4a).
describe("Carte de permanent : un éphémère ne peut pas arriver sur le champ de bataille", () => {
  it("Anticausal Vestige : l'éphémère de la main n'est pas proposé", () => {
    let g: GameState = toMain(newTestGame(2));
    let vestige: string, instant: string, sorcery: string, bear: string;
    [g, vestige] = place(g, real("Anticausal Vestige"), "battlefield");
    [g, instant] = place(g, fakeCard("Éclair", { typeLine: "Instant", manaValue: 0 }), "hand", "p1", 0);
    [g, sorcery] = place(g, fakeCard("Rituel", { typeLine: "Sorcery", manaValue: 0 }), "hand", "p1", 1);
    [g, bear] = place(g, fakeCard("Ours", { typeLine: "Creature — Bear", power: "1", toughness: "1", manaValue: 0 }), "hand", "p1", 2);
    g = act(g, "p1", { type: "moveCard", cardId: vestige, to: "graveyard" });
    g = resolveAll(g);
    const ability = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
    if (ability) {
      expect(ability.cardChoice!.options).toContain(bear);
      expect(ability.cardChoice!.options).not.toContain(instant);
      expect(ability.cardChoice!.options).not.toContain(sorcery);
    }
    expect(g.cards[instant]!.zone).toBe("hand");
    expect(g.cards[sorcery]!.zone).toBe("hand");
  });

  it("garde générale (400.4a) : un éphémère reste dans sa zone", () => {
    let g: GameState = toMain(newTestGame(2));
    let instant: string;
    [g, instant] = place(g, fakeCard("Éclair", { typeLine: "Instant", manaValue: 0 }), "hand");
    g = act(g, "p1", { type: "moveCard", cardId: instant, to: "battlefield", force: true });
    expect(g.cards[instant]!.zone).toBe("hand");
  });
});

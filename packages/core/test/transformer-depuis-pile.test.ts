import { describe, expect, it } from "vitest";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, mana, put, resolveAll, toMain } from "./argentum-helpers.js";

// 701.27f : une capacité activée ou déclenchée d'un permanent ne le transforme que s'il ne s'est pas transformé
// depuis qu'elle a été mise sur la pile. Carte recto verso fictive.

const DFC = fakeCard("Lune Double", {
  typeLine: "Creature — Human Werewolf",
  manaCost: "{1}{G}",
  manaValue: 2,
  colors: ["G"],
  power: "2",
  toughness: "2",
  oracleText: "{1}: Transform this creature.",
  faces: [
    { name: "Lune Double", typeLine: "Creature — Human Werewolf", manaCost: "{1}{G}", oracleText: "{1}: Transform this creature.", power: "2", toughness: "2" },
    { name: "Loup Double", typeLine: "Creature — Werewolf", manaCost: "", oracleText: "{1}: Transform this creature.", power: "4", toughness: "4" },
  ],
} as Parameters<typeof fakeCard>[1]);

describe("Transformer (701.27f)", () => {
  it("deux activations empilées : la seconde ne retransforme pas le permanent déjà transformé", () => {
    let g = toMain(newTestGame(2));
    let wolf: string;
    [g, wolf] = put(g, "p1", DFC);
    g = mana(g, "p1", "CC");
    g = act(g, "p1", { type: "activateAbility", cardId: wolf, index: 0 });
    g = act(g, "p1", { type: "activateAbility", cardId: wolf, index: 0 });
    g = resolveAll(g);
    expect(g.cards[wolf]!.faceIndex).toBe(1);
    // Une nouvelle activation, après la transformation, fonctionne.
    g = mana(g, "p1", "C");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: wolf, index: 0 }));
    expect(g.cards[wolf]!.faceIndex).toBe(0);
  });
});

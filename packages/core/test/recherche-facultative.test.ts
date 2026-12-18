import { describe, expect, it } from "vitest";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, inLibrary, mana, pending, resolveAll, toMain } from "./argentum-helpers.js";

// 701.23 : « You may search your library …, then shuffle » : refuser de chercher évite le mélange.
const RAMP = fakeCard("Recherche", { typeLine: "Sorcery", manaCost: "{G}", manaValue: 1, oracleText: "You may search your library for a basic land card, put it onto the battlefield, then shuffle." });
const FOREST = fakeCard("Forest", { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0 });

function setup(known: boolean): [GameState, string, string] {
  let g = toMain(newTestGame(2));
  let spell: string, top: string, land: string;
  [g, spell] = inHand(g, "p1", RAMP);
  [g, top] = inLibrary(g, "p1", fakeCard("Carte du dessus", { typeLine: "Sorcery", manaCost: "{1}", manaValue: 1 }), 0);
  [g, land] = inLibrary(g, "p1", FOREST, 5);
  if (known) g.cards[top]!.revealedTo = ["p1"];
  g = mana(g, "p1", "G");
  g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
  void land;
  return [g, spell, top];
}

describe("Recherche facultative (701.23)", () => {
  it("le dessus connu : le joueur peut refuser de chercher, et la bibliothèque n'est pas mélangée", () => {
    let [g, spell, top] = setup(true);
    const p = pending(g)!;
    expect(g.cards[p]!.cardChoice!.options).toEqual(["choix:Chercher", "choix:Ne pas chercher"]);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: p, cardIds: ["choix:Ne pas chercher"] }));
    expect(g.cards[spell]!.zone).toBe("graveyard");
    expect(g.players.p1!.zones.library[0]).toBe(top);
    expect(g.players.p1!.zones.battlefield.some((id) => g.cardData[g.cards[id]!.cardId]?.name === "Forest")).toBe(false);
  });

  it("le dessus connu : chercher reste possible, puis mélange", () => {
    let [g, , top] = setup(true);
    g = act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: ["choix:Chercher"] });
    const p = pending(g)!;
    const forest = g.cards[p]!.cardChoice!.options[0]!;
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: p, cardIds: [forest] }));
    expect(g.players.p1!.zones.battlefield.some((id) => g.cardData[g.cards[id]!.cardId]?.name === "Forest")).toBe(true);
    expect(g.cards[top]).toBeUndefined(); // mélangée : nouveaux identifiants
  });

  it("bibliothèque inconnue : pas de question, on choisit directement la carte", () => {
    const [g] = setup(false);
    const options = g.cards[pending(g)!]!.cardChoice!.options;
    expect(options.every((o) => !o.startsWith("choix:"))).toBe(true);
  });
});

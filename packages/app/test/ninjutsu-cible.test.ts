import { describe, expect, it } from "vitest";
import { applyAction, viewFor, type GameAction, type GameState } from "@magic-trims/core";
import { fakeCard, newTestGame } from "../../core/test/helpers";
import { canTargetCard, findCard } from "../src/renderer/src/screens/table/utils";

/** #1068 : le choix de l'attaquant à renvoyer (ninjutsu) ne proposait aucune créature, même non bloquée. */
describe("ninjutsu : créature attaquante non bloquée choisie à l'écran", () => {
  const jouer = (g: GameState, actorId: string, action: GameAction) => {
    const r = applyAction(g, { actorId, action });
    if (!r.ok) throw new Error(r.error);
    return r.state;
  };
  const spec = (state: "unblocked" | "blocked") => ({ label: "attaquant", choice: true, permanent: { types: ["creature" as const], notTypes: [], controller: "you" as const, state } });

  it("proposée après l'absence de blocage, pas avant, et pas si elle est bloquée", () => {
    let g = structuredClone(newTestGame(2));
    const poser = (joueur: string, nom: string) => {
      const id = g.players[joueur]!.zones.hand.shift()!;
      g.cardData[g.cards[id]!.cardId] = { ...fakeCard(nom, { typeLine: "Creature — Bear", power: "2", toughness: "2" }), id: g.cards[id]!.cardId };
      g.cards[id]!.zone = "battlefield";
      g.players[joueur]!.zones.battlefield.push(id);
      return id;
    };
    const [libre, bloquee, bloqueur] = [poser("p1", "Libre"), poser("p1", "Bloquée"), poser("p2", "Bloqueur")];
    const ninja = g.players.p1!.zones.hand[0]!;
    const proposee = (id: string, etat: "unblocked" | "blocked" = "unblocked") => {
      const view = viewFor(g, "p1");
      return canTargetCard(view, spec(etat), findCard(view, id)!, ninja);
    };
    g = jouer(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = jouer(g, "p1", { type: "declareAttackers", attackers: [libre, bloquee].map((cardId) => ({ cardId, defender: "p2" })) });
    g = jouer(g, "p1", { type: "nextStep" });
    expect(g.turn.step).toBe("declareBlockers");
    expect(proposee(libre)).toBe(false);
    g = jouer(g, "p2", { type: "declareBlockers", blocks: [{ cardId: bloqueur, attackerId: bloquee }] });
    expect(proposee(libre)).toBe(true);
    expect(proposee(bloquee)).toBe(false);
    expect(proposee(bloquee, "blocked")).toBe(true);
  });
});

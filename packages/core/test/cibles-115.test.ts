import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

const artifact = (name: string) => fakeCard(name, { typeLine: "Artifact", manaCost: "{1}", manaValue: 1, oracleText: "" });

describe("115.1 « one or two target … » : au moins une cible", () => {
  it("lecture : la première cible est obligatoire, la seconde facultative", () => {
    const r = parseSpellEffects("Destroy one or two target artifacts.", "Zork");
    expect(r.targets.map((t) => !!t.upTo)).toEqual([false, true]);
    // « up to two » reste entièrement facultatif.
    expect(parseSpellEffects("Destroy up to two target artifacts.", "Zork").targets.map((t) => !!t.upTo)).toEqual([true, true]);
  });

  it("le sort ne se lance pas sans cible, se lance avec une ou deux", () => {
    let g = newTestGame(2);
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    const ids: string[] = [];
    for (const name of ["Pot A", "Pot B"]) {
      let id: string;
      [g, id] = inHand(g, "p2", artifact(name));
      g = act(g, "p2", { type: "moveCard", cardId: id, to: "battlefield", force: true });
      ids.push(id);
    }
    const data = fakeCard("Bris", { typeLine: "Sorcery", manaCost: "{R}", manaValue: 1, colors: ["R"], oracleText: "Destroy one or two target artifacts." });
    expect(cardSupport(data).level).toBe("full");
    let spell: string;
    [g, spell] = inHand(g, "p1", data);
    g = act(g, "p1", { type: "adjustMana", mana: "R", delta: 1 });
    expect(applyAction(g, { actorId: "p1", action: { type: "castSpell", cardId: spell, targets: [] } }).ok).toBe(false);
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: ids[0]! }] });
    for (let i = 0; i < 5 && g.stack.length > 0 && g.priority; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
    expect(g.cards[ids[0]!]!.zone).toBe("graveyard");
    expect(g.cards[ids[1]!]!.zone).toBe("battlefield");
  });
});

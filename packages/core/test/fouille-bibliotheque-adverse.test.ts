// Fouille de la bibliothèque d'un joueur ciblé : « Search target player's library for … Then that player shuffles. » (701.19, 608.2c).
import { describe, expect, it } from "vitest";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { BEAR, act, inHand, library, mana, resolveAll, toMain } from "./sheoldred-v2-helpers.js";

const ORACLES: Record<string, string> = {
  Extract: "Search target player's library for a card and exile it. Then that player shuffles.",
  "Bitter Ordeal": "Search target player's library for a card and exile it. Then that player shuffles.",
  Bribery: "Search target opponent's library for a creature card and put that card onto the battlefield under your control. Then that player shuffles.",
  "Eternal Dominion": "Search target opponent's library for an artifact, creature, enchantment, or land card. Put that card onto the battlefield under your control. Then that player shuffles.",
  "Denying Wind": "Search target player's library for up to seven cards and exile them. Then that player shuffles.",
  "Neverending Torment": "Search target player's library for X cards, where X is the number of cards in your hand, and exile them. Then that player shuffles.",
  "Praetor's Grasp": "Search target opponent's library for a card and exile it face down. Then that player shuffles. You may play that card for as long as it remains exiled.",
};

describe("Fouille de la bibliothèque d'un joueur ciblé", () => {
  it("lit les sorts (cibles, destination, mélange du joueur ciblé)", () => {
    for (const name of Object.keys(ORACLES)) {
      const r = parseSpellEffects(ORACLES[name]!, name);
      expect(r.unknown, name).toEqual([]);
      const search = r.effects.find((e) => e.type === "search");
      expect(search && "libraryOf" in search && search.libraryOf, name).toBe(0);
      expect(r.effects.some((e) => e.type === "shuffle" && typeof e.who === "object" && "target" in e.who), name).toBe(true);
    }
    const bribery = parseSpellEffects(ORACLES.Bribery!, "Bribery").effects[0]!;
    expect(bribery).toMatchObject({ type: "search", to: "battlefield", types: ["creature"], yourControl: true });
    expect(parseSpellEffects(ORACLES.Extract!, "Extract").effects[0]).toMatchObject({ to: "exile", faceUp: true });
    expect(parseSpellEffects(ORACLES["Praetor's Grasp"]!, "Praetor's Grasp").effects[0]).not.toHaveProperty("faceUp");
    expect(parseSpellEffects(ORACLES["Denying Wind"]!, "Denying Wind").effects[0]).toMatchObject({ count: 7 });
  });

  it("Bribery : la créature de l'adversaire arrive sous le contrôle du lanceur, puis l'adversaire mélange", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", fakeCard("Bribery", { typeLine: "Sorcery", oracleText: ORACLES.Bribery!, manaCost: "{3}{U}{U}", manaValue: 5, colors: ["U"] }));
    let ids: string[];
    [g, ids] = library(g, "p2", [BEAR("Ours-A"), BEAR("Ours-B")]);
    expect(cardSupport(fakeCard("Bribery", { typeLine: "Sorcery", oracleText: ORACLES.Bribery! }) as never).level).toBe("full");
    g = mana(g, "p1", "UUCCC");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] } as never);
    g = resolveAll(g);
    const top = g.stack.find((id) => g.cards[id]!.cardChoice)!;
    expect(g.cards[top]!.cardChoice!.options).toContain(ids[0]);
    g = act(g, "p1", { type: "chooseCards", cardId: top, cardIds: [ids[0]!] });
    g = resolveAll(g);
    expect(g.cards[ids[0]!]!.zone).toBe("battlefield");
    expect(g.cards[ids[0]!]!.controllerId).toBe("p1");
    expect(g.cards[ids[0]!]!.ownerId).toBe("p2");
  });
});

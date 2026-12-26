import { describe, expect, it } from "vitest";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";
import { cardSupport } from "../src/effects.js";
import { parsePermanentAbilities } from "../src/triggers.js";
import type { GameState } from "../src/types.js";

const support = (typeLine: string, oracleText: string) => cardSupport({ name: "Test", typeLine, oracleText }).level;

describe("mots-clés lus : Dredge, Firebending, Provoke, Champion, Undaunted, Buyback, Demonstrate", () => {
  it("les cartes sont gérées", () => {
    expect(support("Sorcery", "Dredge 2\nTarget player draws a card.")).toBe("full");
    expect(support("Creature — Elf", "Firebending 2\nFlying")).toBe("full");
    expect(support("Creature — Goblin", "Provoke")).toBe("full");
    expect(support("Creature — Kithkin", "Champion a Kithkin")).toBe("full");
    expect(support("Creature — Treefolk", "Champion a Treefolk or Warrior")).toBe("full");
    expect(support("Sorcery", "Undaunted\nDraw a card.")).toBe("full");
    expect(support("Instant", "Buyback—Discard two cards.\nDraw a card.")).toBe("full");
    expect(support("Instant", "Demonstrate\nDraw a card.")).toBe("full");
  });

  it("Firebending N : du mana rouge gardé jusqu'à la fin du combat", () => {
    const a = parsePermanentAbilities("Firebending 2", "Test", "Creature — Human");
    expect(a.unknown).toEqual([]);
    expect(a.triggers[0]!.effects.effects[0]).toMatchObject({ type: "mana", mana: ["R", "R"], persistCombat: true });
  });

  it("Firebending en partie : le mana reste pendant le combat, disparaît en phase principale", () => {
    let g: GameState = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", fakeCard("Maître du feu", { typeLine: "Creature — Human Monk", power: "2", toughness: "2", oracleText: "Firebending 2" }));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: id, defender: "p2" }] });
    g = resolveAll(g);
    expect(g.players.p1!.manaPool.R).toBe(2);
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    expect(g.players.p1!.manaPool.R).toBe(2);
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    expect(g.players.p1!.manaPool.R).toBe(0);
  });

  it("Provoke : la cible se dégage et doit bloquer l'attaquant", () => {
    const a = parsePermanentAbilities("Provoke", "Test", "Creature — Goblin");
    expect(a.unknown).toEqual([]);
    expect(a.triggers[0]!.effects.effects.map((e) => e.type)).toEqual(["untapTarget", "forceBlock"]);
  });

  it("Dredge : au lieu de piocher, on meule N cartes et la carte revient en main", () => {
    let g: GameState = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p2", fakeCard("Dredger", { typeLine: "Sorcery", oracleText: "Dredge 2\nDraw a card." }));
    g = act(g, "p2", { type: "moveCard", cardId: id, to: "graveyard", force: true });
    const biblio = g.players.p2!.zones.library.length;
    const main = g.players.p2!.zones.hand.length;
    g = endTurn(g, "p1");
    for (let i = 0; i < 20 && !g.replacementChoice; i++) {
      if (g.triggerOrder?.length) g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      else if (g.stack.length > 0) g = act(g, g.priority!.playerId, { type: "passPriority" });
      else g = act(g, g.turn.activePlayerId, { type: "nextStep" });
    }
    expect(g.replacementChoice?.playerId).toBe("p2");
    const oui = g.replacementChoice!.options.find((o) => /dredge/i.test(o.label))!;
    g = act(g, "p2", { type: "chooseReplacement", optionId: oui.id });
    expect(g.cards[id]!.zone).toBe("hand");
    expect(g.players.p2!.zones.library.length).toBe(biblio - 2);
    // La pioche a été remplacée : une carte revient en main (Dredger), aucune carte de la bibliothèque n'est piochée.
    expect(g.players.p2!.zones.hand.length).toBe(main + 1);
  });

  it("Champion : exiler un autre permanent du type, ou sacrifier la créature", () => {
    let g: GameState = toMain(newTestGame(2));
    let ami: string, champion: string;
    [g, ami] = put(g, "p1", fakeCard("Compagnon", { typeLine: "Creature — Kithkin", power: "1", toughness: "1" }));
    [g, champion] = put(g, "p1", fakeCard("Champion", { typeLine: "Creature — Kithkin", power: "3", toughness: "3", oracleText: "Champion a Kithkin" }));
    g = resolveAll(g);
    const bannieres = g.stack.map((id) => g.cards[id]!).filter((c) => c.ability?.awaitingDecision);
    expect(bannieres.length).toBe(1);
    g = act(g, "p1", { type: "decideOptional", cardId: bannieres[0]!.instanceId, accept: true, choice: ami });
    g = resolveAll(g);
    expect(g.cards[ami]!.zone).toBe("exile");
    expect(g.cards[champion]!.zone).toBe("battlefield");
    // En quittant le champ de bataille, le champion rend la carte exilée.
    g = act(g, "p1", { type: "moveCard", cardId: champion, to: "graveyard", force: true });
    g = resolveAll(g);
    expect(g.cards[ami]!.zone).toBe("battlefield");
  });

  it("Undaunted : coûte {1} de moins par adversaire (3 adversaires : {4}{U} se paie {1}{U})", () => {
    let g: GameState = toMain(newTestGame(4));
    let id: string;
    [g, id] = inHand(g, "p1", fakeCard("Intrépide", { typeLine: "Sorcery", manaCost: "{4}{U}", manaValue: 5, colors: ["U"], oracleText: "Undaunted (This spell costs {1} less to cast for each opponent.)\nDraw a card." }));
    g = mana(g, "p1", "CCU");
    g = act(g, "p1", { type: "castSpell", cardId: id, targets: [] });
    expect(g.cards[id]!.zone).toBe("stack");
    expect(g.players.p1!.manaPool.U).toBe(0);
  });
});

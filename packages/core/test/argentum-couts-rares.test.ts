import { describe, expect, it } from "vitest";
import { creatureStats } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { endTurn, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, put, real, refuse, resolveAll, toMain } from "./argentum-helpers.js";

/** Attaque avec `attacker` sans bloqueur et va jusqu'à la seconde phase principale. */
function hit(g: GameState, attacker: string): GameState {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: attacker, defender: "p2" }] });
  g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
  g = resolveAll(act(g, "p1", { type: "nextStep", to: "combatDamage" }));
  return act(g, "p1", { type: "nextStep", to: "main2" });
}

describe("Coûts et façons de lancer rares (argentum)", () => {
  it("les cartes sont gérées", () => {
    // Pitiless Carnage : le complot est lu ; « Sacrifice any number of permanents » reste à faire.
    expect(cardSupport(real("Pitiless Carnage")).unknown).toEqual(["Sacrifice any number of permanents you control"]);
    for (const name of ["Blitz Automaton", "Glacial Ray", "Huddle Up", "Cut // Ribbons", "Thieves' Fortune"]) {
      expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
    }
  });

  it("Complot : exilée en payant le coût, lancée gratuitement à un tour suivant seulement", () => {
    let g = toMain(newTestGame(2));
    let carnage: string;
    [g, carnage] = inHand(g, "p1", real("Pitiless Carnage"));
    g = mana(g, "p1", "BBB");
    g = act(g, "p1", { type: "plot", cardId: carnage });
    expect(g.cards[carnage]!.zone).toBe("exile");
    expect(refuse(g, "p1", { type: "castSpell", cardId: carnage })).toBeTruthy();
    g = endTurn(g, "p1");
    // Tour de p2 : pas en rythme de rituel pour p1.
    expect(refuse(g, "p1", { type: "castSpell", cardId: carnage })).toBeTruthy();
    g = endTurn(g, "p2");
    g = toMain(g);
    g = act(g, "p1", { type: "castSpell", cardId: carnage });
    expect(g.cards[carnage]!.zone).toBe("stack");
    expect(g.players.p1!.manaPool.B).toBe(0);
  });

  it("Prototype : coût, couleur et taille du prototype, puis retour aux caractéristiques normales", () => {
    let g = toMain(newTestGame(2));
    let auto: string;
    [g, auto] = inHand(g, "p1", real("Blitz Automaton"));
    g = mana(g, "p1", "RRR");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: auto, castAlt: "prototype" }));
    const c = g.cards[auto]!;
    expect(c.zone).toBe("battlefield");
    expect(creatureStats(g, c)).toEqual({ power: 3, toughness: 2 });
    expect(g.cardData[c.cardId]!.colors).toEqual(["R"]);
    expect(g.cardData[c.cardId]!.manaValue).toBe(3);
    g = act(g, "p1", { type: "moveCard", cardId: auto, to: "hand", force: true });
    expect(g.cardData[g.cards[auto]!.cardId]!.manaValue).toBe(7);
  });

  it("Émergence : sacrifier une créature réduit le coût de sa valeur de mana", () => {
    let g = toMain(newTestGame(2));
    let fiend: string, beast: string;
    [g, beast] = put(g, "p1", creature("Beast", 4, 4, { manaValue: 5, manaCost: "{3}{G}{G}" }));
    [g, fiend] = inHand(g, "p1", real("Elder Deep-Fiend"));
    // {5}{U}{U} - 5 = {U}{U}
    g = mana(g, "p1", "UU");
    expect(refuse(g, "p1", { type: "castSpell", cardId: fiend, castAlt: "emerge" })).toMatch(/sacrifier/);
    g = act(g, "p1", { type: "castSpell", cardId: fiend, castAlt: "emerge", sacrifice: beast });
    expect(g.cards[beast]!.zone).toBe("graveyard");
    expect(g.cards[fiend]!.zone).toBe("stack");
  });

  it("Rôder : seulement après des blessures de combat infligées par un Rogue", () => {
    let g = toMain(newTestGame(2));
    let rogue: string, fortune: string;
    [g, rogue] = put(g, "p1", creature("Footpad", 1, 1, { typeLine: "Creature — Human Rogue" }));
    [g, fortune] = inHand(g, "p1", real("Thieves' Fortune"));
    g = mana(g, "p1", "U");
    expect(refuse(g, "p1", { type: "castSpell", cardId: fortune, castAlt: "prowl" })).toMatch(/Rôder/);
    g = hit(g, rogue);
    g = mana(g, "p1", "U");
    g = act(g, "p1", { type: "castSpell", cardId: fortune, castAlt: "prowl" });
    expect(g.cards[fortune]!.zone).toBe("stack");
  });

  it("Après-coup : Ribbons seulement depuis le cimetière, puis exilée", () => {
    let g = toMain(newTestGame(2));
    let card: string, bear: string;
    [g, bear] = put(g, "p2", creature("Bear", 2, 2));
    [g, card] = inHand(g, "p1", real("Cut // Ribbons"));
    g = mana(g, "p1", "BBBB");
    expect(refuse(g, "p1", { type: "castSpell", cardId: card, face: 1, x: 2 })).toMatch(/cimetière/);
    g = mana(g, "p1", "RR");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: card, face: 0, targets: [{ kind: "card", id: bear }] }));
    expect(g.cards[bear]!.zone).toBe("graveyard");
    expect(g.cards[card]!.zone).toBe("graveyard");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: card, graveyardCast: "aftermath", x: 2 }));
    expect(g.players.p2!.life).toBe(38);
    expect(g.cards[card]!.zone).toBe("exile");
  });

  it("Raccord : Glacial Ray raccordée à une autre Glacial Ray inflige ses 2 blessures en plus", () => {
    let g = toMain(newTestGame(2));
    let ray: string, other: string;
    [g, ray] = inHand(g, "p1", real("Glacial Ray"), 0);
    [g, other] = inHand(g, "p1", real("Glacial Ray"), 1);
    g = mana(g, "p1", "RRRR");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: ray, splice: [other], targets: [{ kind: "player", id: "p2" }, { kind: "player", id: "p2" }] }));
    expect(g.players.p2!.life).toBe(36);
    expect(g.cards[other]!.zone).toBe("hand");
    expect(g.cards[ray]!.zone).toBe("graveyard");
    expect(g.cardData[g.cards[ray]!.cardId]!.oracleText).not.toMatch(/\n.*damage/);
  });

  it("Aide : un autre joueur paie une partie du coût générique", () => {
    let g = toMain(newTestGame(2));
    let huddle: string;
    [g, huddle] = inHand(g, "p1", real("Huddle Up"));
    g = mana(g, "p1", "U");
    g = mana(g, "p2", "GG");
    const targets = [{ kind: "player" as const, id: "p1" }, { kind: "player" as const, id: "p2" }];
    expect(refuse(g, "p1", { type: "castSpell", cardId: huddle, targets, assist: { playerId: "p2", amount: 2 } })).toMatch(/Aide/);
    g = act(g, "p2", { type: "offerAssist", playerId: "p1", amount: 2 });
    g = act(g, "p1", { type: "castSpell", cardId: huddle, targets, assist: { playerId: "p2", amount: 2 } });
    expect(g.players.p2!.manaPool.G).toBe(0);
    expect(g.players.p1!.manaPool.U).toBe(0);
    expect(g.cards[huddle]!.zone).toBe("stack");
  });
});

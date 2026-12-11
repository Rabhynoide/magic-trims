import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { advanceUntil, newTestGame } from "./helpers.js";
import { act, attackWith, mana, put, real, settle, toDamageTrigger, toMain, treasures } from "./ahoy-aide.js";
import { creatureStats, unblockableBy } from "../src/combat.js";

// Deck Ahoy Mateys : « one or more Pirates you control deal damage… » (filtre par sous-type de créature).

describe("Pirates qui blessent : Malcolm, Francisco, Skeleton Crew", () => {
  it("Malcolm : un Trésor par adversaire blessé par des Pirates, une seule fois pour deux Pirates", () => {
    let g = toMain(newTestGame(2));
    let malcolm: string, a: string, b: string;
    [g, malcolm] = put(g, "p1", real("Malcolm, Keen-Eyed Navigator"));
    [g, a] = put(g, "p1", real("Skeleton Crew"), 1);
    [g, b] = put(g, "p1", real("Skeleton Crew", { name: "Autre Pirate" }), 2);
    g = attackWith(g, "p1", [malcolm, a, b], "p2");
    g = settle(toDamageTrigger(g));
    expect(treasures(g)).toBe(1);
  });
  it("Malcolm : une créature qui n'est pas un Pirate ne déclenche rien", () => {
    let g = toMain(newTestGame(2));
    let malcolm: string, ours: string;
    [g, malcolm] = put(g, "p1", real("Malcolm, Keen-Eyed Navigator", { power: "0", toughness: "3" }));
    [g, ours] = put(g, "p1", real("Skeleton Crew", { typeLine: "Creature — Bear", oracleText: "" }), 1);
    g = attackWith(g, "p1", [ours], "p2");
    g = settle(advanceUntil(g, (s) => s.turn.step === "endCombat"));
    expect(g.players.p2!.life).toBeLessThan(40);
    expect(treasures(g)).toBe(0);
    expect(malcolm).toBeTruthy();
  });
});

describe("Statiques, évasion et pertes de vie", () => {
  it("Skeleton Crew : +1/+1 aux autres Squelettes et Pirates, pas à un Ours", () => {
    let g = toMain(newTestGame(2));
    let crew: string, pirate: string, bear: string;
    [g, crew] = put(g, "p1", real("Skeleton Crew"));
    [g, pirate] = put(g, "p1", real("Malcolm, Keen-Eyed Navigator"), 1);
    [g, bear] = put(g, "p1", real("Skeleton Crew", { name: "Ours", typeLine: "Creature — Bear", oracleText: "" }), 2);
    expect(creatureStats(g, g.cards[crew]!).power).toBe(3);
    expect(creatureStats(g, g.cards[pirate]!).power).toBe(4);
    expect(creatureStats(g, g.cards[bear]!).power).toBe(3);
  });
  it("Azure Fleet Admiral : ne peut pas être bloquée par les créatures du monarque", () => {
    let g = toMain(newTestGame(2));
    let admiral: string, blocker: string;
    [g, admiral] = put(g, "p1", real("Azure Fleet Admiral"));
    [g, blocker] = put(g, "p2", real("Skeleton Crew", { typeLine: "Creature — Bear", oracleText: "" }));
    expect(unblockableBy(g, g.cards[admiral]!, g.cards[blocker]!)).toBe(false);
    g = structuredClone(g);
    g.monarch = "p2";
    expect(unblockableBy(g, g.cards[admiral]!, g.cards[blocker]!)).toBe(true);
    g.monarch = "p1";
    expect(unblockableBy(g, g.cards[admiral]!, g.cards[blocker]!)).toBe(false);
  });
  it("Departed Deckhand : une autre créature n'est bloquable que par des Esprits, jusqu'à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let deckhand: string, ally: string, spirit: string, bear: string;
    [g, deckhand] = put(g, "p1", real("Departed Deckhand"));
    [g, ally] = put(g, "p1", real("Skeleton Crew", { typeLine: "Creature — Bear", oracleText: "" }), 1);
    [g, spirit] = put(g, "p2", real("Skeleton Crew", { typeLine: "Creature — Spirit", oracleText: "" }));
    [g, bear] = put(g, "p2", real("Skeleton Crew", { typeLine: "Creature — Bear", oracleText: "" }), 1);
    g = mana(g, "p1", "UUUU");
    g = act(g, "p1", { type: "activateAbility", cardId: deckhand, index: 0, targets: [{ kind: "card", id: ally }] });
    g = settle(g);
    expect(unblockableBy(g, g.cards[ally]!, g.cards[bear]!)).toBe(true);
    expect(unblockableBy(g, g.cards[ally]!, g.cards[spirit]!)).toBe(false);
  });
  it("Dire Fleet Ravager : chaque joueur perd le tiers de sa vie, arrondi au supérieur", () => {
    let g = toMain(newTestGame(2));
    g = structuredClone(g);
    g.players.p1!.life = 20;
    g.players.p2!.life = 10;
    [g] = put(g, "p1", real("Dire Fleet Ravager"));
    g = settle(g);
    expect(g.players.p1!.life).toBe(13);
    expect(g.players.p2!.life).toBe(6);
  });
  it("Rakdos Charm : chaque créature inflige 1 blessure à son contrôleur", () => {
    let g = toMain(newTestGame(2));
    let charm: string;
    [g] = put(g, "p1", real("Skeleton Crew", { typeLine: "Creature — Bear", oracleText: "" }), 0);
    [g] = put(g, "p1", real("Skeleton Crew", { typeLine: "Creature — Bear", oracleText: "" }), 1);
    [g] = put(g, "p2", real("Skeleton Crew", { typeLine: "Creature — Bear", oracleText: "" }), 0);
    [g, charm] = [g, g.players.p1!.zones.hand[0]!];
    g = structuredClone(g);
    g.cardData[g.cards[charm]!.cardId] = { ...real("Rakdos Charm", { manaCost: "{B}{R}", manaValue: 2 }), id: g.cards[charm]!.cardId };
    g = mana(g, "p1", "BR");
    const before = [g.players.p1!.life, g.players.p2!.life];
    g = act(g, "p1", { type: "castSpell", cardId: charm, modes: [2] });
    g = settle(g);
    expect(cardSupport(real("Rakdos Charm")).level).toBe("full");
    expect(g.players.p1!.life).toBe(before[0]! - 2);
    expect(g.players.p2!.life).toBe(before[1]! - 1);
  });
});

describe("Enterprising Scallywag : « descended » (700.11)", () => {
  it("un Trésor à la fin du tour seulement si une carte de permanent est allée au cimetière ce tour", () => {
    const fin = (descend: boolean) => {
      let g = toMain(newTestGame(2));
      let scallywag: string, ours: string;
      [g, scallywag] = put(g, "p1", real("Enterprising Scallywag"));
      [g, ours] = put(g, "p1", real("Skeleton Crew", { typeLine: "Creature — Bear", oracleText: "" }), 1);
      if (descend) g = act(g, "p1", { type: "moveCard", cardId: ours, to: "graveyard", force: true });
      g = act(g, "p1", { type: "nextStep", to: "end" });
      expect(scallywag).toBeTruthy();
      return treasures(settle(g));
    };
    expect(fin(true)).toBe(1);
    expect(fin(false)).toBe(0);
  });
});

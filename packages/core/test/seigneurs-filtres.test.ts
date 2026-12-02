import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Met une carte de la main du joueur sur le champ de bataille (sans mal d'invocation). */
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

const level = (name: string, oracleText: string) => cardSupport(fakeCard(name, { typeLine: "Creature — Elf", oracleText })).level;

describe("seigneurs à filtre : mots-clés, multicolore, « each », marqueurs", () => {
  it("sont lus en entier (Oracle exact)", () => {
    expect(level("Thunderclap Wyvern", "Flying\nOther creatures you control with flying get +1/+1.")).toBe("full");
    expect(level("Maze Glider", "Flying\nMulticolored creatures you control have flying.")).toBe("full");
    expect(level("Zegana, Utopian Speaker", "Each creature you control with a +1/+1 counter on it has trample.")).toBe("full");
    expect(level("Tesak, Judith's Hellhound", "Creatures you control with counters on them have haste.")).toBe("full");
  });

  it("les créatures avec vol d'un joueur reçoivent +1/+1, les autres non", () => {
    let g = newTestGame(2);
    let wyvern: string, flyer: string, bear: string, theirs: string;
    [g, wyvern] = put(g, "p1", fakeCard("Wyvern", { typeLine: "Creature — Drake", oracleText: "Flying\nOther creatures you control with flying get +1/+1.", power: "2", toughness: "2" }), 0);
    [g, flyer] = put(g, "p1", fakeCard("Oiseau", { typeLine: "Creature — Bird", oracleText: "Flying", power: "1", toughness: "1" }), 0);
    [g, bear] = put(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }), 0);
    [g, theirs] = put(g, "p2", fakeCard("Oiseau adverse", { typeLine: "Creature — Bird", oracleText: "Flying", power: "1", toughness: "1" }), 0);
    expect(creatureStats(g, g.cards[wyvern]!)).toMatchObject({ power: 2, toughness: 2 });
    expect(creatureStats(g, g.cards[flyer]!)).toMatchObject({ power: 2, toughness: 2 });
    expect(creatureStats(g, g.cards[bear]!)).toMatchObject({ power: 2, toughness: 2 });
    expect(creatureStats(g, g.cards[theirs]!)).toMatchObject({ power: 1, toughness: 1 });
  });

  it("multicolore : seules les créatures de deux couleurs ou plus gagnent le mot-clé", () => {
    let g = newTestGame(2);
    let glider: string, multi: string, mono: string;
    [g, glider] = put(g, "p1", fakeCard("Glider", { typeLine: "Creature — Construct", oracleText: "Multicolored creatures you control have lifelink.", power: "1", toughness: "1" }), 0);
    [g, multi] = put(g, "p1", fakeCard("Bicolore", { typeLine: "Creature — Elf", colors: ["W", "U"], power: "1", toughness: "1" }), 0);
    [g, mono] = put(g, "p1", fakeCard("Mono", { typeLine: "Creature — Elf", colors: ["W"], power: "1", toughness: "1" }), 0);
    expect(hasKeyword(g, g.cards[multi]!, "Lifelink")).toBe(true);
    expect(hasKeyword(g, g.cards[mono]!, "Lifelink")).toBe(false);
    expect(hasKeyword(g, g.cards[glider]!, "Lifelink")).toBe(false);
  });

  it("« with counters on them » : seules les créatures marquées gagnent le mot-clé", () => {
    let g = newTestGame(2);
    let marked: string, plain: string;
    [g] = put(g, "p1", fakeCard("Hound", { typeLine: "Creature — Dog", oracleText: "Creatures you control with counters on them have haste.", power: "1", toughness: "1" }), 0);
    [g, marked] = put(g, "p1", fakeCard("Marquée", { typeLine: "Creature — Elf", power: "1", toughness: "1" }), 0);
    [g, plain] = put(g, "p1", fakeCard("Nue", { typeLine: "Creature — Elf", power: "1", toughness: "1" }), 0);
    g.cards[marked]!.counters["+1/+1"] = 1;
    expect(hasKeyword(g, g.cards[marked]!, "Haste")).toBe(true);
    expect(hasKeyword(g, g.cards[plain]!, "Haste")).toBe(false);
  });
});

describe("Auras « its activated abilities can't be activated » (Gelid Shackles, Faith's Fetters)", () => {
  const level2 = (oracleText: string, typeLine: string) => cardSupport(fakeCard("Aura", { typeLine, oracleText })).level;

  it("sont lues en entier (Oracle exact)", () => {
    expect(level2("Enchant creature\nEnchanted creature can't block, and its activated abilities can't be activated.", "Enchantment — Aura")).toBe("full");
    expect(level2("Enchant permanent\nEnchanted permanent can't attack or block, and its activated abilities can't be activated unless they're mana abilities.", "Enchantment — Aura")).toBe("full");
  });

  it("la créature enchantée ne peut plus activer de capacité ; avec « unless mana », le mana reste possible", () => {
    let g = newTestGame(2);
    let elf: string, aura: string;
    [g, elf] = put(g, "p1", fakeCard("Elfe", { typeLine: "Creature — Elf", oracleText: "{T}: Add {G}.", power: "1", toughness: "1" }), 0);
    [g, aura] = put(g, "p2", fakeCard("Shackles", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature can't block, and its activated abilities can't be activated." }), 0);
    g = structuredClone(g);
    g.cards[aura]!.attachedTo = elf;
    expect(applyAction(g, { actorId: "p1", action: { type: "tapForMana", cardId: elf } }).ok).toBe(false);

    let g2 = newTestGame(2);
    [g2, elf] = put(g2, "p1", fakeCard("Elfe", { typeLine: "Creature — Elf", oracleText: "{T}: Add {G}.", power: "1", toughness: "1" }), 0);
    [g2, aura] = put(g2, "p2", fakeCard("Fetters", { typeLine: "Enchantment — Aura", oracleText: "Enchant permanent\nEnchanted permanent can't attack or block, and its activated abilities can't be activated unless they're mana abilities." }), 0);
    g2 = structuredClone(g2);
    g2.cards[aura]!.attachedTo = elf;
    expect(applyAction(g2, { actorId: "p1", action: { type: "tapForMana", cardId: elf } }).ok).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { colorsOf, creatureStats, hasKeyword, isCreature } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { cardManaOptions } from "../src/reducer.js";
import { applyAction } from "./preparation.js";
import { cardTypeLine } from "../src/statics.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice)) break;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const sorted = (a: string[][]) => a.map((o) => o.join("")).sort();

const bloodMoon = fakeCard("Blood Moon", { typeLine: "Enchantment", manaCost: "{2}{R}", colors: ["R"], oracleText: "Nonbasic lands are Mountains." });
const urborg = fakeCard("Urborg, Tomb of Yawgmoth", { typeLine: "Legendary Land", oracleText: "Each land is a Swamp in addition to its other land types." });
const forest = fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" });
const dryad = fakeCard("Dryad of the Ilysian Grove", {
  typeLine: "Enchantment Creature — Nymph Dryad",
  manaCost: "{2}{G}",
  colors: ["G"],
  power: "2",
  toughness: "4",
  oracleText: "You may play an additional land on each of your turns.\nLands you control are every basic land type in addition to their other types.",
});
const ashaya = fakeCard("Ashaya, Soul of the Wild", {
  typeLine: "Legendary Creature — Elemental",
  manaCost: "{3}{G}{G}",
  colors: ["G"],
  power: "*",
  toughness: "*",
  oracleText: "Ashaya's power and toughness are each equal to the number of lands you control.\nNontoken creatures you control are Forest lands in addition to their other types. (They're still affected by summoning sickness.)",
});
const bear = fakeCard("Bear", { typeLine: "Creature — Bear", manaCost: "{1}{G}", colors: ["G"], power: "2", toughness: "2" });
const humility = fakeCard("Humility", { typeLine: "Enchantment", manaCost: "{2}{W}{W}", colors: ["W"], oracleText: "All creatures lose all abilities and have base power and toughness 1/1." });
const anthem = fakeCard("Glorious Anthem", { typeLine: "Enchantment", manaCost: "{1}{W}{W}", colors: ["W"], oracleText: "Creatures you control get +1/+1." });
const lord = fakeCard("Sky Lord", { typeLine: "Creature — Bird", power: "1", toughness: "1", oracleText: "Other creatures you control have flying." });
const archon = fakeCard("Harmonious Archon", { typeLine: "Creature — Archon", manaCost: "{4}{W}", colors: ["W"], power: "4", toughness: "5", oracleText: "Non-Archon creatures have base power and toughness 3/3." });
const kenrith = fakeCard("Kenrith's Transformation", {
  typeLine: "Enchantment — Aura",
  manaCost: "{1}{G}",
  colors: ["G"],
  oracleText: "Enchant creature\nWhen Kenrith's Transformation enters, draw a card.\nEnchanted creature loses all abilities and is a green Elk creature with base power and toughness 3/3. (It loses all other card types and creature types.)",
});

describe("Couche 4 : types (613.1d) sur le moteur de couches", () => {
  it("Urborg ajoute Marais à chaque terrain : la Forêt produit G ou B", () => {
    let g = toMain(newTestGame(2));
    let f: string, u: string;
    [g, f] = put(g, "p1", forest);
    [g, u] = put(g, "p1", urborg, 1);
    expect(cardTypeLine(g, g.cards[f]!)).toBe("Basic Land — Forest Swamp");
    expect(sorted(cardManaOptions(g, g.cards[f]!))).toEqual(["B", "G"]);
    expect(cardTypeLine(g, g.cards[u]!)).toBe("Legendary Land — Swamp");
  });

  it("613.8 : Blood Moon l'emporte sur Urborg quel que soit l'ordre d'arrivée (dépendance)", () => {
    for (const urborgFirst of [true, false]) {
      let g = toMain(newTestGame(2));
      let f: string, u: string;
      [g, f] = put(g, "p1", forest, 0);
      if (urborgFirst) [g, u] = put(g, "p1", urborg, 1);
      else [g] = put(g, "p1", bloodMoon, 1);
      if (urborgFirst) [g] = put(g, "p1", bloodMoon, 2);
      else [g, u] = put(g, "p1", urborg, 2);
      // Urborg, terrain non basique, est une Montagne sans capacités : il ne donne plus Marais.
      expect(cardTypeLine(g, g.cards[u!]!)).toBe("Legendary Land — Mountain");
      expect(sorted(cardManaOptions(g, g.cards[u!]!))).toEqual(["R"]);
      expect(cardTypeLine(g, g.cards[f]!)).toBe("Basic Land — Forest");
      expect(sorted(cardManaOptions(g, g.cards[f]!))).toEqual(["G"]);
    }
  });

  it("Dryad of the Ilysian Grove : les terrains ont les cinq types de terrain de base", () => {
    let g = toMain(newTestGame(2));
    let f: string, mine: string;
    [g, f] = put(g, "p1", forest);
    [g] = put(g, "p1", dryad, 1);
    const other = put(g, "p2", forest);
    expect(cardTypeLine(g, g.cards[f]!)).toBe("Basic Land — Forest Plains Island Swamp Mountain");
    expect(sorted(cardManaOptions(g, g.cards[f]!))).toEqual(["B", "G", "R", "U", "W"]);
    // Les terrains de l'adversaire ne sont pas touchés.
    expect(cardTypeLine(other[0], other[0].cards[other[1]]!)).toBe("Basic Land — Forest");
    expect(cardSupport(dryad).level).toBe("full");
    void mine!;
  });

  it("Ashaya : les créatures non-jetons sont aussi des terrains Forêt", () => {
    let g = toMain(newTestGame(2));
    let b: string;
    expect(cardSupport(ashaya).unknown).toEqual([]);
    // Ashaya vaut autant que le nombre de terrains : sans terrain elle serait 0/0 (704.5f).
    [g] = put(g, "p1", forest);
    [g] = put(g, "p1", ashaya);
    [g, b] = put(g, "p1", bear, 1);
    expect(cardTypeLine(g, g.cards[b]!)).toBe("Creature Land — Bear Forest");
    expect(isCreature(g, g.cards[b]!)).toBe(true);
    expect(sorted(cardManaOptions(g, g.cards[b]!))).toEqual(["G"]);
  });
});

describe("Couches 6 et 7 : capacités perdues, force et endurance de base", () => {
  it("613.8 : Humility retire aussi la capacité du seigneur, que celui-ci soit plus récent ou plus ancien", () => {
    for (const lordFirst of [true, false]) {
      let g = toMain(newTestGame(2));
      let victim: string;
      if (lordFirst) [g] = put(g, "p1", lord, 0);
      [g, victim] = put(g, "p1", bear, 1);
      [g] = put(g, "p1", humility, 2);
      if (!lordFirst) [g] = put(g, "p1", lord, 3);
      // Le seigneur est une créature : il perd sa capacité, donc ne donne pas le vol (dépendance 613.8).
      expect(hasKeyword(g, g.cards[victim]!, "Flying")).toBe(false);
      expect(creatureStats(g, g.cards[victim]!)).toEqual({ power: 1, toughness: 1 });
    }
  });

  it("Humility : force et endurance de base 1/1 (7b), puis un bonus (7c) s'ajoute quel que soit l'horodatage", () => {
    for (const anthemFirst of [true, false]) {
      let g = toMain(newTestGame(2));
      let b: string;
      [g, b] = put(g, "p1", bear, 0);
      if (anthemFirst) [g] = put(g, "p1", anthem, 1);
      [g] = put(g, "p1", humility, 2);
      if (!anthemFirst) [g] = put(g, "p1", anthem, 1);
      expect(creatureStats(g, g.cards[b]!)).toEqual({ power: 2, toughness: 2 });
    }
  });

  it("Harmonious Archon : les autres créatures ont une force et une endurance de base de 3/3, pas l'Archon", () => {
    let g = toMain(newTestGame(2));
    let b: string, a: string;
    expect(cardSupport(archon).level).toBe("full");
    [g, b] = put(g, "p1", bear, 0);
    [g, a] = put(g, "p2", archon, 0);
    expect(creatureStats(g, g.cards[b]!)).toEqual({ power: 3, toughness: 3 });
    expect(creatureStats(g, g.cards[a]!)).toEqual({ power: 4, toughness: 5 });
  });

  it("Kenrith's Transformation : un Elfe vert 3/3 sans capacités, puis elle redevient elle-même", () => {
    expect(cardSupport(kenrith).unknown).toEqual([]);
    let g = toMain(newTestGame(2));
    let victim: string, aura: string;
    [g, victim] = put(g, "p2", fakeCard("Angel", { typeLine: "Creature — Angel", colors: ["W"], power: "4", toughness: "4", oracleText: "Flying", keywords: ["Flying"] }));
    [g, aura] = inHand(g, "p1", kenrith);
    g = mana(g, "p1", "GC");
    g = act(g, "p1", { type: "castSpell", cardId: aura, targets: [{ kind: "card", id: victim }] });
    g = resolveAll(g);
    expect(cardTypeLine(g, g.cards[victim]!)).toBe("Creature — Elk");
    expect(colorsOf(g, g.cards[victim]!)).toEqual(["G"]);
    expect(creatureStats(g, g.cards[victim]!)).toEqual({ power: 3, toughness: 3 });
    expect(hasKeyword(g, g.cards[victim]!, "Flying")).toBe(false);
    g = act(g, "p1", { type: "moveCard", cardId: aura, to: "graveyard", force: true });
    expect(cardTypeLine(g, g.cards[victim]!)).toBe("Creature — Angel");
    expect(hasKeyword(g, g.cards[victim]!, "Flying")).toBe(true);
  });
});

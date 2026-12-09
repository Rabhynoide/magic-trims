// Exotic Orchard, Command Tower : couleurs de l'identité du commandant (903.4) et ce qu'un terrain adverse pourrait produire (106.7). Issue #214.
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { cardManaOptions } from "../src/reducer.js";
import { applyAction } from "./preparation.js";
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
/** Donne une identité de couleur aux commandants d'un joueur. */
function identity(g: GameState, playerId: string, colors: string[]): GameState {
  g = structuredClone(g);
  for (const c of Object.values(g.cards)) {
    if (c.isCommander && c.ownerId === playerId) g.cardData[c.cardId] = { ...g.cardData[c.cardId]!, colorIdentity: colors };
  }
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });

// Oracle exact (Scryfall).
const ORCHARD = fakeCard("Exotic Orchard", { typeLine: "Land", oracleText: "{T}: Add one mana of any color that a land an opponent controls could produce." });
const TOWER = fakeCard("Command Tower", { typeLine: "Land", oracleText: "{T}: Add one mana of any color in your commander's color identity." });
const FOREST = fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" });

describe("Exotic Orchard et Command Tower (#214)", () => {
  it("Command Tower : seulement les couleurs de l'identité de son commandant (903.4)", () => {
    expect(cardSupport(TOWER).level).toBe("full");
    let g = identity(identity(toMain(newTestGame(2)), "p1", ["U", "R"]), "p2", ["G"]);
    let tower: string;
    [g, tower] = put(g, "p1", TOWER);
    expect(cardManaOptions(g, g.cards[tower]!)).toEqual([["U"], ["R"]]);
    // Sans couleur dans l'identité : aucun mana (903.4f).
    g = identity(g, "p1", []);
    expect(cardManaOptions(g, g.cards[tower]!)).toEqual([]);
  });

  it("Exotic Orchard : la Command Tower adverse ne donne que l'identité de son contrôleur", () => {
    expect(cardSupport(ORCHARD).level).toBe("full");
    let g = identity(identity(toMain(newTestGame(2)), "p1", ["U", "R"]), "p2", ["B", "G"]);
    let orchard: string;
    [g, orchard] = put(g, "p1", ORCHARD);
    // Aucun terrain adverse : rien.
    expect(cardManaOptions(g, g.cards[orchard]!)).toEqual([]);
    [g] = put(g, "p2", TOWER);
    expect(cardManaOptions(g, g.cards[orchard]!)).toEqual([["B"], ["G"]]);
    [g] = put(g, "p2", FOREST);
    expect(cardManaOptions(g, g.cards[orchard]!)).toEqual([["B"], ["G"]]);
    // Ses propres terrains ne comptent pas.
    [g] = put(g, "p1", fakeCard("Plains", { typeLine: "Basic Land — Plains", oracleText: "({T}: Add {W}.)" }));
    expect(cardManaOptions(g, g.cards[orchard]!)).toEqual([["B"], ["G"]]);
    g = act(g, "p1", { type: "tapForMana", cardId: orchard, choice: 0 });
    expect(g.players.p1!.manaPool.B).toBe(1);
  });

  it("Exotic Orchard : un Trésor adverse ne compte pas, une capacité de mana à coût d'un terrain si", () => {
    let g = identity(toMain(newTestGame(2)), "p2", ["G"]);
    let orchard: string;
    [g, orchard] = put(g, "p1", ORCHARD);
    [g] = put(g, "p2", fakeCard("Shimmering Grotto", { typeLine: "Land", oracleText: "{T}: Add {C}.\n{1}, {T}: Add one mana of any color." }));
    expect(cardManaOptions(g, g.cards[orchard]!)).toEqual([["W"], ["U"], ["B"], ["R"], ["G"]]);
  });
  it("Mox Amber, Plaza of Heroes : couleurs des permanents légendaires du joueur, pas les cinq couleurs", () => {
    const MOX = fakeCard("Mox Amber", { typeLine: "Legendary Artifact", oracleText: "{T}: Add one mana of any color among legendary creatures and planeswalkers you control." });
    const PLAZA = fakeCard("Plaza of Heroes", { typeLine: "Land", oracleText: "{T}: Add {C}.\n{T}: Add one mana of any color. Spend this mana only to cast a legendary spell.\n{T}: Add one mana of any color among legendary permanents you control.\n{3}, {T}, Exile this land: Target legendary creature gains hexproof and indestructible until end of turn." });
    expect(cardSupport(MOX).level).toBe("full");
    let g = toMain(newTestGame(2));
    let mox: string, plaza: string;
    [g, mox] = put(g, "p1", MOX);
    // Mox Amber est légendaire mais n'est ni une créature ni un planeswalker : aucun mana.
    expect(cardManaOptions(g, g.cards[mox]!)).toEqual([]);
    [g] = put(g, "p1", fakeCard("Héros", { typeLine: "Legendary Creature — Human", colors: ["R"], power: "2", toughness: "2" }));
    [g] = put(g, "p1", fakeCard("Relique", { typeLine: "Legendary Enchantment", colors: ["U"] }));
    [g] = put(g, "p2", fakeCard("Rival", { typeLine: "Legendary Creature — Elf", colors: ["G"], power: "2", toughness: "2" }));
    expect(cardManaOptions(g, g.cards[mox]!)).toEqual([["R"]]);
    [g, plaza] = put(g, "p1", PLAZA);
    // Plaza : {C}, une couleur au choix réservée aux sorts légendaires, et les couleurs des permanents légendaires (rouge, bleu).
    const options = cardManaOptions(g, g.cards[plaza]!).map((o) => o.join(""));
    expect(options.filter((o) => o === "R" || o === "U").length).toBeGreaterThan(0);
    expect(options).toContain("C");
  });

  it("The Grey Havens : couleurs des cartes de créature légendaires du cimetière", () => {
    const HAVENS = fakeCard("The Grey Havens", { typeLine: "Legendary Land", oracleText: "When The Grey Havens enters, scry 1.\n{T}: Add {C}.\n{T}: Add one mana of any color among legendary creature cards in your graveyard." });
    let g = toMain(newTestGame(2));
    let havens: string;
    [g, havens] = put(g, "p1", HAVENS);
    expect(cardManaOptions(g, g.cards[havens]!)).toEqual([["C"]]);
    g = structuredClone(g);
    const dead = g.players.p1!.zones.hand[0]!;
    g.cardData[g.cards[dead]!.cardId] = { ...fakeCard("Ancien héros", { typeLine: "Legendary Creature — Elf", colors: ["W", "B"], power: "1", toughness: "1" }), id: g.cards[dead]!.cardId };
    g = act(g, "p1", { type: "moveCard", cardId: dead, to: "graveyard", force: true });
    expect(cardManaOptions(g, g.cards[havens]!)).toEqual([["C"], ["W"], ["B"]]);
  });

  it("Gond Gate : seulement ce que les Portes du joueur pourraient produire (106.7)", () => {
    const GOND = fakeCard("Gond Gate", { typeLine: "Land — Gate", oracleText: "Gates you control enter untapped.\n{T}: Add {C}.\n{T}: Add one mana of any color that a Gate you control could produce." });
    let g = toMain(newTestGame(2));
    let gond: string;
    [g, gond] = put(g, "p1", GOND);
    [g] = put(g, "p1", FOREST);
    expect(cardManaOptions(g, g.cards[gond]!)).toEqual([["C"]]);
    [g] = put(g, "p1", fakeCard("Azorius Guildgate", { typeLine: "Land — Gate", oracleText: "This land enters tapped.\n{T}: Add {W} or {U}." }));
    expect(cardManaOptions(g, g.cards[gond]!)).toEqual([["C"], ["W"], ["U"]]);
  });
});

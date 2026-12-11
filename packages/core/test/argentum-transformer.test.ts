import { describe, expect, it } from "vitest";
import { creatureStats, hasKeyword, isCreature } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, real, refuse, resolveAll, toMain } from "./argentum-helpers.js";

const vampire = () => fakeCard("Vampire Interloper", { typeLine: "Creature — Vampire Scout", manaCost: "{1}{B}", power: "2", toughness: "1" });
const shock = () => fakeCard("Shock", { typeLine: "Instant", manaCost: "{R}", oracleText: "Shock deals 2 damage to any target." });

/** Passe le tour et résout les capacités d'entretien. */
function nextTurn(g: GameState, actor: string): GameState {
  return resolveAll(endTurn(g, actor));
}

describe("Transformer et jour/nuit (lot 8 argentum)", () => {
  it("les cartes sont gérées", () => {
    for (const name of ["Bloodline Keeper // Lord of Lineage", "Village Messenger // Moonrise Intruder", "Brutal Cathar // Moonrage Brute"]) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("Bloodline Keeper : se transforme avec cinq Vampires, puis Lord of Lineage renforce les autres", () => {
    let g = toMain(newTestGame(2));
    let keeper: string;
    [g, keeper] = put(g, "p1", real("Bloodline Keeper // Lord of Lineage"));
    g = mana(g, "p1", "B");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: keeper, index: 1 })).toBeTruthy();
    let bat = "";
    for (let i = 0; i < 4; i++) [g, bat] = put(g, "p1", vampire());
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: keeper, index: 1 }));
    expect(g.cards[keeper]!.faceIndex).toBe(1);
    expect(creatureStats(g, g.cards[bat]!)).toEqual({ power: 4, toughness: 3 });
  });

  it("Village Messenger : se transforme si personne n'a lancé de sort, et revient après deux sorts d'un joueur", () => {
    let g = toMain(newTestGame(2));
    let messenger: string;
    [g, messenger] = put(g, "p1", real("Village Messenger // Moonrise Intruder"));
    g = nextTurn(g, "p1");
    expect(g.cards[messenger]!.faceIndex).toBe(1);
    // Tour de p2 : deux sorts lancés.
    g = toMain(g);
    for (let i = 0; i < 2; i++) {
      let spell: string;
      [g, spell] = inHand(g, "p2", shock());
      g = mana(g, "p2", "R");
      g = resolveAll(act(g, "p2", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p1" }] }));
    }
    g = nextTurn(g, "p2");
    expect(g.cards[messenger]!.faceIndex).toBe(0);
  });

  it("Jour et nuit : un permanent daybound fait commencer le jour, la nuit tombe sans sort du joueur actif", () => {
    let g = toMain(newTestGame(2));
    let cathar: string;
    [g, cathar] = put(g, "p1", real("Brutal Cathar // Moonrage Brute"));
    g = resolveAll(g);
    expect(g.dayNight).toBe("day");
    g = nextTurn(g, "p1");
    expect(g.dayNight).toBe("night");
    expect(g.cards[cathar]!.faceIndex).toBe(1);
    // Une transformation par un autre effet est impossible (702.145).
    let other: string;
    [g, other] = put(g, "p2", real("Brutal Cathar // Moonrage Brute"));
    expect(g.cards[other]!.faceIndex).toBe(1);
  });
});

describe("Reconfigurer (lot 8 argentum)", () => {
  it("Lizard Blades : attaché, ce n'est plus une créature ; détaché, il en redevient une", () => {
    expect(cardSupport(real("Lizard Blades"))).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let blades: string, bear: string;
    [g, blades] = put(g, "p1", real("Lizard Blades"));
    [g, bear] = put(g, "p1", fakeCard("Grizzly Bears", { typeLine: "Creature — Bear", manaCost: "{1}{G}", power: "2", toughness: "2" }));
    g = mana(g, "p1", "RRRR");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: blades, index: 1 })).toMatch(/attaché/);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: blades, index: 0, targets: [{ kind: "card", id: blades }] })).toBeTruthy();
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: blades, index: 0, targets: [{ kind: "card", id: bear }] }));
    expect(g.cards[blades]!.attachedTo).toBe(bear);
    expect(isCreature(g, g.cards[blades]!)).toBe(false);
    expect(hasKeyword(g, g.cards[bear]!, "Double strike")).toBe(true);
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: blades, index: 1 }));
    expect(g.cards[blades]!.attachedTo).toBeUndefined();
    expect(isCreature(g, g.cards[blades]!)).toBe(true);
  });
});

describe("Seller (lot 8 argentum)", () => {
  it("Quilled Charger : sellé comme un rituel, puis « attacks while saddled »", () => {
    expect(cardSupport(real("Quilled Charger"))).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let mount: string, rider: string;
    [g, mount] = put(g, "p1", real("Quilled Charger"));
    [g, rider] = put(g, "p1", fakeCard("Grizzly Bears", { typeLine: "Creature — Bear", manaCost: "{1}{G}", power: "2", toughness: "2" }));
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: mount, index: 0, crew: [rider] }));
    expect(g.cards[mount]!.saddled).toBe(true);
    expect(g.cards[rider]!.tapped).toBe(true);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: mount, defender: "p2" }] });
    g = resolveAll(g);
    expect(creatureStats(g, g.cards[mount]!)).toEqual({ power: 5, toughness: 5 });
    expect(hasKeyword(g, g.cards[mount]!, "Menace")).toBe(true);
    g = endTurn(g, "p1");
    expect(g.cards[mount]!.saddled).toBeUndefined();
  });
});

describe("Station (lot 8 argentum)", () => {
  it("Wedgelight Rammer : marqueurs de charge égaux à la force, créature volante à 9+", () => {
    expect(cardSupport(real("Wedgelight Rammer"))).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let ship: string;
    [g, ship] = put(g, "p1", real("Wedgelight Rammer"));
    g = resolveAll(g);
    const giant = () => fakeCard("Hill Giant", { typeLine: "Creature — Giant", manaCost: "{3}{R}", power: "5", toughness: "3" });
    let a: string, b: string;
    [g, a] = put(g, "p1", giant());
    [g, b] = put(g, "p1", giant());
    expect(refuse(g, "p1", { type: "activateAbility", cardId: ship, index: 0, crew: [a, b] })).toMatch(/Station/);
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: ship, index: 0, crew: [a] }));
    expect(g.cards[ship]!.counters["charge"]).toBe(5);
    expect(isCreature(g, g.cards[ship]!)).toBe(false);
    expect(hasKeyword(g, g.cards[ship]!, "Flying")).toBe(false);
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: ship, index: 0, crew: [b] }));
    expect(g.cards[ship]!.counters["charge"]).toBe(10);
    expect(isCreature(g, g.cards[ship]!)).toBe(true);
    expect(creatureStats(g, g.cards[ship]!)).toEqual({ power: 3, toughness: 4 });
    expect(hasKeyword(g, g.cards[ship]!, "Flying")).toBe(true);
    expect(hasKeyword(g, g.cards[ship]!, "First strike")).toBe(true);
  });
});

describe("Station : force lue à la résolution (702.184a)", () => {
  it("la créature engagée grandit avant la résolution : autant de marqueurs que sa force à ce moment", () => {
    let g = toMain(newTestGame(2));
    let ship: string, a: string, pump: string;
    [g, ship] = put(g, "p1", real("Wedgelight Rammer"));
    g = resolveAll(g);
    [g, a] = put(g, "p1", fakeCard("Hill Giant", { typeLine: "Creature — Giant", manaCost: "{3}{R}", power: "5", toughness: "3" }));
    [g, pump] = inHand(g, "p1", fakeCard("Giant Growth", { typeLine: "Instant", manaCost: "{G}", colors: ["G"], oracleText: "Target creature gets +3/+3 until end of turn." }));
    g = act(g, "p1", { type: "activateAbility", cardId: ship, index: 0, crew: [a] });
    g = act(mana(g, "p1", "G"), "p1", { type: "castSpell", cardId: pump, targets: [{ kind: "card", id: a }] });
    g = resolveAll(g);
    expect(g.cards[ship]!.counters["charge"]).toBe(8);
  });
});

describe("Fabrication (lot 8 argentum)", () => {
  it("Tithing Blade : exile une créature du cimetière, revient transformée", () => {
    expect(cardSupport(real("Tithing Blade // Consuming Sepulcher"))).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let blade: string, dead: string, rock: string;
    [g, blade] = put(g, "p1", real("Tithing Blade // Consuming Sepulcher"));
    g = resolveAll(g);
    [g, dead] = put(g, "p1", fakeCard("Grizzly Bears", { typeLine: "Creature — Bear", manaCost: "{1}{G}", power: "2", toughness: "2" }));
    g = act(g, "p1", { type: "moveCard", cardId: dead, to: "graveyard", force: true });
    [g, rock] = put(g, "p1", fakeCard("Mind Stone", { typeLine: "Artifact", manaCost: "{2}" }));
    g = mana(g, "p1", "BBBBB");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: blade, index: 0, exile: [rock] })).toMatch(/fabriquer/);
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: blade, index: 0, exile: [dead] }));
    expect(g.cards[dead]!.zone).toBe("exile");
    expect(g.cards[blade]!.zone).toBe("battlefield");
    expect(g.cards[blade]!.faceIndex).toBe(1);
  });
});

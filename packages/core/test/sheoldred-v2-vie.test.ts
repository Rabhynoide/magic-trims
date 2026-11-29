import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, BEAR, library, mana, put, real, refuse, resolveAll, SWAMP, setData, toMain, waiting } from "./sheoldred-v2-helpers.js";

const DRAIN = () => fakeCard("Drain", { typeLine: "Instant", manaCost: "", manaValue: 0, oracleText: "Target opponent loses 3 life." });
const lifeOf = (g: GameState, id: string) => g.players[id]!.life;

describe("Pertes de vie : Bloodletter of Aclazotz, Liliana's Caress, Mindcrank", () => {
  it("les cartes sont entièrement gérées", () => {
    for (const n of ["Bloodletter of Aclazotz", "Liliana's Caress", "Mindcrank", "No Mercy", "Reanimate", "Castle Locthwain", "War Room", "Dread Presence", "Defile", "Snuff Out", "Dark Deal"]) {
      expect(cardSupport(real(n)).unknown, n).toEqual([]);
    }
  });

  it("Bloodletter : la perte de vie d'un adversaire est doublée pendant le tour de son contrôleur", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Bloodletter of Aclazotz"));
    let spell: string;
    [g, spell] = [structuredClone(g), g.players.p1!.zones.hand[0]!];
    setData(g, spell, DRAIN());
    const before = lifeOf(g, "p2");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] }));
    expect(lifeOf(g, "p2")).toBe(before - 6);
  });

  it("Bloodletter : pas de doublement pendant le tour de l'adversaire, ni pour soi-même", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Bloodletter of Aclazotz"));
    // Tour de p2 : p1 (le contrôleur) n'est pas actif.
    g.turn.activePlayerId = "p2";
    g.priority = { playerId: "p2" } as typeof g.priority;
    const spell = g.players.p2!.zones.hand[0]!;
    setData(g, spell, fakeCard("Drain", { typeLine: "Instant", manaCost: "", manaValue: 0, oracleText: "Target opponent loses 3 life." }));
    const before = lifeOf(g, "p1");
    g = resolveAll(act(g, "p2", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p1" }] }));
    expect(lifeOf(g, "p1")).toBe(before - 3);
  });

  it("Bloodletter : les blessures infligées à un adversaire causent une perte doublée, les blessures restent les mêmes", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Bloodletter of Aclazotz"));
    let pinger: string;
    [g, pinger] = put(g, "p1", fakeCard("Pinger", { typeLine: "Creature — Wizard", manaCost: "", manaValue: 0, power: "1", toughness: "1", oracleText: "{T}: ~ deals 1 damage to target player." }), 0);
    const before = lifeOf(g, "p2");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: pinger, index: 0, targets: [{ kind: "player", id: "p2" }] }));
    expect(lifeOf(g, "p2")).toBe(before - 2);
  });

  it("Liliana's Caress : l'adversaire qui défausse perd 2 PV par carte (et pas le joueur lui-même)", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Liliana's Caress"));
    let deal: string;
    [g, deal] = [structuredClone(g), g.players.p1!.zones.hand[0]!];
    setData(g, deal, real("Dark Deal"));
    const handP2 = g.players.p2!.zones.hand.length;
    const handP1 = g.players.p1!.zones.hand.length - 1;
    const before2 = lifeOf(g, "p2");
    const before1 = lifeOf(g, "p1");
    g = mana(g, "p1", "BBB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: deal }));
    expect(lifeOf(g, "p2")).toBe(before2 - 2 * handP2);
    expect(lifeOf(g, "p1")).toBe(before1);
    // Dark Deal : chacun pioche autant de cartes moins une.
    expect(g.players.p2!.zones.hand.length).toBe(handP2 - 1);
    expect(g.players.p1!.zones.hand.length).toBe(handP1 - 1);
  });

  it("Mindcrank : l'adversaire qui perd de la vie meule autant de cartes", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Mindcrank"));
    let spell: string;
    [g, spell] = [structuredClone(g), g.players.p1!.zones.hand[0]!];
    setData(g, spell, DRAIN());
    const lib = g.players.p2!.zones.library.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] }));
    expect(g.players.p2!.zones.library.length).toBe(lib - 3);
  });

  it("Mindcrank + Bloodletter : meule autant de cartes que de vie réellement perdue (doublée)", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Mindcrank"));
    [g] = put(g, "p1", real("Bloodletter of Aclazotz"), 0);
    const spell = g.players.p1!.zones.hand[0]!;
    setData(g, spell, DRAIN());
    const lib = g.players.p2!.zones.library.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] }));
    expect(g.players.p2!.zones.library.length).toBe(lib - 6);
  });
});

describe("No Mercy", () => {
  it("détruit la créature qui blesse son contrôleur", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("No Mercy"));
    let pinger: string;
    [g, pinger] = put(g, "p2", fakeCard("Pinger", { typeLine: "Creature — Wizard", manaCost: "", manaValue: 0, power: "1", toughness: "1", oracleText: "{T}: ~ deals 1 damage to target player." }));
    // p2 active pour activer sa capacité.
    g.turn.activePlayerId = "p2";
    g.priority = { playerId: "p2" } as typeof g.priority;
    g = resolveAll(act(g, "p2", { type: "activateAbility", cardId: pinger, index: 0, targets: [{ kind: "player", id: "p1" }] }));
    expect(g.cards[pinger]!.zone).toBe("graveyard");
  });
});

describe("Reanimate, Castle Locthwain, War Room", () => {
  it("Reanimate : perd autant de PV que la valeur de mana de la créature", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = [structuredClone(g), g.players.p1!.zones.hand[0]!];
    setData(g, spell, real("Reanimate"));
    const dead = g.players.p2!.zones.library[0]!;
    setData(g, dead, fakeCard("Dragon", { typeLine: "Creature — Dragon", manaCost: "{4}{R}{R}", manaValue: 6, power: "5", toughness: "5" }));
    g = act(g, "p2", { type: "moveCard", cardId: dead, to: "graveyard", force: true });
    g = mana(g, "p1", "B");
    const before = lifeOf(g, "p1");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: dead }] }));
    expect(g.cards[dead]!.zone).toBe("battlefield");
    expect(g.cards[dead]!.controllerId).toBe("p1");
    expect(lifeOf(g, "p1")).toBe(before - 6);
  });

  it("Castle Locthwain : pioche puis perd autant de PV que de cartes en main", () => {
    let g = toMain(newTestGame(2));
    let castle: string;
    [g, castle] = put(g, "p1", real("Castle Locthwain"));
    g.cards[castle]!.tapped = false;
    g = mana(g, "p1", "BBB");
    const before = lifeOf(g, "p1");
    const hand = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: castle, index: 0 }));
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
    expect(lifeOf(g, "p1")).toBe(before - (hand + 1));
  });

  it("War Room : paie autant de PV que de couleurs de l'identité de couleur des commandants", () => {
    let g = toMain(newTestGame(2));
    let room: string;
    [g, room] = put(g, "p1", real("War Room"));
    const cmd = Object.values(g.cards).find((c) => c.isCommander && c.ownerId === "p1")!;
    g.cardData[cmd.cardId] = { ...g.cardData[cmd.cardId]!, colorIdentity: ["B", "G", "U"] };
    g = mana(g, "p1", "CCC");
    const before = lifeOf(g, "p1");
    const hand = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: room, index: 0 }));
    expect(lifeOf(g, "p1")).toBe(before - 3);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
  });
});

describe("Dread Presence, Defile, Snuff Out", () => {
  it("Dread Presence : un Marais qui arrive donne le choix (pioche et perd 1 PV)", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Dread Presence"));
    let swamp: string;
    [g, swamp] = [structuredClone(g), g.players.p1!.zones.hand[0]!];
    setData(g, swamp, SWAMP());
    const hand = g.players.p1!.zones.hand.length;
    const before = lifeOf(g, "p1");
    g = act(g, "p1", { type: "playLand", cardId: swamp });
    expect(g.stack.length).toBe(1);
    g = act(g, "p1", { type: "chooseModes", cardId: g.stack[0]!, modes: [0] });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand); // -1 (terrain joué) +1 (pioche)
    expect(lifeOf(g, "p1")).toBe(before - 1);
  });

  it("Dread Presence : l'autre mode inflige 2 blessures et fait gagner 2 PV", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Dread Presence"));
    const swamp = g.players.p1!.zones.hand[0]!;
    setData(g, swamp, SWAMP());
    const before1 = lifeOf(g, "p1");
    const before2 = lifeOf(g, "p2");
    g = act(g, "p1", { type: "playLand", cardId: swamp });
    g = act(g, "p1", { type: "chooseModes", cardId: g.stack[0]!, modes: [1], ...({ targets: [{ kind: "player", id: "p2" }] } as object) });
    if (waiting(g)) g = act(g, "p1", { type: "chooseTargets", cardId: g.stack[0]!, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    expect(lifeOf(g, "p2")).toBe(before2 - 2);
    expect(lifeOf(g, "p1")).toBe(before1 + 2);
  });

  it("Dread Presence : une Forêt est un Marais avec Urborg, et déclenche aussi", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Dread Presence"));
    [g] = put(g, "p1", real("Urborg, Tomb of Yawgmoth"), 0);
    // Urborg est lui-même un Marais en arrivant : il déclenche déjà Dread Presence.
    expect(g.stack.length).toBe(1);
    g = act(g, "p1", { type: "chooseModes", cardId: g.stack[0]!, modes: [0] });
    g = resolveAll(g);
    expect(g.stack.length).toBe(0);
    const forest = g.players.p1!.zones.hand[0]!;
    setData(g, forest, fakeCard("Forest", { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0 }));
    g = act(g, "p1", { type: "playLand", cardId: forest });
    expect(g.stack.length).toBe(1);
  });

  it("Dread Presence : une Forêt seule ne déclenche rien", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Dread Presence"));
    const forest = g.players.p1!.zones.hand[0]!;
    setData(g, forest, fakeCard("Forest", { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0 }));
    g = act(g, "p1", { type: "playLand", cardId: forest });
    expect(g.stack.length).toBe(0);
  });

  it("Defile : -1/-1 pour chaque Marais qu'on contrôle", () => {
    let g = toMain(newTestGame(2));
    for (let i = 0; i < 3; i++) [g] = put(g, "p1", SWAMP(), 0);
    let bear: string;
    [g, bear] = put(g, "p2", fakeCard("Golem", { typeLine: "Creature — Golem", manaCost: "{3}", manaValue: 3, power: "3", toughness: "3" }));
    const spell = g.players.p1!.zones.hand[0]!;
    setData(g, spell, real("Defile"));
    g = mana(g, "p1", "B");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: bear }] }));
    expect(g.cards[bear]!.zone).toBe("graveyard");
  });

  it("Snuff Out : avec un Marais, 4 PV remplacent le coût de mana ; détruit une créature non noire", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", SWAMP());
    let bear: string;
    [g, bear] = put(g, "p2", BEAR());
    const spell = g.players.p1!.zones.hand[0]!;
    setData(g, spell, real("Snuff Out"));
    const before = lifeOf(g, "p1");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: bear }], alternative: true }));
    expect(g.cards[bear]!.zone).toBe("graveyard");
    expect(lifeOf(g, "p1")).toBe(before - 4);
  });

  it("Snuff Out : sans Marais, pas de coût alternatif ; une créature noire n'est pas une cible", () => {
    let g = toMain(newTestGame(2));
    let bear: string;
    [g, bear] = put(g, "p2", BEAR());
    const spell = g.players.p1!.zones.hand[0]!;
    setData(g, spell, real("Snuff Out"));
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: bear }], alternative: true })).toMatch(/Marais|Swamp|contrôler/i);
    [g] = put(g, "p1", SWAMP(), 1);
    let ghoul: string;
    [g, ghoul] = put(g, "p2", fakeCard("Goule", { typeLine: "Creature — Zombie", manaCost: "{B}", manaValue: 1, power: "1", toughness: "1", colors: ["B"] }), 0);
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: ghoul }], alternative: true })).toMatch(/invalide/i);
  });

  it("Snuff Out : refusé si l'on n'a pas assez de PV", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", SWAMP());
    const bear = put(g, "p2", BEAR());
    g = bear[0];
    const spell = g.players.p1!.zones.hand[0]!;
    setData(g, spell, real("Snuff Out"));
    g.players.p1!.life = 3;
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: bear[1] }], alternative: true })).toMatch(/points de vie/);
  });
});

void library;

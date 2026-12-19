import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { creatureStats } from "../src/combat.js";
import { currentTypeLine } from "../src/reducer.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, put, real as argentum, resolveAll, toMain } from "./argentum-helpers.js";
import deck from "./urza-delicates-oracle.json" with { type: "json" };

// Deck Urza, Lord High Artificer : les cartes délicates (Oracle exact du bulk Scryfall du 11/12).

type Oracle = { name: string; typeLine: string; oracleText: string; manaCost?: string; power?: string; toughness?: string; loyalty?: string };
function real(name: string): CardData {
  const c = (deck as Oracle[]).find((d) => d.name === name)!;
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText, ...(c.manaCost ? { manaCost: c.manaCost } : {}), ...(c.power ? { power: c.power, toughness: c.toughness } : {}), ...(c.loyalty ? { loyalty: c.loyalty } : {}) } as Partial<CardData>);
}
const pass = (g: GameState) => act(g, g.priority!.playerId, { type: "passPriority" });
const shock = () => fakeCard("Shock", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, oracleText: "Shock deals 2 damage to any target." });

describe("Deck Urza : cartes délicates", () => {
  it("les cartes sont gérées", () => {
    for (const c of deck as Oracle[]) expect(cardSupport(real(c.name)), c.name).toEqual({ level: "full", unknown: [] });
  });
});

describe("Narset's Reversal (707.10c)", () => {
  it("copie le sort, nouvelle cible au choix, puis renvoie l'original dans la main de son propriétaire", () => {
    let g = toMain(newTestGame(2));
    let bolt: string, rev: string;
    [g, bolt] = inHand(g, "p1", shock());
    [g, rev] = inHand(g, "p2", real("Narset's Reversal"));
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: bolt, targets: [{ kind: "player", id: "p2" }] });
    g = pass(g);
    g = mana(g, "p2", "UU");
    g = act(g, "p2", { type: "castSpell", cardId: rev, targets: [{ kind: "card", id: bolt }] });
    g = pass(pass(g));
    expect(g.cards[bolt]!.zone).toBe("hand");
    const copy = g.stack.find((id) => g.cards[id]!.newTargets)!;
    expect(copy).toBeTruthy();
    g = resolveAll(act(g, "p2", { type: "chooseTargets", cardId: copy, targets: [{ kind: "player", id: "p1" }] }));
    expect(g.players.p1!.life).toBe(38);
    expect(g.players.p2!.life).toBe(40);
  });
});

/** Un rituel qui crée des jetons (« Create a Treasure token. ») lancé par p1 ; rend la liste des noms des nouveaux permanents de p1. */
function create(g: GameState, text: string): [GameState, string[]] {
  let spell: string;
  [g, spell] = inHand(g, "p1", fakeCard("Créateur", { typeLine: "Sorcery", manaCost: "{1}", manaValue: 1, oracleText: text }));
  g = mana(g, "p1", "C");
  const before = new Set(g.players.p1!.zones.battlefield);
  g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
  return [g, g.players.p1!.zones.battlefield.filter((id) => !before.has(id)).map((id) => g.cardData[g.cards[id]!.cardId]!.name).sort()];
}

describe("Jetons en plus (614.1a) : Worldwalker Helm, Stridehangar Automaton", () => {
  it("Worldwalker Helm : un Trésor, et une Carte en plus", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Worldwalker Helm"));
    let made: string[];
    [g, made] = create(g, "Create a Treasure token.");
    expect(made).toEqual(["Map", "Treasure"]);
  });

  it("Worldwalker Helm : rien en plus pour un jeton qui n'est pas un artefact", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Worldwalker Helm"));
    let made: string[];
    [g, made] = create(g, "Create a 1/1 white Soldier creature token.");
    expect(made).toEqual(["Soldier"]);
  });

  it("Worldwalker Helm : seulement pour les jetons de son contrôleur", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p2", real("Worldwalker Helm"));
    let made: string[];
    [g, made] = create(g, "Create a Treasure token.");
    expect(made).toEqual(["Treasure"]);
  });

  it("Stridehangar Automaton : un Thopter 1/1 volant en plus, qui reçoit +1/+1", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Stridehangar Automaton"));
    let made: string[];
    [g, made] = create(g, "Create two Clue tokens.");
    expect(made).toEqual(["Clue", "Clue", "Thopter"]);
    const thopter = g.players.p1!.zones.battlefield.find((id) => g.cardData[g.cards[id]!.cardId]!.name === "Thopter")!;
    expect(creatureStats(g, g.cards[thopter]!)).toMatchObject({ power: 2, toughness: 2 });
  });

  it("Helm et Automaton ensemble : chacun ajoute son jeton (616.1f)", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Worldwalker Helm"));
    [g] = put(g, "p1", real("Stridehangar Automaton"), 1);
    let made: string[];
    [g, made] = create(g, "Create a Food token.");
    expect(made).toEqual(["Food", "Map", "Thopter"]);
  });

  it("Helm et Doubling Season : le joueur choisit l'ordre (616.1) ; Helm d'abord, tout est doublé", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Worldwalker Helm"));
    [g] = put(g, "p1", argentum("Doubling Season"), 1);
    let spell: string;
    [g, spell] = inHand(g, "p1", fakeCard("Créateur", { typeLine: "Sorcery", manaCost: "{1}", manaValue: 1, oracleText: "Create a Treasure token." }));
    g = mana(g, "p1", "C");
    const before = new Set(g.players.p1!.zones.battlefield);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(g.replacementChoice?.playerId).toBe("p1");
    const helmFirst = g.replacementChoice!.options.find((o) => o.id.startsWith("tokenExtra:"))!;
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: helmFirst.id }));
    const made = g.players.p1!.zones.battlefield.filter((id) => !before.has(id)).map((id) => g.cardData[g.cards[id]!.cardId]!.name).sort();
    expect(made).toEqual(["Map", "Map", "Treasure", "Treasure"]);
  });

  it("le jeton copie d'un artefact (capacité du Helm) reçoit aussi sa Carte", () => {
    let g = toMain(newTestGame(2));
    let helm: string;
    [g, helm] = put(g, "p1", real("Worldwalker Helm"));
    [g] = create(g, "Create a Treasure token.");
    const treasure = g.players.p1!.zones.battlefield.find((id) => g.cardData[g.cards[id]!.cardId]!.name === "Treasure")!;
    g = mana(g, "p1", "UC");
    const before = new Set(g.players.p1!.zones.battlefield);
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: helm, index: 0, targets: [{ kind: "card", id: treasure }] }));
    const made = g.players.p1!.zones.battlefield.filter((id) => !before.has(id)).map((id) => g.cardData[g.cards[id]!.cardId]!.name).sort();
    expect(made).toEqual(["Map", "Treasure"]);
  });
});

describe("Tezzeret the Seeker : −5", () => {
  it("les artefacts du joueur deviennent des créatures-artefacts 5/5 jusqu'à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let tez: string, rock: string, golem: string, other: string;
    [g, tez] = put(g, "p1", real("Tezzeret the Seeker"));
    g.cards[tez]!.counters.loyalty = 5;
    [g, rock] = put(g, "p1", fakeCard("Caillou", { typeLine: "Artifact", oracleText: "" }), 1);
    [g, golem] = put(g, "p1", creature("Golem", 3, 3, { typeLine: "Artifact Creature — Golem" }), 2);
    [g, other] = put(g, "p2", fakeCard("Caillou adverse", { typeLine: "Artifact", oracleText: "" }));
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: tez, index: 2 }));
    expect(g.cards[tez]!.zone).toBe("graveyard");
    expect(currentTypeLine(g, g.cards[rock]!)).toMatch(/Artifact Creature/);
    expect(creatureStats(g, g.cards[rock]!)).toMatchObject({ power: 5, toughness: 5 });
    expect(creatureStats(g, g.cards[golem]!)).toMatchObject({ power: 5, toughness: 5 });
    expect(currentTypeLine(g, g.cards[other]!)).not.toMatch(/Creature/);
    g = endTurn(g, "p1");
    expect(currentTypeLine(g, g.cards[rock]!)).not.toMatch(/Creature/);
  });
});

describe("Portal to Phyrexia : entretien", () => {
  it("met une créature d'un cimetière sur le champ de bataille sous son contrôle, Phyrexian en plus", () => {
    let g = newTestGame(2);
    let bear: string;
    [g] = put(g, "p1", real("Portal to Phyrexia"));
    [g, bear] = put(g, "p2", creature("Ours", 2, 2, { typeLine: "Creature — Bear" }));
    g = act(g, "p2", { type: "moveCard", cardId: bear, to: "graveyard", force: true });
    g = resolveAll(g);
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    expect(g.turn).toMatchObject({ activePlayerId: "p1", step: "upkeep" });
    expect(g.stack.map((id) => g.cards[id]!.ability?.sourceName)).toEqual(["Portal to Phyrexia"]);
    const trig = g.stack[0]!;
    if (g.cards[trig]!.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: trig, targets: [{ kind: "card", id: bear }] });
    g = resolveAll(g);
    expect(g.cards[bear]!.zone).toBe("battlefield");
    expect(g.cards[bear]!.controllerId).toBe("p1");
    expect(currentTypeLine(g, g.cards[bear]!)).toMatch(/Bear/);
    expect(currentTypeLine(g, g.cards[bear]!)).toMatch(/Phyrexian/);
  });
});

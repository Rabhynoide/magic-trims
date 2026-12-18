import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { currentTypeLine } from "../src/reducer-mana.js";
import { abilitiesOf } from "../src/triggers.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";

// Deck Toph, the First Metalbender : les trois cartes « délicates » (copie 707, couche 4, déclenchement supplémentaire 603.2d), texte Oracle exact.
const ORACLE: { name: string; typeLine: string; oracleText: string; manaCost: string; power?: string; toughness?: string; colors: string[] }[] = [
  { name: "Gogo, Mysterious Mime", typeLine: "Legendary Creature — Wizard", manaCost: "{3}{R}", power: "2", toughness: "2", colors: ["R"], oracleText: "At the beginning of combat on your turn, you may have Gogo become a copy of another target creature you control until end of turn, except its name is Gogo, Mysterious Mime. If you do, Gogo and that creature each get +2/+0 and gain haste until end of turn and attack this turn if able." },
  { name: "Liquimetal Torque", typeLine: "Artifact", manaCost: "{2}", colors: [], oracleText: "{T}: Add {C}.\n{T}: Target nonland permanent becomes an artifact in addition to its other types until end of turn." },
  { name: "Roaming Throne", typeLine: "Artifact Creature — Golem", manaCost: "{4}", power: "4", toughness: "4", colors: [], oracleText: "Ward {2}\nAs this creature enters, choose a creature type.\nThis creature is the chosen type in addition to its other types.\nIf a triggered ability of another creature you control of the chosen type triggers, it triggers an additional time." },
];

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
const mvOf = (cost: string) => [...cost.matchAll(/\{([^}]+)\}/g)].reduce((n, m) => n + (/^\d+$/.test(m[1]!) ? parseInt(m[1]!, 10) : 1), 0);
function real(name: string): CardData {
  const c = ORACLE.find((d) => d.name === name)!;
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost, manaValue: mvOf(c.manaCost), colors: c.colors, ...(c.power ? { power: c.power, toughness: c.toughness } : {}) });
}
const creature = (name: string, sub: string, p: number, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: `Creature — ${sub}`, power: String(p), toughness: String(p), manaCost: "{1}{G}", manaValue: 2, colors: ["G"], ...extra });

function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  g = structuredClone(g);
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function settle(g: GameState, pick?: () => { kind: "card" | "player"; id: string }[], yes = true): GameState {
  for (let i = 0; i < 60; i++) {
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      continue;
    }
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (waiting) {
      g = act(g, waiting.controllerId, { type: "chooseTargets", cardId: waiting.instanceId, targets: pick?.() ?? [] });
      continue;
    }
    const decide = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (decide) {
      g = act(g, decide.controllerId, { type: "decideOptional", cardId: decide.instanceId, accept: yes });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
const card = (id: string) => ({ kind: "card" as const, id });
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const gain = "When this creature enters, you gain 1 life.";

describe("Toph : cartes délicates gérées", () => {
  it("Gogo, Liquimetal Torque et Roaming Throne sont entièrement lues", () => {
    for (const c of ORACLE) expect(cardSupport(real(c.name)), c.name).toEqual({ level: "full", unknown: [] });
  });
});

describe("Liquimetal Torque (couche 4 : un type de carte en plus jusqu'à la fin du tour)", () => {
  it("le permanent ciblé est aussi un artefact jusqu'à la fin du tour, puis ne l'est plus", () => {
    let g = toMain(newTestGame(2));
    let torque: string, bear: string;
    [g, torque] = put(g, "p1", real("Liquimetal Torque"));
    [g, bear] = put(g, "p2", creature("Ours", "Bear", 2));
    const idx = abilitiesOf(g.cardData[g.cards[torque]!.cardId]!, 0).activated.findIndex((a) => /becomes an artifact/.test(a.text));
    expect(idx).toBeGreaterThanOrEqual(0);
    g = act(g, "p1", { type: "activateAbility", cardId: torque, index: idx, targets: [card(bear)] });
    g = settle(g);
    expect(currentTypeLine(g, g.cards[bear]!)).toMatch(/Artifact/);
    expect(currentTypeLine(g, g.cards[bear]!)).toMatch(/Creature/);
    expect(currentTypeLine(g, g.cards[bear]!)).toMatch(/Bear/);
    g = endTurn(g, "p1");
    expect(currentTypeLine(g, g.cards[bear]!)).not.toMatch(/Artifact/);
  });
  it("ne peut pas cibler un terrain", () => {
    let g = toMain(newTestGame(2));
    let torque: string, land: string;
    [g, torque] = put(g, "p1", real("Liquimetal Torque"));
    [g, land] = put(g, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" }), 0);
    const idx = abilitiesOf(g.cardData[g.cards[torque]!.cardId]!, 0).activated.findIndex((a) => /becomes an artifact/.test(a.text));
    expect(applyAction(g, { actorId: "p1", action: { type: "activateAbility", cardId: torque, index: idx, targets: [card(land)] } }).ok).toBe(false);
  });
});

describe("Roaming Throne (type choisi, 603.2d)", () => {
  function setup(type: string): [GameState, string] {
    let g = toMain(newTestGame(2));
    let throne: string;
    [g, throne] = put(g, "p1", real("Roaming Throne"));
    g = structuredClone(g);
    g.cards[throne]!.chosenType = type;
    return [g, throne];
  }
  it("est du type choisi en plus de ses autres types", () => {
    const [g, throne] = setup("Elf");
    expect(currentTypeLine(g, g.cards[throne]!)).toMatch(/Golem/);
    expect(currentTypeLine(g, g.cards[throne]!)).toMatch(/Elf/);
  });
  it("une autre créature du type choisi déclenche une fois de plus, pas les autres", () => {
    let [g] = setup("Elf");
    const life = g.players.p1!.life;
    [g] = put(g, "p1", creature("Elfe", "Elf Druid", 1, { oracleText: gain }));
    g = settle(g);
    expect(g.players.p1!.life).toBe(life + 2);
    [g] = put(g, "p1", creature("Ours", "Bear", 2, { oracleText: gain }));
    g = settle(g);
    expect(g.players.p1!.life).toBe(life + 3);
  });
  it("pas les créatures d'un adversaire", () => {
    let [g] = setup("Elf");
    [g] = put(g, "p2", creature("Elfe adverse", "Elf", 1, { oracleText: gain }));
    g = settle(g);
    expect(g.players.p2!.life).toBe(41);
  });
});

describe("Gogo, Mysterious Mime (707.9b : copie sauf le nom, jusqu'à la fin du tour)", () => {
  function setup(): [GameState, string, string] {
    let g = toMain(newTestGame(2));
    let gogo: string, rex: string;
    [g, gogo] = put(g, "p1", real("Gogo, Mysterious Mime"));
    [g, rex] = put(g, "p1", creature("Rex", "Dinosaur", 5, { oracleText: "Trample" }), 0);
    return [g, gogo, rex];
  }
  it("au début du combat, devient une copie de l'autre créature ; les deux ont +2/+0, la célérité et doivent attaquer", () => {
    let [g, gogo, rex] = setup();
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    g = settle(g, () => [card(rex)]);
    const data = g.cardData[g.cards[gogo]!.cardId]!;
    expect(data.name).toBe("Gogo, Mysterious Mime");
    expect(creatureStats(g, g.cards[gogo]!).power).toBe(7);
    expect(creatureStats(g, g.cards[rex]!).power).toBe(7);
    expect(hasKeyword(g, g.cards[gogo]!, "Trample")).toBe(true);
    expect(hasKeyword(g, g.cards[gogo]!, "Haste")).toBe(true);
    expect(hasKeyword(g, g.cards[rex]!, "Haste")).toBe(true);
    expect(hasKeyword(g, g.cards[gogo]!, "attacks each combat if able")).toBe(true);
    expect(hasKeyword(g, g.cards[rex]!, "attacks each combat if able")).toBe(true);
    // 508.1d : les deux doivent attaquer ; la déclaration sans eux est refusée.
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    expect(applyAction(g, { actorId: "p1", action: { type: "declareAttackers", attackers: [{ cardId: rex, defender: "p2" }] } }).ok).toBe(false);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: gogo, defender: "p2" }, { cardId: rex, defender: "p2" }] });
    g = endTurn(g, "p1");
    expect(creatureStats(g, g.cards[gogo]!).power).toBe(2);
    expect(creatureStats(g, g.cards[rex]!).power).toBe(5);
    expect(g.cardData[g.cards[gogo]!.cardId]!.oracleText).toMatch(/At the beginning of combat/);
  });
  it("refuser : rien ne change", () => {
    let [g, gogo, rex] = setup();
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    g = settle(g, () => [card(rex)], false);
    expect(creatureStats(g, g.cards[gogo]!).power).toBe(2);
    expect(creatureStats(g, g.cards[rex]!).power).toBe(5);
    expect(hasKeyword(g, g.cards[rex]!, "Haste")).toBe(false);
  });
});

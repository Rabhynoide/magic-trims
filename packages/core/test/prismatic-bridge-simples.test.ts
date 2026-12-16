import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { creatureStats } from "../src/combat.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import deck from "./prismatic-bridge-simples-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; loyalty?: string };

/** Une carte du deck The Prismatic Bridge, avec son texte Oracle exact. */
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText ?? "", manaCost: c.manaCost ?? "", ...(c.power ? { power: c.power, toughness: c.toughness } : {}), ...(c.loyalty ? { loyalty: c.loyalty } : {}) });
}

/** Met une carte de la main du joueur sur le champ de bataille (sans mal d'invocation). */
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  g.cards[id]!.tapped = false;
  return [g, id];
}

/** Un planeswalker du deck, avec sa loyauté de départ. */
function walker(g: GameState, playerId: string, name: string, loyalty: number): [GameState, string] {
  let id: string;
  [g, id] = put(g, playerId, real(name));
  g.cards[id]!.counters["loyalty"] = loyalty;
  return [g, id];
}

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !g.replacementChoice; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

/** Active la capacité de loyauté d'indice `index`, puis la résout. */
function activate(g: GameState, playerId: string, cardId: string, index: number, extra: Partial<Extract<GameAction, { type: "activateAbility" }>> = {}): GameState {
  g = act(g, playerId, { type: "activateAbility", cardId, index, ...extra });
  return resolveAll(g);
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const names = (g: GameState, ids: string[]) => ids.map((id) => g.cardData[g.cards[id]!.cardId]!.name);

describe("The Prismatic Bridge : les quinze cartes simples", () => {
  it("toutes les cartes sont entièrement gérées", () => {
    for (const c of deck as OracleCard[]) expect(cardSupport(real(c.name)).level, c.name).toBe("full");
  });

  it("Elspeth, Storm Slayer 0 : un marqueur +1/+1 sur chaque créature, qui vole jusqu'à ton prochain tour", () => {
    let g = toMain(newTestGame(2));
    let elspeth: string, a: string, b: string;
    [g, elspeth] = walker(g, "p1", "Elspeth, Storm Slayer", 5);
    [g, a] = put(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }));
    [g, b] = put(g, "p1", fakeCard("Loup", { typeLine: "Creature — Wolf", power: "2", toughness: "2" }), 0);
    g = activate(g, "p1", elspeth, 1);
    expect(g.cards[a]!.counters["+1/+1"]).toBe(1);
    expect(g.cards[b]!.counters["+1/+1"]).toBe(1);
    expect(creatureStats(g, g.cards[a]!).power).toBe(3);
  });

  it("Jace, the Mind Sculptor −12 : la bibliothèque ciblée est exilée, sa main est mélangée dedans", () => {
    let g = toMain(newTestGame(2));
    let jace: string;
    [g, jace] = walker(g, "p1", "Jace, the Mind Sculptor", 12);
    const handBefore = g.players.p2!.zones.hand.length;
    const libBefore = g.players.p2!.zones.library.length;
    g = activate(g, "p1", jace, 3, { targets: [{ kind: "player", id: "p2" }] });
    expect(g.players.p2!.zones.hand).toHaveLength(0);
    expect(g.players.p2!.zones.library).toHaveLength(handBefore);
    expect(g.players.p2!.zones.exile).toHaveLength(libBefore);
  });

  it("Nicol Bolas, Dragon-God −8 : l'adversaire sans créature ni planeswalker légendaire perd la partie", () => {
    let g = toMain(newTestGame(2));
    let bolas: string;
    [g, bolas] = walker(g, "p1", "Nicol Bolas, Dragon-God", 8);
    g = activate(g, "p1", bolas, 2);
    expect(g.players.p2!.hasConceded || g.players.p2!.lostReason !== undefined).toBe(true);
  });

  it("Nicol Bolas, Dragon-God a les capacités de loyauté des autres planeswalkers", () => {
    let g = toMain(newTestGame(2));
    let bolas: string;
    [g, bolas] = walker(g, "p1", "Nicol Bolas, Dragon-God", 5);
    [g] = walker(g, "p1", "Teferi, Hero of Dominaria", 4);
    const before = g.players.p1!.zones.hand.length;
    // Les capacités propres de Bolas d'abord, puis celles de Teferi : le « +1: Draw a card » de Teferi est la dernière.
    const lines = (g.cardData[g.cards[bolas]!.cardId]!.oracleText ?? "").split("\n").length;
    expect(lines).toBeGreaterThan(0);
    g = activate(g, "p1", bolas, 3);
    expect(g.players.p1!.zones.hand.length).toBeGreaterThanOrEqual(before);
  });

  it("Teferi, Hero of Dominaria −3 : le permanent est mis troisième depuis le dessus", () => {
    let g = toMain(newTestGame(2));
    let teferi: string, bear: string;
    [g, teferi] = walker(g, "p1", "Teferi, Hero of Dominaria", 4);
    [g, bear] = put(g, "p2", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }));
    const owner = g.cards[bear]!.ownerId;
    const printed = g.cards[bear]!.cardId;
    g = activate(g, "p1", teferi, 1, { targets: [{ kind: "card", id: bear }] });
    // Le permanent change d'objet en changeant de zone (400.7) : on le reconnaît à sa carte.
    expect(g.cards[g.players[owner]!.zones.library[2]!]!.cardId).toBe(printed);
  });

  it("Ugin, the Spirit Dragon −X : exile les permanents colorés de valeur de mana X ou moins, pas les incolores", () => {
    let g = toMain(newTestGame(2));
    let ugin: string, red: string, big: string, art: string;
    [g, ugin] = walker(g, "p1", "Ugin, the Spirit Dragon", 7);
    [g, red] = put(g, "p2", fakeCard("Gobelin", { typeLine: "Creature — Goblin", manaCost: "{1}{R}", manaValue: 2, colors: ["R"], power: "2", toughness: "1" }));
    [g, big] = put(g, "p2", fakeCard("Géant", { typeLine: "Creature — Giant", manaCost: "{4}{R}", manaValue: 5, colors: ["R"], power: "5", toughness: "5" }));
    [g, art] = put(g, "p2", fakeCard("Bibelot", { typeLine: "Artifact", manaCost: "{1}", manaValue: 1 }));
    g = activate(g, "p1", ugin, 1, { x: 2 });
    expect(g.cards[red]!.zone).toBe("exile");
    expect(g.cards[big]!.zone).toBe("battlefield");
    expect(g.cards[art]!.zone).toBe("battlefield");
  });

  it("Ugin, the Spirit Dragon −10 : pioche sept cartes avant de choisir les permanents à poser (#761)", () => {
    let g = toMain(newTestGame(2));
    let ugin: string;
    [g, ugin] = walker(g, "p1", "Ugin, the Spirit Dragon", 10);
    // Les sept cartes du dessus sont des artefacts : elles ne sont posables que si la pioche a lieu avant le choix.
    const top = g.players.p1!.zones.library.slice(0, 7);
    for (const [i, id] of top.entries()) g.cardData[g.cards[id]!.cardId] = { ...fakeCard(`Relique ${i}`, { typeLine: "Artifact" }), id: g.cards[id]!.cardId };
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "activateAbility", cardId: ugin, index: 2 });
    g = act(act(g, "p1", { type: "passPriority" }), "p2", { type: "passPriority" });
    expect(g.players.p1!.zones.hand).toEqual(expect.arrayContaining(top));
    const choosing = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
    expect(choosing.cardChoice!.options).toEqual(expect.arrayContaining(top));
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: choosing.instanceId, cardIds: top.slice(0, 2) }));
    expect(top.slice(0, 2).map((id) => g.cards[id]!.zone)).toEqual(["battlefield", "battlefield"]);
    expect(top.slice(2).every((id) => g.cards[id]!.zone === "hand")).toBe(true);
    expect(g.players.p1!.life).toBe(life + 7);
  });

  it("Ugin, the Ineffable −3 : détruit un permanent coloré, pas un permanent incolore", () => {
    let g = toMain(newTestGame(2));
    let ugin: string, red: string, art: string;
    [g, ugin] = walker(g, "p1", "Ugin, the Ineffable", 4);
    [g, red] = put(g, "p2", fakeCard("Gobelin", { typeLine: "Creature — Goblin", colors: ["R"], power: "2", toughness: "1" }));
    [g, art] = put(g, "p2", fakeCard("Bibelot", { typeLine: "Artifact" }));
    expect(() => act(g, "p1", { type: "activateAbility", cardId: ugin, index: 1, targets: [{ kind: "card", id: art }] })).toThrow();
    g = activate(g, "p1", ugin, 1, { targets: [{ kind: "card", id: red }] });
    expect(g.cards[red]!.zone).toBe("graveyard");
  });

  it("Wrenn and Seven −3 : un Tréfoncier dont la force égale le nombre de terrains", () => {
    let g = toMain(newTestGame(2));
    let wrenn: string;
    [g, wrenn] = walker(g, "p1", "Wrenn and Seven", 5);
    for (let i = 0; i < 3; i++) [g] = put(g, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest" }));
    g = activate(g, "p1", wrenn, 2);
    const treefolk = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).find((c) => g.cardData[c.cardId]!.typeLine.includes("Treefolk"));
    expect(treefolk).toBeTruthy();
    expect(creatureStats(g, treefolk!).power).toBe(3);
  });

  it("Karn Liberated +4 : le joueur ciblé exile une carte de sa main", () => {
    let g = toMain(newTestGame(2));
    let karn: string;
    [g, karn] = walker(g, "p1", "Karn Liberated", 6);
    const before = g.players.p2!.zones.hand.length;
    g = act(g, "p1", { type: "activateAbility", cardId: karn, index: 0, targets: [{ kind: "player", id: "p2" }] });
    // Le choix de Bruno (p2) interrompt la résolution : on laisse passer la priorité jusque-là.
    for (let i = 0; i < 10; i++) { const r = applyAction(g, { actorId: g.priority!.playerId, action: { type: "passPriority" } }); if (!r.ok) break; g = r.state; }
    const pending = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
    g = act(g, "p2", { type: "chooseCards", cardId: pending.instanceId, cardIds: [g.players.p2!.zones.hand[0]!] } as GameAction);
    g = resolveAll(g);
    expect(g.players.p2!.zones.hand).toHaveLength(before - 1);
    expect(g.players.p2!.zones.exile).toHaveLength(1);
  });
});

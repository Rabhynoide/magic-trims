import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
const ok = (g: GameState, blocks: { cardId: string; attackerId: string }[]) => applyAction(g, { actorId: "p2", action: { type: "declareBlockers", blocks } }).ok;

function put(g: GameState, playerId: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
const bear = (name: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", ...extra });
const menace = (name: string) => bear(name, { oracleText: "Menace", keywords: ["Menace"] });

/** Les attaquants de p1 attaquent p2, qui doit déclarer ses bloqueurs ; `requires` : créature de p2 → attaquants à bloquer si possible. */
function setup(attackers: CardData[], blockers: CardData[], requires: Record<number, number[]>) {
  let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
  const a: string[] = [];
  const b: string[] = [];
  for (const c of attackers) {
    let id: string;
    [g, id] = put(g, "p1", c);
    a.push(id);
  }
  for (const c of blockers) {
    let id: string;
    [g, id] = put(g, "p2", c);
    b.push(id);
  }
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: a.map((cardId) => ({ cardId, defender: "p2" })) });
  g = structuredClone(g);
  for (const [i, list] of Object.entries(requires)) g.cards[b[Number(i)]!]!.blockRequirements = list.map((j) => ({ attackerId: a[j]!, turn: g.turn.number }));
  g = act(g, "p1", { type: "nextStep", to: "main2" });
  expect(g.turn.step).toBe("declareBlockers");
  return { g, a, b };
}

describe("509.1c : respecter le maximum d'exigences de blocage", () => {
  it("une créature avec deux exigences en respecte une (n'importe laquelle)", () => {
    const { g, a, b } = setup([bear("A"), bear("B")], [bear("C")], { 0: [0, 1] });
    expect(ok(g, [])).toBe(false);
    expect(ok(g, [{ cardId: b[0]!, attackerId: a[0]! }])).toBe(true);
    expect(ok(g, [{ cardId: b[0]!, attackerId: a[1]! }])).toBe(true);
  });

  it("deux créatures qui doivent bloquer le même attaquant le bloquent toutes les deux", () => {
    const { g, a, b } = setup([bear("A")], [bear("C1"), bear("C2")], { 0: [0], 1: [0] });
    expect(ok(g, [{ cardId: b[0]!, attackerId: a[0]! }])).toBe(false);
    expect(ok(g, [{ cardId: b[0]!, attackerId: a[0]! }, { cardId: b[1]!, attackerId: a[0]! }])).toBe(true);
  });

  it("des exigences sur des attaquants différents : il faut toutes les respecter", () => {
    const { g, a, b } = setup([bear("A"), bear("B")], [bear("C1"), bear("C2")], { 0: [0], 1: [1] });
    expect(ok(g, [{ cardId: b[0]!, attackerId: a[0]! }])).toBe(false);
    expect(ok(g, [{ cardId: b[0]!, attackerId: a[1]! }, { cardId: b[1]!, attackerId: a[0]! }])).toBe(false);
    expect(ok(g, [{ cardId: b[0]!, attackerId: a[0]! }, { cardId: b[1]!, attackerId: a[1]! }])).toBe(true);
  });

  it("le maximum choisit la meilleure répartition : C1 (A ou B) et C2 (A seulement)", () => {
    const { g, a, b } = setup([bear("A"), bear("B")], [bear("C1"), bear("C2")], { 0: [0, 1], 1: [0] });
    // Deux exigences respectées au mieux : C1 → B et C2 → A, ou C1 → A et C2 → A.
    expect(ok(g, [{ cardId: b[0]!, attackerId: a[0]! }])).toBe(false);
    expect(ok(g, [{ cardId: b[0]!, attackerId: a[1]! }, { cardId: b[1]!, attackerId: a[0]! }])).toBe(true);
    expect(ok(g, [{ cardId: b[0]!, attackerId: a[0]! }, { cardId: b[1]!, attackerId: a[0]! }])).toBe(true);
  });

  it("exemple de la règle : un attaquant avec la menace, une créature qui doit bloquer et une autre sans exigence", () => {
    const { g, a, b } = setup([menace("Menaçant")], [bear("C1"), bear("C2")], { 0: [0] });
    // Les deux doivent bloquer : un seul bloqueur enfreindrait la menace, aucun enfreindrait l'exigence.
    expect(ok(g, [{ cardId: b[0]!, attackerId: a[0]! }])).toBe(false);
    expect(ok(g, [{ cardId: b[1]!, attackerId: a[0]! }])).toBe(false);
    expect(ok(g, [])).toBe(false);
    expect(ok(g, [{ cardId: b[0]!, attackerId: a[0]! }, { cardId: b[1]!, attackerId: a[0]! }])).toBe(true);
  });

  it("menace sans second bloqueur possible : l'exigence ne peut pas être respectée, ne pas bloquer est légal", () => {
    const { g, b } = setup([menace("Menaçant")], [bear("C1")], { 0: [0] });
    expect(ok(g, [])).toBe(true);
    void b;
  });
});

describe("509.3d : « becomes blocked by a creature »", () => {
  const watcher = () =>
    bear("Guetteur", { oracleText: "Whenever this creature becomes blocked by a creature, you gain 1 life.\nWhenever this creature becomes blocked, you gain 10 life." });

  it("se déclenche une fois par bloqueur, alors que « becomes blocked » une seule fois par combat", () => {
    const { g, a, b } = setup([watcher()], [bear("C1"), bear("C2")], {});
    let h = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: b[0]!, attackerId: a[0]! }, { cardId: b[1]!, attackerId: a[0]! }] });
    // Trois capacités d'Alice (deux « by a creature », une « becomes blocked ») : on garde l'ordre proposé.
    expect(h.stack).toHaveLength(3);
    h = act(h, "p1", { type: "orderTriggers", ids: h.triggerOrder![0]!.ids });
    for (let i = 0; i < 20 && h.priority && h.stack.length > 0; i++) h = act(h, h.priority.playerId, { type: "passPriority" });
    expect(h.players.p1!.life).toBe(40 + 2 + 10);
  });
});

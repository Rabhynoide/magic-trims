import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import { parsePermanentAbilities } from "../src/triggers.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

const ORACLE = (precons as unknown as { cards: Record<string, { t: string; o?: string }> }).cards;

/** Une carte des préconstruits, avec son texte Oracle exact. */
function real(name: string, power: string, toughness: string): CardData {
  const c = ORACLE[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o ?? "", power, toughness });
}

/** Met une carte de la main du joueur sur le champ de bataille. */
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

const die = (g: GameState, id: string) => resolveAll(act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard" }));
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });

const VORAPEDE = () => real("Vorapede", "5", "4");
const GLEN = () => real("Glen Elendra Archmage", "2", "2");

describe("Résurrection (undying, 702.93) et persistance (persist, 702.79)", () => {
  it("lit le mot-clé comme la capacité déclenchée de son texte de rappel", () => {
    const [undying] = parsePermanentAbilities(VORAPEDE().oracleText, "Vorapede", VORAPEDE().typeLine).triggers;
    expect(undying).toMatchObject({
      text: "Undying",
      condition: { on: "dies", self: true },
      ifNoCounters: "+1/+1",
      effects: { effects: [{ type: "returnEventCard", owner: true, tapped: false, counters: { kind: "+1/+1", count: 1 } }] },
    });
    const persist = parsePermanentAbilities(GLEN().oracleText, "Glen Elendra Archmage", GLEN().typeLine).triggers.find((t) => t.text === "Persist");
    expect(persist).toMatchObject({ ifNoCounters: "-1/-1", effects: { effects: [{ type: "returnEventCard", counters: { kind: "-1/-1", count: 1 } }] } });
    // Le texte complet (sans mot-clé) est lu de la même façon.
    const spelled = parsePermanentAbilities(
      "When Bob dies, if it had no +1/+1 counters on it, return it to the battlefield under its owner's control with a +1/+1 counter on it.",
      "Bob",
      "Creature — Human",
    );
    expect(spelled.unknown).toEqual([]);
    expect(spelled.triggers[0]).toMatchObject({ ifNoCounters: "+1/+1" });
  });

  it("les cartes des préconstruits avec résurrection ou persistance n'ont plus cette ligne en « non géré »", () => {
    const names = Object.keys(ORACLE).filter((n) => /^(?:Undying|Persist) \(/m.test(ORACLE[n]!.o ?? ""));
    expect(names.length).toBeGreaterThanOrEqual(13);
    for (const name of names) {
      const c = ORACLE[name]!;
      const { unknown } = cardSupport({ name, typeLine: c.t, oracleText: c.o ?? "" });
      expect(unknown.filter((l) => /^(?:Undying|Persist)\b/.test(l)), name).toEqual([]);
    }
    expect(cardSupport({ name: "Vorapede", typeLine: ORACLE["Vorapede"]!.t, oracleText: ORACLE["Vorapede"]!.o! }).level).toBe("full");
    expect(cardSupport({ name: "Glen Elendra Archmage", typeLine: ORACLE["Glen Elendra Archmage"]!.t, oracleText: ORACLE["Glen Elendra Archmage"]!.o! }).level).toBe("full");
  });

  it("Vorapede revient avec un marqueur +1/+1, puis meurt pour de bon", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", VORAPEDE());
    g = die(g, id);
    expect(g.cards[id]!.zone).toBe("battlefield");
    expect(g.cards[id]!.controllerId).toBe("p1");
    expect(g.cards[id]!.counters["+1/+1"]).toBe(1);
    // Elle avait un marqueur +1/+1 : la capacité ne se déclenche pas.
    g = die(g, id);
    expect(g.cards[id]!.zone).toBe("graveyard");
    expect(g.stack).toHaveLength(0);
  });

  it("revient sous le contrôle de son propriétaire", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", VORAPEDE());
    g = structuredClone(g);
    g.cards[id]!.controllerId = "p2";
    g.players.p1!.zones.battlefield = g.players.p1!.zones.battlefield.filter((x) => x !== id);
    g.players.p2!.zones.battlefield.push(id);
    g = die(g, id);
    expect(g.cards[id]!.zone).toBe("battlefield");
    expect(g.cards[id]!.controllerId).toBe("p1");
  });

  it("Glen Elendra Archmage revient avec un marqueur -1/-1, puis reste au cimetière", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", GLEN());
    g = die(g, id);
    expect(g.cards[id]!.zone).toBe("battlefield");
    expect(g.cards[id]!.counters["-1/-1"]).toBe(1);
    g = die(g, id);
    expect(g.cards[id]!.zone).toBe("graveyard");
  });

  it("un marqueur d'une autre sorte n'empêche pas la persistance", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", GLEN());
    g = structuredClone(g);
    g.cards[id]!.counters["+1/+1"] = 1;
    g = die(g, id);
    expect(g.cards[id]!.zone).toBe("battlefield");
    expect(g.cards[id]!.counters).toEqual({ "-1/-1": 1 });
  });

  it("ne ramène pas la carte si elle a quitté le cimetière avant la résolution (400.7)", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", VORAPEDE());
    g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard" });
    expect(g.stack.length).toBeGreaterThan(0);
    g = act(g, "p1", { type: "moveCard", cardId: id, to: "exile" });
    g = resolveAll(g);
    expect(g.cards[id]!.zone).toBe("exile");
  });
});

import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { act, inHand, mana, refuse, toMain } from "./argentum-helpers.js";
import { fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import deck from "./hail-caesar-oracle.json" with { type: "json" };

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string };

/** Une carte du deck Hail, Caesar, avec son texte Oracle exact (coût et force passés par `extra` : absents des préconstruits). */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...extra,
  });
}

/** Résout la pile en gardant l'ordre proposé des déclencheurs simultanés. */
function resolveAll(g: GameState): GameState {
  for (let i = 0; i < 100; i++) {
    g = keepTriggerOrder(g);
    if (!g.priority || g.stack.length === 0 || g.replacementChoice) break;
    if (g.stack.some((id) => g.cards[id]!.cardChoice || g.cards[id]!.ability?.needsTargets || g.cards[id]!.ability?.awaitingDecision)) break;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}

const named = (g: GameState, p: string, name: string) => g.players[p]!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]?.name === name);

describe("Deck Hail, Caesar : escouade (702.157)", () => {
  it("les quatre cartes à escouade sont lues entièrement", () => {
    for (const n of ["Gary Clone", "Powder Ganger", "Securitron Squadron", "Wasteland Raider", "Thrill-Kill Disciple", "Ruthless Radrat"]) {
      expect(cardSupport(real(n)).unknown, n).toEqual(cardSupport(real(n)).unknown.filter((u) => !/^Squad/.test(u)));
    }
    expect(cardSupport(real("Powder Ganger")).level).toBe("full");
    expect(cardSupport(real("Securitron Squadron")).level).toBe("full");
    expect(cardSupport(real("Wasteland Raider")).level).toBe("full");
  });

  it("Squad {3} payé deux fois : deux jetons copies en arrivant, pas de nouvelle copie pour les jetons", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p1", real("Securitron Squadron", { manaCost: "{5}{W}", manaValue: 6, power: "4", toughness: "4", colors: ["W"] }));
    g = mana(g, "p1", "WCCCCCCCCCCC");
    g = act(g, "p1", { type: "castSpell", cardId: id, kickCount: 2 });
    g = resolveAll(g);
    const squad = named(g, "p1", "Securitron Squadron");
    expect(squad.length).toBe(3);
    expect(squad.filter((s) => g.cards[s]!.isToken).length).toBe(2);
    // « Whenever a creature token you control enters, put a +1/+1 counter on it » : les deux jetons arrivent ensemble et
    // les trois Securitron Squadron voient chacun les deux arrivées (603.6a, 603.10a) : trois marqueurs par jeton.
    for (const t of squad.filter((s) => g.cards[s]!.isToken)) expect(g.cards[t]!.counters["+1/+1"]).toBe(3);
    expect(g.log.some((l) => /escouade \{3\} × 2/.test(l.message))).toBe(true);
  });

  it("Squad—{1}, Discard a card : une carte défaussée par paiement", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p1", real("Thrill-Kill Disciple", { manaCost: "{B}", manaValue: 1, power: "1", toughness: "1", colors: ["B"] }));
    const others = g.players.p1!.zones.hand.filter((h) => h !== id).slice(0, 2);
    g = mana(g, "p1", "BCC");
    expect(refuse(g, "p1", { type: "castSpell", cardId: id, kickCount: 2, squadCards: [others[0]!] })).toMatch(/Escouade/);
    g = act(g, "p1", { type: "castSpell", cardId: id, kickCount: 2, squadCards: others });
    expect(others.every((o) => g.cards[o]!.zone === "graveyard")).toBe(true);
    g = resolveAll(g);
    expect(named(g, "p1", "Thrill-Kill Disciple").length).toBe(3);
  });

  it("Squad—Exile four cards from your graveyard : quatre cartes exilées par paiement", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p1", real("Ruthless Radrat", { manaCost: "{B}{B}", manaValue: 2, power: "2", toughness: "2", colors: ["B"] }));
    g = structuredClone(g);
    const lib = g.players.p1!.zones.library.splice(0, 4);
    for (const l of lib) { g.cards[l]!.zone = "graveyard"; g.players.p1!.zones.graveyard.push(l); }
    g = mana(g, "p1", "BB");
    g = act(g, "p1", { type: "castSpell", cardId: id, kickCount: 1, squadCards: lib });
    expect(lib.every((o) => g.cards[o]!.zone === "exile")).toBe(true);
    g = resolveAll(g);
    expect(named(g, "p1", "Ruthless Radrat").length).toBe(2);
  });

  it("sans paiement d'escouade, pas de jeton (condition « if its squad cost was paid »)", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p1", real("Wasteland Raider", { manaCost: "{2}{B}{B}", manaValue: 4, power: "4", toughness: "3", colors: ["B"] }));
    g = mana(g, "p1", "BBCC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id }));
    expect(named(g, "p1", "Wasteland Raider").length).toBeLessThanOrEqual(1);
    expect(g.stack.length).toBe(0);
  });
});

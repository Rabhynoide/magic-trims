import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { drawSchemeDeck, evaluateOutcome, schemeDeckProblem } from "../src/modes.js";
import { givePoison } from "../src/reducer-degats.js";
import { landPlaysAllowed } from "../src/statics-restrictions.js";
import { characteristics } from "../src/layers.js";
import { createGame } from "../src/setup.js";
import type { CardData, GameState } from "../src/types.js";
import { applyAction } from "./preparation.js";
import { advanceUntil, endTurn, fakeCard, fakeDeck, keepAllHands } from "./helpers.js";
import schemes from "./archenemy-oracle.json" with { type: "json" };

type OracleCard = { name: string; typeLine: string; oracleText: string };

/** Une machination, avec son texte Oracle exact (Scryfall). */
function real(name: string): CardData {
  const c = (schemes as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Machination absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: "", manaValue: 0, colors: [], colorIdentity: [] });
}

/** Dix machinations « full » de plus, pour une pioche légale (904.13d). */
const FILLER = ["Roots of All Evil", "The Iron Guardian Stirs", "Delight in the Hunt", "Realms Befitting My Majesty", "Every Dream a Nightmare", "I Delight in Your Convulsions", "Know Naught but Fire", "Tooth, Claw, and Tail", "There Is No Refuge", "Make Yourself Useful"];

const NAMES = ["Alice", "Bruno", "Chloé", "David"];

/** Partie Archenemy à 4 : p1 est l'archenemy ; `top` : les machinations du dessus de sa pioche, dans l'ordre. */
function archenemyGame(top: string[]): GameState {
  const deck = [...top, ...FILLER.filter((n) => !top.includes(n))].map(real);
  const g = keepAllHands(createGame({
    id: "t",
    seed: 3,
    mode: "archenemy",
    archenemyId: "p1",
    randomTurnOrder: false,
    players: NAMES.map((name, i) => ({ id: `p${i + 1}`, name, deck: fakeDeck(name), priorityStops: [], ...(i === 0 ? { schemes: deck } : {}) })),
  }));
  const p = g.players.p1!;
  const byName = (name: string) => p.zones.schemes.find((id) => g.cardData[g.cards[id]!.cardId]!.name === name)!;
  const ordered = top.map(byName);
  p.zones.schemes = [...ordered, ...p.zones.schemes.filter((id) => !ordered.includes(id))];
  return g;
}

const schemeNames = (g: GameState, id: string) => g.players[id]!.zones.command.map((c) => g.cardData[g.cards[c]!.cardId]!.name).filter((n) => !n.startsWith("Alice") && !n.startsWith("Bruno") && !n.startsWith("Chloé") && !n.startsWith("David"));
const tokens = (g: GameState, id: string) => g.players[id]!.zones.battlefield.map((c) => g.cards[c]!).filter((c) => c.isToken);

describe("Archenemy : mise en place (904.13, option Commander)", () => {
  it("60 PV pour l'archenemy, 60 PV partagés par l'équipe adverse, l'archenemy joue en premier", () => {
    const g = archenemyGame([]);
    expect(g.turnOrder[0]).toBe("p1");
    expect(g.teams).toEqual([["p1"], ["p2", "p3", "p4"]]);
    expect(g.players.p1!.life).toBe(60);
    expect(g.players.p2!.life).toBe(60);
    expect(g.settings.sharedTeamLife).toBe(true);
  });

  it("le poison reste compté par joueur (904.13c), les points de vie sont partagés (810.9)", () => {
    let g = archenemyGame([]);
    g = structuredClone(g);
    givePoison(g, "p2", 10);
    expect(g.players.p2!.poison).toBe(10);
    expect(g.players.p3!.poison).toBe(0);
    const out = evaluateOutcome(g);
    expect(out.eliminated.p2).toBe("poison");
    expect(out.eliminated.p3).toBeUndefined();
    expect(out.winners).toBeNull();
  });

  it("refuse une pioche de moins de dix machinations ou avec un nom en double (904.13d)", () => {
    const nine = FILLER.slice(0, 9).map(real);
    expect(schemeDeckProblem(nine)).toMatch(/au moins 10/);
    expect(schemeDeckProblem([...nine, real(FILLER[0]!)])).toMatch(/en double/);
    expect(schemeDeckProblem([...nine, fakeCard("Ours", { typeLine: "Creature — Bear" })])).toMatch(/pas une carte de machination/);
    expect(schemeDeckProblem(FILLER.map(real))).toBeNull();
    expect(() => createGame({
      id: "t", seed: 1, mode: "archenemy", archenemyId: "p1", randomTurnOrder: false,
      players: NAMES.map((name, i) => ({ id: `p${i + 1}`, name, deck: fakeDeck(name), ...(i === 0 ? { schemes: nine } : {}) })),
    })).toThrow(/au moins 10/);
  });

  it("tire une pioche légale, d'abord parmi les machinations gérées", () => {
    const all = (schemes as OracleCard[]).map((c) => fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText }));
    const deck = drawSchemeDeck(all, (c) => cardSupport(c).level === "full", 20, () => 0.5);
    expect(deck).toHaveLength(20);
    expect(schemeDeckProblem(deck)).toBeNull();
    expect(deck.every((c) => cardSupport(c).level === "full")).toBe(true);
  });

  it("le joueur ne peut plus mettre une machination en marche lui-même", () => {
    const g = archenemyGame([]);
    const r = applyAction(g, { actorId: "p1", action: { type: "setSchemeInMotion" } as never });
    expect(r.ok).toBe(false);
  });
});

describe("Archenemy : machinations (904.9, 904.10, 701.32, 701.33)", () => {
  it("met en marche la machination du dessus au début de la première phase principale de l'archenemy, puis la remet dessous", () => {
    let g = archenemyGame(["Look Skyward and Despair", "Roots of All Evil"]);
    expect(cardSupport(real("Look Skyward and Despair")).level).toBe("full");
    g = advanceUntil(g, (s) => s.turn.step === "main1");
    expect(g.log.some((l) => /met en marche la machination Look Skyward and Despair/.test(l.message))).toBe(true);
    // La capacité « When you set this scheme in motion » est sur la pile ; la machination reste face visible tant qu'elle y est.
    expect(g.stack).toHaveLength(1);
    expect(schemeNames(g, "p1")).toEqual(["Look Skyward and Despair"]);
    g = advanceUntil(g, (s) => s.stack.length === 0);
    const dragon = tokens(g, "p1");
    expect(dragon).toHaveLength(1);
    expect(characteristics(g, dragon[0]!).power).toBe(5);
    // 904.10 : non « Ongoing », elle retourne face cachée sous la pioche.
    expect(schemeNames(g, "p1")).toEqual([]);
    const p = g.players.p1!;
    expect(g.cardData[g.cards[p.zones.schemes.at(-1)!]!.cardId]!.name).toBe("Look Skyward and Despair");
    expect(p.zones.schemes).toHaveLength(11);
  });

  it("aucune machination pendant le tour de l'équipe adverse", () => {
    let g = archenemyGame(["Roots of All Evil", "The Iron Guardian Stirs"]);
    g = advanceUntil(g, (s) => s.turn.step === "main1");
    g = advanceUntil(g, (s) => s.stack.length === 0);
    expect(tokens(g, "p1")).toHaveLength(5);
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p2");
    g = advanceUntil(g, (s) => s.turn.step === "main1");
    expect(g.stack).toHaveLength(0);
    expect(g.players.p1!.zones.schemes[0]).toBeDefined();
    expect(g.cardData[g.cards[g.players.p1!.zones.schemes[0]!]!.cardId]!.name).toBe("The Iron Guardian Stirs");
  });

  it("une machination « Ongoing » reste face visible, ses statiques s'appliquent, et elle est abandonnée quand sa condition arrive", () => {
    let g = archenemyGame(["The Very Soil Shall Shake", "Look Skyward and Despair"]);
    expect(cardSupport(real("The Very Soil Shall Shake")).level).toBe("full");
    g = advanceUntil(g, (s) => s.turn.step === "main1");
    expect(schemeNames(g, "p1")).toEqual(["The Very Soil Shall Shake"]);
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    expect(g.turn.activePlayerId).toBe("p1");
    // Elle reste face visible d'un tour à l'autre (904.11) ; la suivante s'ajoute.
    g = advanceUntil(g, (s) => s.turn.step === "main1");
    g = advanceUntil(g, (s) => s.stack.length === 0);
    expect(schemeNames(g, "p1")).toEqual(["The Very Soil Shall Shake"]);
    const dragon = tokens(g, "p1")[0]!;
    const st = characteristics(g, dragon);
    expect(st.power).toBe(7);
    expect(st.keywords).toContain("trample");
    // « When a creature you control dies, abandon this scheme. » (701.33)
    const r = applyAction(g, { actorId: "p1", action: { type: "moveCard", cardId: dragon.instanceId, to: "graveyard" } });
    if (!r.ok) throw new Error(r.error);
    g = advanceUntil(r.state, (s) => s.stack.length === 0 && !s.triggerOrder?.length);
    expect(g.log.some((l) => /abandonne la machination The Very Soil Shall Shake/.test(l.message))).toBe(true);
    expect(schemeNames(g, "p1")).toEqual([]);
    expect(g.cardData[g.cards[g.players.p1!.zones.schemes.at(-1)!]!.cardId]!.name).toBe("The Very Soil Shall Shake");
  });

  it("My Tendrils Run Deep : un terrain de plus par tour depuis la zone de commandement", () => {
    let g = archenemyGame(["My Tendrils Run Deep"]);
    expect(landPlaysAllowed(g, "p1")).toBe(1);
    g = advanceUntil(g, (s) => s.turn.step === "main1");
    expect(schemeNames(g, "p1")).toEqual(["My Tendrils Run Deep"]);
    expect(landPlaysAllowed(g, "p1")).toBe(2);
    expect(landPlaysAllowed(g, "p2")).toBe(1);
  });
});

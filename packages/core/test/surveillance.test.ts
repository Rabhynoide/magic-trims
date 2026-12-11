import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { chooseBotAction } from "../src/bot.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import { parseTriggerCondition } from "../src/triggers.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import oracle from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

/** Surveillance (701.25, issue #93) : Oracle exact des préconstruits. */

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée");
  return r.error;
}

const cards = (oracle as unknown as { cards: Record<string, { t: string; o?: string }> }).cards;

/** Une carte des préconstruits, avec son texte Oracle exact. */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o ?? "", manaCost: "", ...extra });
}

function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

const waiting = (g: GameState) =>
  g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || (g.cards[id]!.scry && !g.cards[id]!.scry!.done) || (g.cards[id]!.modes && !g.cards[id]!.modes!.chosen) || g.cards[id]!.cardChoice);

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    if (waiting(g)) break;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const bear = (name = "Bear") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}" });
const surveilling = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.scry && !c.scry.done);

describe("Surveillance : lecture", () => {
  it("les cartes des préconstruits dont la surveillance était le seul manque sont gérées", () => {
    for (const name of [
      "Consider",
      "Curate",
      "Otherworldly Gaze",
      "Notion Rain",
      "Pile On",
      "Sinister Sabotage",
      "Nightveil Sprite",
      "Gallifrey Council Chamber",
      "Conduit Pylons",
      "Dogged Detective",
      "Doom Whisperer",
      "Sinister Starfish",
      "Tocasia's Dig Site",
      "Umbral Collar Zealot",
      "H.E.R.B.I.E., Lovable Robot",
      "Dimir Spybug",
      "Copy Catchers",
    ]) {
      expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
    }
  });

  it("surveillance en premier ou en dernier effet ; au milieu, elle reste à faire à la main", () => {
    expect(parseSpellEffects(cards["Consider"]!.o!, "Consider").effects[0]).toEqual({ type: "scry", count: 1, surveil: true });
    expect(parseSpellEffects(cards["Price of Fame"]!.o!, "Price of Fame").effects.at(-1)).toEqual({ type: "scry", count: 2, surveil: true, after: true });
    const middle = parseSpellEffects("Destroy target creature. Surveil 2. Draw a card.", "Test");
    expect(middle.unknown).toEqual(["Surveil 2."]);
    expect(middle.effects.some((e) => e.type === "scry")).toBe(false);
  });

  it("« Whenever you surveil », et « for the first time each turn »", () => {
    expect(parseTriggerCondition("you surveil")).toEqual({ on: "surveilled", whose: "you" });
    expect(parseTriggerCondition("you surveil for the first time each turn")).toEqual({ on: "surveilled", whose: "you", first: true });
  });
});

describe("Surveillance : résolution", () => {
  it("Consider : la carte écartée va au cimetière, puis le joueur pioche", () => {
    let g = toMain(newTestGame(2));
    let consider: string;
    [g, consider] = inHand(g, "p1", real("Consider"));
    const [a, b] = g.players.p1!.zones.library;
    g = act(g, "p1", { type: "castSpell", cardId: consider, force: true } as GameAction);
    g = resolveAll(g);
    expect(g.cards[consider]!.scry).toEqual({ count: 1, surveil: true });
    expect(g.cards[a!]!.revealedTo).toContain("p1");
    expect(refuse(g, g.priority!.playerId, { type: "passPriority" })).toMatch(/regard/);
    expect(refuse(g, "p1", { type: "scry", cardId: consider, top: [a!, b!], bottom: [] })).toMatch(/Range exactement/);
    g = act(g, "p1", { type: "scry", cardId: consider, top: [], bottom: [a!] });
    expect(g.cards[a!]!.zone).toBe("graveyard");
    expect(g.players.p1!.zones.hand).toContain(b!);
    expect(g.cards[consider]!.zone).toBe("graveyard");
    expect(g.log.some((l) => /met 1 au cimetière/.test(l.message))).toBe(true);
  });

  it("Curate : les cartes gardées restent au-dessus dans l'ordre choisi", () => {
    let g = toMain(newTestGame(2));
    let curate: string;
    [g, curate] = inHand(g, "p1", real("Curate"));
    const [a, b, c] = g.players.p1!.zones.library;
    g = act(g, "p1", { type: "castSpell", cardId: curate, force: true } as GameAction);
    g = resolveAll(g);
    g = act(g, "p1", { type: "scry", cardId: curate, top: [b!, a!], bottom: [] });
    // Il pioche b (remise au-dessus), a reste sur le dessus.
    expect(g.players.p1!.zones.hand).toContain(b!);
    expect(g.players.p1!.zones.library[0]).toBe(a!);
    expect(g.players.p1!.zones.library[1]).toBe(c!);
  });

  it("Price of Fame : la créature est détruite avant la surveillance, faite à la fin de la résolution", () => {
    let g = toMain(newTestGame(2));
    let fame: string, victim: string;
    [g, victim] = put(g, "p2", bear());
    [g, fame] = inHand(g, "p1", real("Price of Fame"));
    const [a, b] = g.players.p1!.zones.library;
    g = act(g, "p1", { type: "castSpell", cardId: fame, targets: [{ kind: "card", id: victim }], force: true } as GameAction);
    g = resolveAll(g);
    expect(g.cards[victim]!.zone).toBe("graveyard");
    expect(g.cards[fame]!.zone).toBe("stack");
    expect(g.cards[fame]!.scry).toEqual({ count: 2, surveil: true, after: true });
    expect(refuse(g, g.priority!.playerId, { type: "passPriority" })).toMatch(/regard/);
    g = act(g, "p1", { type: "scry", cardId: fame, top: [b!], bottom: [a!] });
    expect(g.cards[a!]!.zone).toBe("graveyard");
    expect(g.players.p1!.zones.library[0]).toBe(b!);
    expect(g.cards[fame]!.zone).toBe("graveyard");
    // Pas de seconde destruction ni de seconde surveillance.
    expect(g.stack).toEqual([]);
  });

  it("Prismari Charm, mode « Surveil 2, then draw a card » : surveillance puis pioche", () => {
    let g = toMain(newTestGame(2));
    let charm: string;
    [g, charm] = inHand(g, "p1", real("Prismari Charm"));
    const [a, b, c] = g.players.p1!.zones.library;
    g = act(g, "p1", { type: "castSpell", cardId: charm, modes: [0], force: true } as GameAction);
    g = resolveAll(g);
    expect(g.cards[charm]!.scry).toEqual({ count: 2, surveil: true });
    g = act(g, "p1", { type: "scry", cardId: charm, top: [b!], bottom: [a!] });
    expect(g.cards[a!]!.zone).toBe("graveyard");
    expect(g.players.p1!.zones.hand).toContain(b!);
    expect(g.players.p1!.zones.library[0]).toBe(c!);
    expect(g.cards[charm]!.zone).toBe("graveyard");
  });

  it("Sinister Starfish : capacité activée « {T}: Surveil 1 », et le bot garde la carte au-dessus", () => {
    let g = toMain(newTestGame(2));
    let starfish: string;
    [g, starfish] = put(g, "p1", real("Sinister Starfish", { power: "0", toughness: "3" }));
    const [a] = g.players.p1!.zones.library;
    g = act(g, "p1", { type: "activateAbility", cardId: starfish, index: 0 });
    g = resolveAll(g);
    const look = surveilling(g)!;
    expect(look.scry).toEqual({ count: 1, surveil: true });
    const action = chooseBotAction(g, "p1");
    expect(action).toMatchObject({ type: "scry", top: [a!], bottom: [] });
    g = act(g, "p1", action!);
    expect(g.players.p1!.zones.library[0]).toBe(a!);
    expect(g.stack).toEqual([]);
  });

  it("Nightveil Sprite : sa capacité d'attaque surveille 1", () => {
    let g = toMain(newTestGame(2));
    let sprite: string;
    [g, sprite] = put(g, "p1", real("Nightveil Sprite", { power: "1", toughness: "2" }));
    const [a] = g.players.p1!.zones.library;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: sprite, defender: "p2" }] });
    g = resolveAll(g);
    const look = surveilling(g);
    expect(look?.scry).toEqual({ count: 1, surveil: true });
    g = act(g, "p1", { type: "scry", cardId: look!.instanceId, top: [], bottom: [a!] });
    expect(g.cards[a!]!.zone).toBe("graveyard");
  });
});

describe("Surveillance : « Whenever you surveil »", () => {
  it("Dimir Spybug prend un marqueur à chaque surveillance, même bibliothèque vide (701.25c : seul « surveil 0 » ne compte pas)", () => {
    let g = toMain(newTestGame(2));
    let spybug: string, starfish: string, second: string;
    [g, spybug] = put(g, "p1", real("Dimir Spybug", { power: "1", toughness: "1" }));
    [g, starfish] = put(g, "p1", real("Sinister Starfish", { power: "0", toughness: "3" }));
    [g, second] = put(g, "p1", real("Sinister Starfish", { power: "0", toughness: "3" }));
    const [a] = g.players.p1!.zones.library;
    g = act(g, "p1", { type: "activateAbility", cardId: starfish, index: 0 });
    g = resolveAll(g);
    g = act(g, "p1", { type: "scry", cardId: surveilling(g)!.instanceId, top: [a!], bottom: [] });
    g = resolveAll(g);
    expect(g.cards[spybug]!.counters["+1/+1"]).toBe(1);
    // Bibliothèque vide : la surveillance a lieu quand même.
    g = structuredClone(g);
    for (const id of [...g.players.p1!.zones.library]) g = act(g, "p1", { type: "moveCard", cardId: id, to: "exile", force: true });
    g = act(g, "p1", { type: "activateAbility", cardId: second, index: 0 });
    g = resolveAll(g);
    expect(surveilling(g)).toBeUndefined();
    expect(g.cards[spybug]!.counters["+1/+1"]).toBe(2);
  });

  it("« for the first time each turn » : seulement à la première surveillance du tour", () => {
    let g = toMain(newTestGame(2));
    let watcher: string, starfish: string, dig: string;
    [g, watcher] = put(g, "p1", fakeCard("Test Snitch", { typeLine: "Creature — Rogue", power: "1", toughness: "1", oracleText: "Whenever you surveil for the first time each turn, put a +1/+1 counter on this creature." }));
    [g, starfish] = put(g, "p1", real("Sinister Starfish", { power: "0", toughness: "3" }));
    [g, dig] = put(g, "p1", real("Sinister Starfish", { power: "0", toughness: "3" }));
    for (const source of [starfish, dig]) {
      g = act(g, "p1", { type: "activateAbility", cardId: source, index: 0 });
      g = resolveAll(g);
      const top = g.players.p1!.zones.library[0]!;
      g = act(g, "p1", { type: "scry", cardId: surveilling(g)!.instanceId, top: [top], bottom: [] });
      g = resolveAll(g);
    }
    expect(g.cards[watcher]!.counters["+1/+1"]).toBe(1);
  });
});

describe("Regard et surveillance : « Whenever you scry or surveil » et « Surveil X, where X… »", () => {
  it("lit les conditions et le texte exact des cartes", () => {
    expect(parseTriggerCondition("you scry or surveil")).toEqual({ on: "scried", whose: "you", orSurveil: true });
    expect(parseTriggerCondition("you scry")).toEqual({ on: "scried", whose: "you" });
    expect(parseSpellEffects("Surveil X, where X is the number of artifacts you control.", "Cerebral Download").effects[0]).toMatchObject({ type: "scry", surveil: true });
  });

  it("« scry or surveil » se déclenche aux deux ; « scry » seul ignore la surveillance", () => {
    const run = (text: string, source: "surveil" | "scry"): number => {
      let g = toMain(newTestGame(2));
      let watcher: string, src: string;
      [g, watcher] = put(g, "p1", fakeCard("Test Watcher", { typeLine: "Creature — Elf", power: "1", toughness: "1", oracleText: `${text}, put a +1/+1 counter on this creature.` }));
      [g, src] = put(g, "p1", source === "surveil" ? real("Sinister Starfish", { power: "0", toughness: "3" }) : fakeCard("Test Seer", { typeLine: "Artifact", oracleText: "{T}: Scry 1." }));
      g = act(g, "p1", { type: "activateAbility", cardId: src, index: 0 });
      g = resolveAll(g);
      g = act(g, "p1", { type: "scry", cardId: surveilling(g)!.instanceId, top: [g.players.p1!.zones.library[0]!], bottom: [] });
      g = resolveAll(g);
      return g.cards[watcher]!.counters["+1/+1"] ?? 0;
    };
    expect(run("Whenever you scry or surveil", "surveil")).toBe(1);
    expect(run("Whenever you scry or surveil", "scry")).toBe(1);
    expect(run("Whenever you scry", "scry")).toBe(1);
    expect(run("Whenever you scry", "surveil")).toBe(0);
  });
});

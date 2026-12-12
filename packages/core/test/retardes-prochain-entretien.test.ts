import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { fakeCard, endTurn, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";
import type { GameState } from "../src/types.js";

// « At the beginning of your next upkeep, return that card … If you do, discard cards equal to that creature's toughness. » (603.7, Oracle exact).
// Rulings de Vanish into Memory : la force juste avant l'exil, l'endurance une fois revenue (sans ses marqueurs).

const VANISH = fakeCard("Vanish into Memory", { typeLine: "Instant", manaCost: "{2}{W}{U}", colors: ["W", "U"], oracleText: "Exile target creature. You draw cards equal to that creature's power. At the beginning of your next upkeep, return that card to the battlefield under its owner's control. If you do, discard cards equal to that creature's toughness." });
const OGRE = fakeCard("Hill Ogre", { typeLine: "Creature — Ogre", manaCost: "{3}{R}", power: "3", toughness: "2", colors: ["R"], oracleText: "" });

/** Résout la pile en répondant aux questions de défausse par `pick`. */
function answer(g: GameState, pick: (g: GameState) => string): GameState {
  for (let i = 0; i < 10; i++) {
    g = resolveAll(g);
    if (!g.replacementChoice) break;
    g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: pick(g) });
  }
  return g;
}

describe("Ton prochain entretien : retour différé d'un objet", () => {
  it("Vanish into Memory est gérée", () => {
    expect(cardSupport(VANISH)).toEqual({ level: "full", unknown: [] });
  });

  it("Vanish into Memory : pioche selon la force, retour au prochain entretien du lanceur, défausse selon l'endurance", () => {
    let g = toMain(newTestGame(2));
    let ogre: string, spell: string;
    [g, ogre] = put(g, "p2", OGRE);
    g.cards[ogre]!.counters["+1/+1"] = 1;
    [g, spell] = inHand(g, "p1", VANISH);
    g = mana(g, "p1", "WUWU");
    const hand = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: ogre }] }));
    // 4/3 avec son marqueur : 4 cartes.
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1 + 4);
    expect(g.cards[ogre]!.zone).toBe("exile");
    const kept = g.players.p1!.zones.hand[0]!;
    g = endTurn(resolveAll(endTurn(g, "p1")), "p2");
    expect(g.turn.step).toBe("upkeep");
    const before = g.players.p1!.zones.hand.length;
    g = answer(g, (g) => g.replacementChoice!.options.find((o) => o.id !== kept)!.id);
    expect(g.turn.activePlayerId).toBe("p1");
    const back = g.players.p2!.zones.battlefield.find((id) => g.cardData[g.cards[id]!.cardId]?.name === "Hill Ogre");
    expect(back).toBeDefined();
    expect(g.cards[back!]!.counters["+1/+1"] ?? 0).toBe(0);
    // Endurance une fois revenue : 2 (sans le marqueur), et la carte gardée est toujours en main.
    expect(g.players.p1!.zones.hand.length).toBe(before - 2);
    expect(g.players.p1!.zones.hand).toContain(kept);
  });
});

const SERAPH = fakeCard("Breathkeeper Seraph", { typeLine: "Creature — Angel", manaCost: "{4}{W}{W}", power: "4", toughness: "4", colors: ["W"], keywords: ["Flying", "Soulbond"], oracleText: "Flying, soulbond (You may pair this creature with another unpaired creature when either enters. They remain paired for as long as you control both of them.)\nAs long as Breathkeeper Seraph is paired with another creature, each of those creatures has \"When this creature dies, you may return it to the battlefield under its owner's control at the beginning of your next upkeep.\"" });
const BONDED = fakeCard("Bonded Test", { typeLine: "Creature — Human", manaCost: "{2}{G}", power: "1", toughness: "1", colors: ["G"], oracleText: "Soulbond\nAs long as this creature is paired with another creature, each of those creatures gets +2/+2." });
const BEAR = fakeCard("Grizzly Bears", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", colors: ["G"], oracleText: "" });
const MURDER = fakeCard("Murder", { typeLine: "Instant", manaCost: "{B}", colors: ["B"], oracleText: "Destroy target creature." });

/** Résout la pile ; les capacités facultatives reçoivent `accept`, les questions leur première option. */
function drain(g: GameState, accept: boolean): GameState {
  for (let i = 0; i < 20; i++) {
    g = resolveAll(g);
    const top = g.stack.at(-1);
    if (g.replacementChoice) g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: g.replacementChoice.options[0]!.id });
    else if (top && g.cards[top]!.ability?.awaitingDecision) g = act(g, g.priority?.playerId ?? "p1", { type: "decideOptional", cardId: top, accept });
    else break;
  }
  return g;
}

function pair(g: GameState, a: string, b: string): GameState {
  g = structuredClone(g);
  g.cards[a]!.pairedWith = b;
  g.cards[b]!.pairedWith = a;
  return g;
}

describe("Âme liée : dons « each of those creatures »", () => {
  it("les cartes sont gérées", () => {
    expect(cardSupport(SERAPH)).toEqual({ level: "full", unknown: [] });
    expect(cardSupport(BONDED)).toEqual({ level: "full", unknown: [] });
  });

  it("le bonus vaut pour les deux créatures appariées, et seulement tant qu'elles le sont", () => {
    let g = toMain(newTestGame(2));
    let bonded: string, bear: string, other: string;
    [g, bonded] = put(g, "p1", BONDED);
    [g, bear] = put(g, "p1", BEAR, 1);
    [g, other] = put(g, "p1", BEAR, 2);
    expect(creatureStats(g, g.cards[bonded]!).power).toBe(1);
    g = pair(g, bonded, bear);
    expect(creatureStats(g, g.cards[bonded]!)).toMatchObject({ power: 3, toughness: 3 });
    expect(creatureStats(g, g.cards[bear]!)).toMatchObject({ power: 4, toughness: 4 });
    expect(creatureStats(g, g.cards[other]!)).toMatchObject({ power: 2, toughness: 2 });
  });

  it("Breathkeeper Seraph : la créature appariée qui meurt revient au prochain entretien de son contrôleur, s'il le veut", () => {
    let g = toMain(newTestGame(2));
    let seraph: string, bear: string, spell: string;
    // Sans la ligne « soulbond » (son déclencheur d'appariement n'est pas l'objet du test) : l'appariement est posé à la main.
    [g, seraph] = put(g, "p1", { ...SERAPH, oracleText: SERAPH.oracleText.replace(/^Flying, soulbond \([^)]*\)\n/, "Flying\n") });
    [g, bear] = put(g, "p1", BEAR, 1);
    g = pair(drain(g, false), seraph, bear);
    expect(hasKeyword(g, g.cards[seraph]!, "Flying")).toBe(true);
    [g, spell] = inHand(g, "p1", MURDER);
    g = mana(g, "p1", "B");
    g = drain(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: bear }] }), true);
    expect(g.cards[bear]!.zone).toBe("graveyard");
    g = endTurn(resolveAll(endTurn(g, "p1")), "p2");
    g = drain(g, true);
    expect(g.turn.activePlayerId).toBe("p1");
    const back = g.players.p1!.zones.battlefield.find((id) => g.cardData[g.cards[id]!.cardId]?.name === "Grizzly Bears");
    expect(back).toBeDefined();
  });
});

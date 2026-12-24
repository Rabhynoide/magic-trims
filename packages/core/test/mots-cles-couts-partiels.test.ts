// Écarts de la famille « mots-clés et coûts partiels » (#231) : mots-clés déclenchés donnés, coûts de mue, rachat sans mana.
import { describe, expect, it } from "vitest";
import { applyAction, type GameAction } from "./preparation.js";
import { creatureStats } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { CardData, CardInstanceId, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Fait de la n-ième carte de la main de p1 la carte voulue. */
function deguiser(g: GameState, n: number, name: string, extra: Partial<CardData>): [GameState, CardInstanceId] {
  const out = structuredClone(g);
  const id = out.players.p1!.zones.hand[n]!;
  out.cardData[out.cards[id]!.cardId] = { ...fakeCard(name, extra), id: out.cards[id]!.cardId };
  return [out, id];
}

const BEAR = { typeLine: "Creature — Bear", manaCost: "{G}", power: "2", toughness: "2", oracleText: "" };
const resoudre = (g: GameState) => {
  for (let i = 0; i < 20 && g.stack.length > 0; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
  return g;
};
const debut = () => act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
const mana = (g: GameState, ...colors: ("W" | "U" | "B" | "R" | "G" | "C")[]) => colors.reduce((s, m) => act(s, "p1", { type: "adjustMana", mana: m, delta: 1 }), g);

describe("Mots-clés déclenchés donnés par un effet (702)", () => {
  it("« gains persist » : la créature meurt puis revient avec un marqueur -1/-1", () => {
    let g = debut();
    let bear: string, skulk: string, kill: string;
    [g, bear] = deguiser(g, 0, "Ours", BEAR);
    [g, skulk] = deguiser(g, 1, "Don", { typeLine: "Instant", manaCost: "{G}", oracleText: "Target creature gains persist until end of turn." });
    [g, kill] = deguiser(g, 2, "Meurtre", { typeLine: "Instant", manaCost: "{B}", oracleText: "Destroy target creature." });
    g = act(g, "p1", { type: "moveCard", cardId: bear, to: "battlefield", force: true });
    g = resoudre(act(mana(g, "G"), "p1", { type: "castSpell", cardId: skulk, targets: [{ kind: "card", id: bear }] }));
    g = resoudre(act(mana(g, "B"), "p1", { type: "castSpell", cardId: kill, targets: [{ kind: "card", id: bear }] }));
    expect(g.cards[bear]!.zone).toBe("battlefield");
    expect(g.cards[bear]!.counters["-1/-1"]).toBe(1);
  });

  it("« gains prowess » : +1/+1 au sort non-créature suivant", () => {
    let g = debut();
    let bear: string, don: string, autre: string;
    [g, bear] = deguiser(g, 0, "Ours", BEAR);
    [g, don] = deguiser(g, 1, "Don", { typeLine: "Instant", manaCost: "{G}", oracleText: "Target creature gains prowess until end of turn." });
    [g, autre] = deguiser(g, 2, "Soin", { typeLine: "Instant", manaCost: "{W}", oracleText: "You gain 1 life." });
    g = act(g, "p1", { type: "moveCard", cardId: bear, to: "battlefield", force: true });
    g = resoudre(act(mana(g, "G"), "p1", { type: "castSpell", cardId: don, targets: [{ kind: "card", id: bear }] }));
    g = resoudre(act(mana(g, "W"), "p1", { type: "castSpell", cardId: autre }));
    expect(creatureStats(g, g.cards[bear]!)).toEqual({ power: 3, toughness: 3 });
  });
});

describe("Coûts de mue sans mana (702.37)", () => {
  function faceCachee(cout: string) {
    let g = debut();
    let id: string;
    [g, id] = deguiser(g, 0, "Muette", { typeLine: "Creature — Wizard", manaCost: "{U}{U}", power: "1", toughness: "1", oracleText: cout });
    g = resoudre(act(mana(g, "C", "C", "C"), "p1", { type: "castMorph", cardId: id }));
    return { g, id };
  }

  it("« Return two Islands you control » : les deux Îles reviennent en main", () => {
    let { g, id } = faceCachee("Morph—Return two Islands you control to their owner's hand.");
    const iles: string[] = [];
    for (const n of [0, 1]) {
      let ile: string;
      [g, ile] = deguiser(g, n, `Île ${n}`, { typeLine: "Basic Land — Island", manaCost: "", oracleText: "" });
      g = act(g, "p1", { type: "moveCard", cardId: ile, to: "battlefield", force: true });
      iles.push(ile);
    }
    g = act(g, "p1", { type: "turnFaceUp", cardId: id });
    expect(g.cards[id]!.faceDown).toBe(false);
    expect(iles.map((i) => g.cards[i]!.zone)).toEqual(["hand", "hand"]);
  });

  it("« Discard a Zombie card » : refuse une autre carte", () => {
    let { g, id } = faceCachee("Morph—Discard a Zombie card.");
    let ours: string;
    [g, ours] = deguiser(g, 0, "Ours", BEAR);
    expect(applyAction(g, { actorId: "p1", action: { type: "turnFaceUp", cardId: id, choice: ours } }).ok).toBe(false);
  });
});

describe("Rachat sans mana (702.27a)", () => {
  it("« Buyback—Pay 4 life » : payé, le sort revient en main", () => {
    let g = debut();
    let id: string;
    [g, id] = deguiser(g, 0, "Saignée", { typeLine: "Instant", manaCost: "{B}", oracleText: "Buyback—Pay 4 life.\nYou gain 1 life." });
    const avant = g.players.p1!.life;
    g = resoudre(act(mana(g, "B"), "p1", { type: "castSpell", cardId: id, kicked: true, extraCosts: [{}] }));
    expect(g.players.p1!.life).toBe(avant - 3);
    expect(g.cards[id]!.zone).toBe("hand");
  });
});

describe("Support", () => {
  it.each([
    ["Creature — Horror", "Assist"],
    ["Creature — Snake", "Eternalize—{3}{U}{U}, Discard a card."],
    ["Creature — Beast", "Morph—Sacrifice two Mountains."],
  ])("%s « %s » est géré", (typeLine, oracleText) => {
    expect(cardSupport({ ...fakeCard("Test", { typeLine, oracleText }) }).level).toBe("full");
  });
});

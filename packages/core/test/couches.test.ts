import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { creatureStats } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { computePT } from "../src/layers.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const bear = (name = "Bear", p = "2", t = "2") => fakeCard(name, { typeLine: "Creature — Bear", power: p, toughness: t, manaCost: "{1}{G}" });
const lord = fakeCard("Lord", { typeLine: "Creature — Elf", power: "1", toughness: "1", oracleText: "Other creatures you control get +1/+1." });
const CDA = "~'s power and toughness are each equal to the number of cards in your hand.";

describe("Couches de force et d'endurance (613.4)", () => {
  it("un nombre fixé (7b) l'emporte sur une caractéristique (7a), et les bonus (7c) puis les marqueurs (aussi 7c) s'ajoutent après", () => {
    let g = toMain(newTestGame(2));
    let crawler: string;
    [g, crawler] = put(g, "p1", fakeCard("Crawler", { typeLine: "Creature — Horror", power: "*", toughness: "*", oracleText: CDA }));
    const n = g.players.p1!.zones.hand.length;
    expect(creatureStats(g, g.cards[crawler]!)).toEqual({ power: n, toughness: n });
    g = structuredClone(g);
    g.cards[crawler]!.animated = { power: 4, toughness: 4, forever: true, timestamp: 99 };
    g.cards[crawler]!.counters["+1/+1"] = 1;
    g.cards[crawler]!.ptBoost = { power: 2, toughness: 2 };
    expect(creatureStats(g, g.cards[crawler]!)).toEqual({ power: 7, toughness: 7 });
  });

  it("face cachée : 2/2 de base, mais les marqueurs et les bonus s'appliquent encore", () => {
    let g = toMain(newTestGame(2));
    let c: string;
    [g, c] = put(g, "p1", bear("Gros", "5", "5"));
    g = structuredClone(g);
    g.cards[c]!.faceDown = true;
    g.cards[c]!.counters["+1/+1"] = 2;
    expect(creatureStats(g, g.cards[c]!)).toEqual({ power: 4, toughness: 4 });
  });

  it("un seigneur modifie la valeur fixée par un « devient 4/4 »", () => {
    let g = toMain(newTestGame(2));
    let a: string;
    [g] = put(g, "p1", lord);
    [g, a] = put(g, "p1", bear("Ours"), 0);
    g = structuredClone(g);
    g.cards[a]!.animated = { power: 4, toughness: 4, forever: true, timestamp: 1 };
    expect(creatureStats(g, g.cards[a]!)).toEqual({ power: 5, toughness: 5 });
  });

  it("l'échange (7d) vient après tous les bonus : 2/2 +3/+0 devient 2/5", () => {
    let g = toMain(newTestGame(2));
    let a: string;
    [g, a] = put(g, "p1", bear("Ours"));
    g = structuredClone(g);
    g.cards[a]!.ptBoost = { power: 3, toughness: 0 };
    g.cards[a]!.ptSwitches = 1;
    expect(creatureStats(g, g.cards[a]!)).toEqual({ power: 2, toughness: 5 });
    g.cards[a]!.ptSwitches = 2;
    expect(creatureStats(g, g.cards[a]!)).toEqual({ power: 5, toughness: 2 });
  });

  it("les effets d'une même sous-couche passent dans l'ordre des horodatages", () => {
    const g = toMain(newTestGame(2));
    const card = structuredClone(Object.values(g.cards)[0]!);
    card.counters = {};
    // computePT lit les effets ; ici seuls deux « fixer » successifs comptent (le plus récent gagne).
    card.animated = { power: 3, toughness: 3, timestamp: 5 };
    expect(computePT(g, card, { power: 1, toughness: 1 })).toEqual({ power: 3, toughness: 3 });
  });
});

describe("Échange de la force et de l'endurance", () => {
  const TWISTED = "Switch target creature's power and toughness until end of turn.\nDraw a card.";
  it("Twisted Image est lu en entier", () => {
    expect(parseSpellEffects(TWISTED, "Twisted Image").effects[0]).toMatchObject({ type: "switchPT" });
    const card = fakeCard("Twisted Image", { typeLine: "Instant", oracleText: TWISTED, manaCost: "{U}" });
    expect(cardSupport(card).level).toBe("full");
  });

  it("échange jusqu'à la fin du tour seulement", () => {
    let g = toMain(newTestGame(2));
    let a: string;
    [g, a] = put(g, "p1", bear("Mur", "1", "4"));
    g = structuredClone(g);
    const id = g.players.p1!.zones.hand[0]!;
    g.cardData[g.cards[id]!.cardId] = fakeCard("Twisted Image", { typeLine: "Instant", oracleText: TWISTED, manaCost: "{U}", id: g.cards[id]!.cardId });
    for (const m of ["U"] as const) g = act(g, "p1", { type: "adjustMana", mana: m, delta: 1 });
    g = act(g, "p1", { type: "castSpell", cardId: id, targets: [{ kind: "card", id: a }] });
    for (let i = 0; i < 10 && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
    expect(creatureStats(g, g.cards[a]!)).toEqual({ power: 4, toughness: 1 });
  });
});

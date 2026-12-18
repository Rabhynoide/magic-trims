import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";

const SWORDS = fakeCard("Swords to Plowshares", {
  typeLine: "Instant",
  manaCost: "{W}",
  oracleText: "Exile target creature. Its controller gains life equal to its power.",
});
const BEAR = fakeCard("Ours", { typeLine: "Creature — Bear", manaCost: "{1}{G}", power: "2", toughness: "2" });
const RELIC = fakeCard("Relique", { typeLine: "Artifact", manaCost: "{0}", oracleText: "" });

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function setCard(g: GameState, playerId: string, card: CardData, n: number): string {
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return id;
}
function put(g: GameState, playerId: string, card: CardData, n: number): [GameState, string] {
  g = structuredClone(g);
  const id = setCard(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "U", delta: 1 });
  return g;
}
function passAll(g: GameState): GameState {
  for (let i = 0; i < 10 && g.priority && g.stack.length > 0 && !g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision); i++) {
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });

/** p1 lance Swords to Plowshares sur `target` ; renvoie l'état avec la garde au sommet de la pile. */
function swordOn(g: GameState, target: string): [GameState, string] {
  g = structuredClone(g);
  const swords = setCard(g, "p1", SWORDS, 0);
  g = mana(g, "p1", "W");
  g = act(g, "p1", { type: "castSpell", cardId: swords, targets: [{ kind: "card", id: target }] });
  return [g, swords];
}

// Restes des issues #73 (mort / quitte le champ) et #75 (autre condition), textes Oracle exacts de Scryfall.
const SLIVER = fakeCard("Diffusion Sliver", { typeLine: "Creature — Sliver", manaCost: "{1}{U}", power: "1", toughness: "1", oracleText: "Whenever a Sliver creature you control becomes the target of a spell or ability an opponent controls, counter that spell or ability unless its controller pays {2}." });
const RIDER = fakeCard("Murderous Rider", { typeLine: "Creature — Zombie Knight", manaCost: "{1}{B}{B}", power: "2", toughness: "3", oracleText: "Lifelink\nWhen this creature dies, put it on the bottom of its owner's library." });
const SPHINX = fakeCard("Enigma Sphinx", { typeLine: "Creature — Sphinx", manaCost: "{4}{W}{U}{B}", power: "5", toughness: "4", oracleText: "Flying\nWhen this creature is put into your graveyard from the battlefield, put it into your library third from the top.\nCascade" });
const DISA = fakeCard("Disa the Restless", { typeLine: "Legendary Creature — Elemental", manaCost: "{2}{B}{G}", power: "2", toughness: "2", oracleText: "Whenever a Lhurgoyf permanent card is put into your graveyard from anywhere other than the battlefield, put it onto the battlefield." });
const REAPER = fakeCard("The Reaper, King No More", { typeLine: "Legendary Creature — Zombie", manaCost: "{2}{B}", power: "2", toughness: "2", oracleText: "Whenever a creature an opponent controls with a -1/-1 counter on it dies, you may put that card onto the battlefield under your control. Do this only once each turn." });

describe("Restes #73 / #75", () => {
  it("les cartes sont gérées", () => {
    for (const c of [SLIVER, RIDER, SPHINX, DISA, REAPER]) expect(cardSupport(c), c.name).toEqual({ level: "full", unknown: [] });
  });

  it("Diffusion Sliver : un sort adverse sur un Sliver est contré si son contrôleur ne paie pas {2}", () => {
    let g = toMain(newTestGame(2));
    let sliver: string, swords: string;
    [g, sliver] = put(g, "p2", SLIVER, 0);
    [g, swords] = swordOn(g, sliver);
    const trig = g.stack[1]!;
    expect(g.cards[trig]!.ability!.unlessPaid).toBeUndefined();
    g = passAll(g);
    expect(g.cards[trig]!.ability!.awaitingDecision).toBe(true);
    g = act(g, "p1", { type: "decideOptional", cardId: trig, accept: false });
    expect(g.stack).not.toContain(swords);
    g = passAll(g);
    expect(g.cards[sliver]!.zone).toBe("battlefield");
  });

  it("Diffusion Sliver : le sort résout si son contrôleur paie {2}", () => {
    let g = toMain(newTestGame(2));
    let sliver: string;
    [g, sliver] = put(g, "p2", SLIVER, 0);
    [g] = swordOn(g, sliver);
    const trig = g.stack[1]!;
    g = passAll(g);
    g = mana(g, "p1", "CC");
    g = act(g, "p1", { type: "decideOptional", cardId: trig, accept: true });
    g = passAll(g);
    expect(g.cards[sliver]?.zone).not.toBe("battlefield");
  });

  it("Murderous Rider : meurt, puis va sous la bibliothèque de son propriétaire", () => {
    let g = toMain(newTestGame(2));
    let rider: string;
    [g, rider] = put(g, "p2", RIDER, 0);
    const kill = setCard(g, "p1", fakeCard("Meurtre", { typeLine: "Instant", manaCost: "{B}", oracleText: "Destroy target creature." }), 0);
    g = mana(g, "p1", "B");
    g = passAll(act(g, "p1", { type: "castSpell", cardId: kill, targets: [{ kind: "card", id: rider }] }));
    const lib = g.players.p2!.zones.library;
    expect(g.cardData[g.cards[lib[lib.length - 1]!]!.cardId]!.name).toBe("Murderous Rider");
    expect(g.players.p2!.zones.graveyard.some((id) => g.cardData[g.cards[id]!.cardId]!.name.startsWith("Murderous"))).toBe(false);
  });

  it("Enigma Sphinx : meurt, puis revient troisième depuis le dessus", () => {
    let g = toMain(newTestGame(2));
    let sphinx: string;
    [g, sphinx] = put(g, "p2", SPHINX, 0);
    const kill = setCard(g, "p1", fakeCard("Meurtre", { typeLine: "Instant", manaCost: "{B}", oracleText: "Destroy target creature." }), 0);
    g = mana(g, "p1", "B");
    g = passAll(act(g, "p1", { type: "castSpell", cardId: kill, targets: [{ kind: "card", id: sphinx }] }));
    const lib = g.players.p2!.zones.library;
    expect(g.cardData[g.cards[lib[2]!]!.cardId]!.name).toBe("Enigma Sphinx");
  });
});

// Restrictions de combat, lot 2 (508.1c, 509.1b, 509.1c) : « can't block alone », « can't block creatures with power N or greater »,
// « can't be blocked as long as … », devoirs et interdictions de groupe (Grand Melee, Moat), conditions « unless / if ».
import { describe, expect, it } from "vitest";
import { applyAction } from "./preparation.js";
import type { GameAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function put(g: GameState, playerId: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
const mk = (name: string, oracle: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: oracle, keywords: [], ...extra });
const full = (name: string, oracle: string, typeLine = "Creature — Bear") => expect(cardSupport(fakeCard(name, { typeLine, power: "2", toughness: "2", oracleText: oracle })).level).toBe("full");

/** Attaquant de p1, bloqueurs de p2 ; renvoie l'erreur du blocage, ou null s'il passe. */
function tryBlocks(attacker: CardData, blockers: CardData[], setup?: (g: GameState) => GameState): string | null {
  let g = newTestGame(2);
  let a: string;
  [g, a] = put(g, "p1", attacker);
  const ids: string[] = [];
  for (const b of blockers) {
    let id: string;
    [g, id] = put(g, "p2", b);
    ids.push(id);
  }
  if (setup) g = setup(g);
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
  g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
  const r = applyAction(g, { actorId: "p2", action: { type: "declareBlockers", blocks: ids.map((cardId) => ({ cardId, attackerId: a })) } });
  return r.ok ? null : r.error;
}
function tryAttack(attackers: CardData[], p1Extra: CardData[] = [], p2: CardData[] = []): string | null {
  let g = newTestGame(2);
  const ids: string[] = [];
  for (const c of [...attackers, ...p1Extra]) {
    let id: string;
    [g, id] = put(g, "p1", c);
    ids.push(id);
  }
  for (const c of p2) [g] = put(g, "p2", c);
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  const r = applyAction(g, { actorId: "p1", action: { type: "declareAttackers", attackers: ids.slice(0, attackers.length).map((cardId) => ({ cardId, defender: "p2" })) } });
  return r.ok ? null : r.error;
}

describe("Lecture (texte Oracle exact)", () => {
  it("les lignes du lot sont lues entièrement", () => {
    full("Loyal Pegasus", "This creature can't attack or block alone.");
    full("Goblin Mutant", "Trample\nThis creature can't attack if defending player controls an untapped creature with power 3 or greater.\nThis creature can't block creatures with power 3 or greater.");
    full("Inkfathom Infiltrator", "Whenever this creature attacks, ...".replace("Whenever this creature attacks, ...", "This creature can't block and can't be blocked."));
    full("Sneaky Homunculus", "This creature can't block or be blocked by creatures with power 2 or greater.");
    full("Bouncing Beebles", "This creature can't be blocked as long as defending player controls an artifact.");
    full("Dream Prowler", "This creature can't be blocked as long as it's attacking alone.");
    full("Grand Melee", "All creatures attack each combat if able.\nAll creatures block each combat if able.", "Enchantment");
    full("Angler Turtle", "Creatures your opponents control attack each combat if able.");
    full("Moat", "Creatures without flying can't attack.", "Enchantment");
    full("Evil Eye", "Non-Eye creatures you control can't attack.");
    full("Steelclad Serpent", "This creature can't attack unless you control another artifact.");
    full("Veteran Brawlers", "This creature can't block if you control an untapped land.");
    full("Mogg Toady", "This creature can't attack unless you control more creatures than defending player.\nThis creature can't block unless you control more creatures than attacking player.");
    full("Hunted Ghoul", "This creature can't block Humans.");
    full("Yuan Shao", "Each creature you control can't be blocked by more than one creature.");
    full("Challenger Troll", "Each creature you control with power 4 or greater can't be blocked by more than one creature.");
    full("Relic Golem", "This creature can't attack or block unless an opponent has eight or more cards in their graveyard.");
  });
  it("effets du tour : pronoms, « until your next turn », imblocable sauf par…", () => {
    const m = parseSpellEffects("~ deals 2 damage to target creature. That creature can't block this turn.", "Mugging");
    expect(m.unknown).toEqual([]);
    expect(m.effects[1]).toMatchObject({ type: "pumpTarget", target: 0, keywords: ["can't block"] });
    const p = parseSpellEffects("Target creature an opponent controls can't attack or block until your next turn.", "Test");
    expect(p.effects[0]).toMatchObject({ type: "devientEnPlus", target: 0, forme: { keywords: ["can't attack", "can't block"] }, duration: "untilYourNextTurn" });
    const s = parseSpellEffects("Target creature can't block ~ this turn.", "Spin Engine");
    expect(s.effects[0]).toMatchObject({ type: "pumpTarget", keywords: ["can't block this creature"] });
    expect(parseSpellEffects("~ can't be blocked this turn except by creatures with haste.", "Gingerbrute").effects[0]).toMatchObject({ type: "pumpSelf", keywords: ["can't be blocked except by creatures with haste"] });
  });
});

describe("Blocage", () => {
  it("« can't block alone » : refusé seul, permis avec un autre bloqueur", () => {
    const pegasus = mk("Pégase", "This creature can't attack or block alone.");
    expect(tryBlocks(mk("Ours", ""), [pegasus])).toMatch(/seule/);
    expect(tryBlocks(mk("Ours", ""), [pegasus, mk("Loup", "")])).toBeNull();
  });
  it("« can't block creatures with power 3 or greater »", () => {
    const mutant = mk("Mutant", "This creature can't block creatures with power 3 or greater.");
    expect(tryBlocks(mk("Gros", "", { power: "3" }), [mutant])).not.toBeNull();
    expect(tryBlocks(mk("Petit", "", { power: "2" }), [mutant])).toBeNull();
  });
  it("« can't block Humans » : seulement ce type de créature", () => {
    const ghoul = mk("Goule", "This creature can't block Humans.");
    expect(tryBlocks(mk("Humain", "", { typeLine: "Creature — Human" }), [ghoul])).not.toBeNull();
    expect(tryBlocks(mk("Ours", ""), [ghoul])).toBeNull();
  });
  it("« can't be blocked as long as defending player controls an artifact »", () => {
    const beebles = mk("Beebles", "This creature can't be blocked as long as defending player controls an artifact.");
    expect(tryBlocks(beebles, [mk("Ours", "")])).toBeNull();
    expect(tryBlocks(beebles, [mk("Ours", "")], (g) => put(g, "p2", fakeCard("Bibelot", { typeLine: "Artifact" }))[0])).not.toBeNull();
  });
  it("« can't block unless you control more creatures than attacking player » (Mogg Toady)", () => {
    const toady = mk("Toady", "This creature can't block unless you control more creatures than attacking player.");
    expect(tryBlocks(mk("Ours", ""), [toady])).not.toBeNull();
    expect(tryBlocks(mk("Ours", ""), [toady, mk("Loup", "")])).toBeNull();
  });
  it("« can't block if you control an untapped land » (Veteran Brawlers)", () => {
    const brawler = mk("Bagarreur", "This creature can't block if you control an untapped land.");
    expect(tryBlocks(mk("Ours", ""), [brawler], (g) => put(g, "p2", fakeCard("Forêt", { typeLine: "Basic Land — Forest" }))[0])).not.toBeNull();
    expect(tryBlocks(mk("Ours", ""), [brawler])).toBeNull();
  });
  it("« Each creature you control can't be blocked by more than one creature » (Yuan Shao)", () => {
    let g = newTestGame(2);
    let a: string, b1: string, b2: string;
    [g, a] = put(g, "p1", mk("Sujet", ""));
    [g] = put(g, "p1", mk("Yuan", "Each creature you control can't be blocked by more than one creature."));
    [g, b1] = put(g, "p2", mk("Un", ""));
    [g, b2] = put(g, "p2", mk("Deux", ""));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    expect(applyAction(g, { actorId: "p2", action: { type: "declareBlockers", blocks: [{ cardId: b1, attackerId: a }, { cardId: b2, attackerId: a }] } }).ok).toBe(false);
    expect(applyAction(g, { actorId: "p2", action: { type: "declareBlockers", blocks: [{ cardId: b1, attackerId: a }] } }).ok).toBe(true);
  });
});

describe("Attaque", () => {
  it("Moat : les créatures sans vol ne peuvent pas attaquer", () => {
    const moat = fakeCard("Moat", { typeLine: "Enchantment", oracleText: "Creatures without flying can't attack." });
    expect(tryAttack([mk("Ours", "")], [moat])).not.toBeNull();
    expect(tryAttack([mk("Oiseau", "Flying", { keywords: ["Flying"] })], [moat])).toBeNull();
  });
  it("« can't attack unless you control another artifact »", () => {
    const serpent = mk("Serpent", "This creature can't attack unless you control another artifact.");
    expect(tryAttack([serpent])).not.toBeNull();
    expect(tryAttack([serpent], [fakeCard("Bibelot", { typeLine: "Artifact" })])).toBeNull();
  });
  it("« can't attack if defending player controls an untapped creature with power 3 or greater »", () => {
    const mutant = mk("Mutant", "This creature can't attack if defending player controls an untapped creature with power 3 or greater.");
    expect(tryAttack([mutant], [], [mk("Gros", "", { power: "3" })])).not.toBeNull();
    expect(tryAttack([mutant], [], [mk("Petit", "", { power: "2" })])).toBeNull();
  });
  it("« can't attack unless you control more creatures than defending player » (Mogg Toady)", () => {
    const toady = mk("Toady", "This creature can't attack unless you control more creatures than defending player.");
    expect(tryAttack([toady], [], [mk("Ours", "")])).not.toBeNull();
    expect(tryAttack([toady], [mk("Loup", ""), mk("Renard", "")], [mk("Ours", "")])).toBeNull();
  });
  it("Grand Melee : « All creatures attack each combat if able » oblige aussi les créatures des autres", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", fakeCard("Grand Melee", { typeLine: "Enchantment", oracleText: "All creatures attack each combat if able.\nAll creatures block each combat if able." }));
    [g] = put(g, "p1", mk("Ours", ""));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    expect(applyAction(g, { actorId: "p1", action: { type: "declareAttackers", attackers: [] } }).ok).toBe(false);
  });
});

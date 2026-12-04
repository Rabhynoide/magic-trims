import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";

// 614.1a : remplacements qui modifient des blessures (« it deals double / triple / that much damage plus N / minus N / half … instead »).

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return [g, id];
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
function resolveAll(g: GameState): GameState {
  for (let i = 0; i < 50 && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const real = (name: string, typeLine: string, manaCost: string, oracleText: string, colors: string[], extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine, manaCost, oracleText, colors, manaValue: 1, ...extra });
const creature = (name: string, colors: string[], power = "2", toughness = "2") => fakeCard(name, { typeLine: "Creature — Bear", power, toughness, colors });
const SHOCK = real("Shock", "Instant", "{R}", "Shock deals 2 damage to any target.", ["R"]);
const FURNACE = real("Furnace of Rath", "Enchantment", "{1}{R}{R}{R}", "If a source would deal damage to a permanent or player, it deals double that damage to that permanent or player instead.", ["R"]);
const TORBRAN = real("Torbran, Thane of Red Fell", "Legendary Creature — Dwarf Noble", "{1}{R}{R}{R}", "If a red source you control would deal damage to an opponent or a permanent an opponent controls, it deals that much damage plus 2 instead.", ["R"], { power: "2", toughness: "4" });
const LASHKNIFE = real("Lashknife Barrier", "Enchantment", "{2}{W}", "When this enchantment enters, draw a card.\nIf a source would deal damage to a creature you control, it deals that much damage minus 1 to that creature instead.", ["W"]);
const EMANCIPATION = real("Fiery Emancipation", "Enchantment", "{3}{R}{R}{R}", "If a source you control would deal damage to a permanent or player, it deals triple that damage to that permanent or player instead.", ["R"]);
const INSULT = real("Insult", "Sorcery", "{2}{R}", "Damage can't be prevented this turn. If a source you control would deal damage this turn, it deals double that damage instead.", ["R"]);
const DIVINE = real("Divine Presence", "Enchantment", "{2}{W}", "If a source would deal 4 or more damage to a permanent or player, that source deals 3 damage to that permanent or player instead.", ["W"]);
const ANTHEM = real("Anthem of Rakdos", "Enchantment", "{2}{B}{R}{R}", "Whenever a creature you control attacks, it gets +2/+0 until end of turn and this enchantment deals 1 damage to you.\nHellbent — As long as you have no cards in hand, if a source you control would deal damage to a permanent or player, it deals double that damage to that permanent or player instead.", ["B", "R"]);
const TUSKODON = real("Charging Tuskodon", "Creature — Dinosaur", "{3}{R}{R}", "Trample\nIf this creature would deal combat damage to a player, it deals double that damage to that player instead.", ["R"], { power: "4", toughness: "4" });
const GOLIATH = real("Goblin Goliath", "Creature — Goblin Mutant", "{4}{R}{R}", "When this creature enters, create a number of 1/1 red Goblin creature tokens equal to the number of opponents you have.\n{3}{R}, {T}: If a source you control would deal damage to an opponent this turn, it deals double that damage to that player instead.", ["R"], { power: "5", toughness: "4" });
const MECHANIZED = real("Mechanized Warfare", "Enchantment", "{1}{R}{R}", "If a red or artifact source you control would deal damage to an opponent or a permanent an opponent controls, it deals that much damage plus 1 instead.", ["R"]);
const GAUNTLET = real("Pyromancer's Gauntlet", "Artifact", "{5}", "If a red instant or sorcery spell you control or a red planeswalker you control would deal damage to a permanent or player, it deals that much damage plus 2 to that permanent or player instead.", []);
const CURSE = real("Curse of Bloodletting", "Enchantment — Aura Curse", "{3}{R}{R}", "Enchant player\nIf a source would deal damage to enchanted player, it deals double that damage to that player instead.", ["R"]);
const GHOSTS = real("Ghosts of the Innocent", "Creature — Spirit", "{5}{W}{W}", "If a source would deal damage to a permanent or player, it deals half that damage, rounded down, to that permanent or player instead.", ["W"], { power: "4", toughness: "5" });
const FLAIL = real("Inquisitor's Flail", "Artifact — Equipment", "{2}", "If equipped creature would deal combat damage, it deals double that damage instead.\nIf another creature would deal combat damage to equipped creature, it deals double that damage to equipped creature instead.\nEquip {2}", []);
const FLAMECALLER = real("Valley Flamecaller", "Creature — Lizard Warlock", "{2}{R}", "If a Lizard, Mouse, Otter, or Raccoon you control would deal damage to a permanent or player, it deals that much damage plus 1 instead.", ["R"], { power: "2", toughness: "3" });

/** p1 lance Shock sur la cible donnée (pendant sa phase principale) et la pile se résout. */
function shock(g: GameState, target: { kind: "card" | "player"; id: string }, n = 0): GameState {
  let id: string;
  [g, id] = inHand(g, "p1", SHOCK, n);
  g = mana(g, "p1", "R");
  g = act(g, "p1", { type: "castSpell", cardId: id, targets: [target] });
  return resolveAll(g);
}
function attack(g: GameState, attackers: string[]): GameState {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: attackers.map((cardId) => ({ cardId, defender: "p2" })) });
  return act(g, "p1", { type: "nextStep", to: "combatDamage" });
}
const life = (g: GameState, p = "p2") => g.players[p]!.life;

describe("Blessures modifiées (614.1a)", () => {
  it("les cartes sont entièrement gérées", () => {
    for (const c of [FURNACE, TORBRAN, LASHKNIFE, EMANCIPATION, INSULT, DIVINE, ANTHEM, TUSKODON, GOLIATH, MECHANIZED, GAUNTLET, CURSE, GHOSTS, FLAIL, FLAMECALLER]) {
      expect(cardSupport(c), c.name).toMatchObject({ level: "full", unknown: [] });
    }
  });

  it("Furnace of Rath double les blessures de toute source, pour un joueur comme pour un permanent", () => {
    let g = newTestGame(2);
    let bear: string;
    [g] = put(g, "p2", FURNACE);
    [g, bear] = put(g, "p2", creature("Ours", ["G"], "2", "5"));
    const before = life(g);
    g = shock(g, { kind: "player", id: "p2" });
    expect(life(g)).toBe(before - 4);
    g = shock(g, { kind: "card", id: bear });
    expect(g.cards[bear]!.damage).toBe(4);
  });

  it("Torbran : +2 seulement pour une source rouge du contrôleur vers un adversaire", () => {
    let g = newTestGame(2);
    let red: string, green: string;
    [g] = put(g, "p1", TORBRAN);
    [g, red] = put(g, "p1", creature("Ours rouge", ["R"]), 1);
    [g, green] = put(g, "p1", creature("Ours vert", ["G"]), 2);
    const before = life(g);
    g = attack(g, [red, green]);
    expect(life(g)).toBe(before - (2 + 2) - 2);
  });

  it("Lashknife Barrier : une blessure de moins sur les créatures de son contrôleur, pas sur le joueur", () => {
    let g = newTestGame(2);
    let bear: string;
    [g] = put(g, "p2", LASHKNIFE);
    [g, bear] = put(g, "p2", creature("Ours", ["G"], "2", "3"));
    g = shock(g, { kind: "card", id: bear });
    expect(g.cards[bear]!.damage).toBe(1);
    const before = life(g);
    g = shock(g, { kind: "player", id: "p2" });
    expect(life(g)).toBe(before - 2);
  });

  it("Fiery Emancipation triple, Ghosts of the Innocent divise par deux (arrondi à l'inférieur)", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", EMANCIPATION);
    let before = life(g);
    g = shock(g, { kind: "player", id: "p2" });
    expect(life(g)).toBe(before - 6);
    let g2 = newTestGame(2);
    [g2] = put(g2, "p2", GHOSTS);
    before = life(g2);
    g2 = shock(g2, { kind: "player", id: "p2" });
    expect(life(g2)).toBe(before - 1);
  });

  it("Divine Presence : 4 blessures ou plus deviennent 3, moins ne change rien", () => {
    let g = newTestGame(2);
    let big: string;
    [g] = put(g, "p2", DIVINE);
    [g, big] = put(g, "p1", creature("Géant", ["R"], "5", "5"));
    const before = life(g);
    g = shock(g, { kind: "player", id: "p2" });
    expect(life(g)).toBe(before - 2);
    g = attack(g, [big]);
    expect(life(g)).toBe(before - 2 - 3);
  });

  it("Insult : les sources du lanceur infligent le double jusqu'à la fin du tour seulement", () => {
    let g = newTestGame(2);
    let id: string;
    if (g.turn.step !== "main1") g = act(g, "p1", { type: "nextStep", to: "main1" });
    [g, id] = inHand(g, "p1", INSULT);
    g = mana(g, "p1", "RRR");
    g = act(g, "p1", { type: "castSpell", cardId: id, targets: [] });
    g = resolveAll(g);
    let before = life(g);
    g = shock(g, { kind: "player", id: "p2" });
    expect(life(g)).toBe(before - 4);
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    before = life(g);
    g = shock(g, { kind: "player", id: "p2" });
    expect(life(g)).toBe(before - 2);
  });

  it("Anthem of Rakdos : le double seulement sans carte en main (hellbent)", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", ANTHEM);
    let before = life(g);
    g = shock(g, { kind: "player", id: "p2" });
    expect(life(g)).toBe(before - 2);
    // Vide la main de p1 sauf un Shock, lancé ensuite : la main est vide quand les blessures sont infligées.
    for (const cid of g.players.p1!.zones.hand.slice(1)) g = act(g, "p1", { type: "moveCard", cardId: cid, to: "graveyard", force: true });
    before = life(g);
    g = shock(g, { kind: "player", id: "p2" });
    expect(life(g)).toBe(before - 4);
  });

  it("Charging Tuskodon : double seulement ses propres blessures de combat à un joueur", () => {
    let g = newTestGame(2);
    let tusk: string, bear: string;
    [g, tusk] = put(g, "p1", TUSKODON);
    [g, bear] = put(g, "p1", creature("Ours", ["G"]), 1);
    const before = life(g);
    g = attack(g, [tusk, bear]);
    expect(life(g)).toBe(before - 8 - 2);
  });

  it("Pyromancer's Gauntlet : +2 pour un éphémère rouge, rien pour une créature rouge", () => {
    let g = newTestGame(2);
    let red: string;
    [g] = put(g, "p1", GAUNTLET);
    [g, red] = put(g, "p1", creature("Ours rouge", ["R"]), 1);
    const before = life(g);
    g = shock(g, { kind: "player", id: "p2" });
    expect(life(g)).toBe(before - 4);
    g = attack(g, [red]);
    expect(life(g)).toBe(before - 4 - 2);
  });

  it("Curse of Bloodletting : double seulement les blessures infligées au joueur enchanté", () => {
    let g = newTestGame(3);
    let curse: string;
    [g, curse] = put(g, "p1", CURSE);
    g.cards[curse]!.attachedPlayer = "p2";
    const b2 = life(g, "p2");
    const b3 = life(g, "p3");
    g = shock(g, { kind: "player", id: "p2" });
    g = shock(g, { kind: "player", id: "p3" });
    expect(life(g, "p2")).toBe(b2 - 4);
    expect(life(g, "p3")).toBe(b3 - 2);
  });
});

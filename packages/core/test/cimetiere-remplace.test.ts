import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";

// 614.1a / 614.6 : remplacements d'une mise au cimetière (« would die / would be put into a graveyard … instead ») et sorts lancés depuis
// le cimetière pendant la résolution (608.2g) puis exilés.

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
function toGraveyard(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard", force: true });
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
function resolveAll(g: GameState): GameState {
  for (let i = 0; i < 50 && g.priority && g.stack.length > 0 && !g.pendingCast; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const toMain = (g: GameState) => (g.turn.step === "main1" ? g : act(g, "p1", { type: "nextStep", to: "main1" }));
const real = (name: string, typeLine: string, manaCost: string, oracleText: string, colors: string[], extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine, manaCost, oracleText, colors, manaValue: 1, ...extra });
const creature = (name: string, power = "2", toughness = "2") => fakeCard(name, { typeLine: "Creature — Bear", power, toughness, colors: ["G"] });
const zoneOf = (g: GameState, id: string) => g.cards[id]?.zone;

const SHOCK = real("Shock", "Instant", "{R}", "Shock deals 2 damage to any target.", ["R"]);
const GEARHULK = real("Torrential Gearhulk", "Artifact Creature — Construct", "{4}{U}{U}", "Flash\nWhen this creature enters, you may cast target instant card from your graveyard without paying its mana cost. If that spell would be put into your graveyard, exile it instead.", ["U"], { power: "5", toughness: "6" });
const DWELLERS = real("Goblin Dark-Dwellers", "Creature — Goblin", "{3}{R}{R}", "Menace\nWhen this creature enters, you may cast target instant or sorcery card with mana value 3 or less from your graveyard without paying its mana cost. If that spell would be put into your graveyard, exile it instead.", ["R"], { power: "4", toughness: "4" });
// Même effet que les déclencheurs ci-dessus, porté par un sort (Memory Plunder, sans la restriction d'adversaire).
const RECALL = real("Rappel", "Instant", "{U}", "You may cast target instant card from your graveyard without paying its mana cost. If that spell would be put into your graveyard, exile it instead.", ["U"]);
const REST = real("Rest in Peace", "Enchantment", "{1}{W}", "When this enchantment enters, exile all graveyards.\nIf a card or token would be put into a graveyard from anywhere, exile it instead.", ["W"]);
const VREN = real("Vren, the Relentless", "Legendary Creature — Rat Rogue", "{2}{U}{B}", "Ward {2}\nIf a creature an opponent controls would die, exile it instead.\nAt the beginning of each end step, create X 1/1 black Rat creature tokens with \"This token can't block,\" where X is the number of creatures that were exiled under your opponents' control this turn.", ["U", "B"], { power: "3", toughness: "4" });
const COLOSSUS = real("Darksteel Colossus", "Artifact Creature — Golem", "{11}", "Trample, indestructible\nIf Darksteel Colossus would be put into a graveyard from anywhere, reveal Darksteel Colossus and shuffle it into its owner's library instead.", [], { power: "11", toughness: "11" });
const ANGER = real("Anger of the Gods", "Sorcery", "{1}{R}{R}", "Anger of the Gods deals 3 damage to each creature. If a creature dealt damage this way would die this turn, exile it instead.", ["R"]);
const ECLIPSE = real("Malicious Eclipse", "Sorcery", "{1}{B}", "All creatures get -2/-2 until end of turn. If a creature an opponent controls would die this turn, exile it instead.", ["B"]);
const KUMANO = real("Kumano, Master Yamabushi", "Legendary Creature — Human Monk", "{3}{R}{R}", "{1}{R}: Kumano deals 1 damage to any target.\nIf a creature dealt damage by Kumano this turn would die, exile it instead.", ["R"], { power: "4", toughness: "4" });
const SKAAB = real("Possessed Skaab", "Creature — Zombie", "{3}{U}{B}", "When this creature enters, return target instant, sorcery, or creature card from your graveyard to your hand.\nIf this creature would die, exile it instead.", ["U", "B"], { power: "3", toughness: "2" });
const GRAVEBANE = real("Gravebane Zombie", "Creature — Zombie", "{3}{B}", "If this creature would die, put it on top of its owner's library instead.", ["B"], { power: "3", toughness: "2" });
const NEXUS = real("Nexus of Fate", "Instant", "{5}{U}{U}", "Take an extra turn after this one.\nIf Nexus of Fate would be put into a graveyard from anywhere, reveal Nexus of Fate and shuffle it into its owner's library instead.", ["U"]);
const DRYAD = real("Dryad Militant", "Creature — Dryad Soldier", "{G/W}", "If an instant or sorcery card would be put into a graveyard from anywhere, exile it instead.", ["G", "W"], { power: "2", toughness: "1" });

/** p1 lance Shock sur la cible (pendant sa phase principale) et la pile se résout. */
function shock(g: GameState, target: { kind: "card" | "player"; id: string }, n = 0): GameState {
  let id: string;
  [g, id] = inHand(g, "p1", SHOCK, n);
  g = mana(g, "p1", "R");
  g = act(g, "p1", { type: "castSpell", cardId: id, targets: [target] });
  return resolveAll(g);
}

describe("Remplacements d'une mise au cimetière (614.1a, 614.6)", () => {
  it("les cartes sont entièrement gérées", () => {
    for (const c of [GEARHULK, DWELLERS, REST, VREN, COLOSSUS, ANGER, ECLIPSE, KUMANO, SKAAB, GRAVEBANE, NEXUS, DRYAD]) {
      expect(cardSupport(c), c.name).toMatchObject({ level: "full", unknown: [] });
    }
  });

  it("lancer depuis le cimetière pendant la résolution, sans payer : le sort est exilé ensuite", () => {
    let g = toMain(newTestGame(2));
    let shockId: string, recall: string;
    [g, shockId] = toGraveyard(g, "p1", SHOCK);
    [g, recall] = inHand(g, "p1", RECALL, 1);
    g = mana(g, "p1", "U");
    const before = g.players.p2!.life;
    g = act(g, "p1", { type: "castSpell", cardId: recall, targets: [{ kind: "card", id: shockId }] });
    g = resolveAll(g);
    expect(g.pendingCast?.cardId).toBe(shockId);
    g = act(g, "p1", { type: "castSpell", cardId: shockId, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(before - 2);
    expect(zoneOf(g, shockId)).toBe("exile");
  });

  it("refuser de lancer laisse la carte au cimetière", () => {
    let g = toMain(newTestGame(2));
    let shockId: string, recall: string;
    [g, shockId] = toGraveyard(g, "p1", SHOCK);
    [g, recall] = inHand(g, "p1", RECALL, 1);
    g = mana(g, "p1", "U");
    g = act(g, "p1", { type: "castSpell", cardId: recall, targets: [{ kind: "card", id: shockId }] });
    g = resolveAll(g);
    g = act(g, "p1", { type: "declineCast", cardId: shockId });
    expect(zoneOf(g, shockId)).toBe("graveyard");
  });

  it("Vren : seules les créatures adverses qui meurent sont exilées", () => {
    let g = toMain(newTestGame(2));
    let foe: string, mine: string;
    [g] = put(g, "p1", VREN);
    [g, foe] = put(g, "p2", creature("Ours adverse"));
    [g, mine] = put(g, "p1", creature("Ours allié"), 1);
    g = shock(g, { kind: "card", id: foe }, 2);
    g = shock(g, { kind: "card", id: mine }, 2);
    expect(zoneOf(g, foe)).toBe("exile");
    expect(zoneOf(g, mine)).toBe("graveyard");
  });

  it("Rest in Peace : une carte défaussée ou mise au cimetière de n'importe où est exilée", () => {
    let g = toMain(newTestGame(2));
    let card: string;
    [g] = put(g, "p1", REST);
    [g, card] = toGraveyard(g, "p2", creature("Ours"));
    expect(zoneOf(g, card)).toBe("exile");
  });

  it("Dryad Militant : seulement les cartes d'éphémère et de rituel", () => {
    let g = toMain(newTestGame(2));
    let bear: string;
    [g] = put(g, "p1", DRYAD);
    g = shock(g, { kind: "player", id: "p2" }, 1);
    expect(g.players.p1!.zones.exile.some((id) => g.cardData[g.cards[id]!.cardId]?.name === "Shock")).toBe(true);
    [g, bear] = toGraveyard(g, "p1", creature("Ours"), 1);
    expect(zoneOf(g, bear)).toBe("graveyard");
  });

  it("Darksteel Colossus : mélangé dans la bibliothèque de son propriétaire, de n'importe quelle zone", () => {
    let g = toMain(newTestGame(2));
    const size = g.players.p1!.zones.library.length;
    [g] = toGraveyard(g, "p1", COLOSSUS);
    expect(g.players.p1!.zones.graveyard.length).toBe(0);
    expect(g.players.p1!.zones.library.length).toBe(size + 1);
  });

  it("Gravebane Zombie : sur la bibliothèque à la place de mourir ; passe avant Rest in Peace (616.1a)", () => {
    let g = toMain(newTestGame(2));
    let zombie: string;
    [g] = put(g, "p2", REST);
    [g, zombie] = put(g, "p1", GRAVEBANE);
    g = shock(g, { kind: "card", id: zombie }, 1);
    const top = g.players.p1!.zones.library[0]!;
    expect(g.cardData[g.cards[top]!.cardId]?.name).toBe("Gravebane Zombie");
  });

  it("Possessed Skaab : exilé à la place de mourir", () => {
    let g = toMain(newTestGame(2));
    let skaab: string;
    [g, skaab] = put(g, "p2", SKAAB);
    g = shock(g, { kind: "card", id: skaab });
    expect(zoneOf(g, skaab)).toBe("exile");
  });

  it("Anger of the Gods : les créatures tuées par ses blessures sont exilées", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, anger: string;
    [g, a] = put(g, "p2", creature("Ours"));
    [g, b] = put(g, "p1", creature("Ours allié"), 1);
    [g, anger] = inHand(g, "p1", ANGER, 1);
    g = mana(g, "p1", "RRR");
    g = act(g, "p1", { type: "castSpell", cardId: anger, targets: [] });
    g = resolveAll(g);
    expect(zoneOf(g, a)).toBe("exile");
    expect(zoneOf(g, b)).toBe("exile");
  });

  it("Malicious Eclipse : les créatures adverses qui meurent ce tour sont exilées, plus au tour suivant", () => {
    let g = toMain(newTestGame(2));
    let foe: string, eclipse: string, later: string;
    [g, foe] = put(g, "p2", creature("Ours"));
    [g, eclipse] = inHand(g, "p1", ECLIPSE);
    g = mana(g, "p1", "BB");
    g = act(g, "p1", { type: "castSpell", cardId: eclipse, targets: [] });
    g = resolveAll(g);
    expect(zoneOf(g, foe)).toBe("exile");
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = toMain(g);
    [g, later] = put(g, "p2", creature("Ours tardif"));
    g = shock(g, { kind: "card", id: later });
    expect(zoneOf(g, later)).toBe("graveyard");
  });

  it("Kumano : une créature qu'il a blessée ce tour est exilée en mourant", () => {
    let g = toMain(newTestGame(2));
    let kumano: string, foe: string;
    [g, kumano] = put(g, "p1", KUMANO);
    [g, foe] = put(g, "p2", creature("Petit", "1", "1"));
    g = mana(g, "p1", "RR");
    g = act(g, "p1", { type: "activateAbility", cardId: kumano, index: 0, targets: [{ kind: "card", id: foe }] });
    g = resolveAll(g);
    expect(zoneOf(g, foe)).toBe("exile");
  });
});

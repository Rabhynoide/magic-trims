import { describe, expect, it } from "vitest";
import { applyAction, type GameAction } from "./preparation.js";
import type { ManaType } from "../src/mana.js";
import type { Target } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

// 120.3, 702.2b, 702.15b : le contact mortel et le lien de vie valent pour toutes les blessures de la source, pas seulement au combat.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function inHand(g: GameState, playerId: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return [g, id];
}
function put(g: GameState, playerId: string, card: CardData): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function resolveAll(g: GameState): GameState {
  for (let i = 0; i < 50 && g.priority && g.stack.length > 0 && !g.pendingCast; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
function cast(g: GameState, card: CardData, pool: string, targets: Target[]): GameState {
  let id: string;
  [g, id] = inHand(g, "p1", card);
  for (const m of pool) g = act(g, "p1", { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return resolveAll(act(g, "p1", { type: "castSpell", cardId: id, targets }));
}
const debut = () => act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
const creature = (name: string, oracleText: string, power = "1", toughness = "1") => fakeCard(name, { typeLine: "Creature — Wizard", oracleText, power, toughness, colors: ["U"] });
const tireur = (motsCles: string) => creature("Tireur", `${motsCles}${motsCles ? "\n" : ""}{T}: Tireur deals 1 damage to any target.`);
const sort = (name: string, oracleText: string) => fakeCard(name, { typeLine: "Instant", manaCost: "{R}", manaValue: 1, oracleText, colors: ["R"] });
const vie = (g: GameState, p: string) => g.players[p]!.life;
const joueur = (id: string): Target => ({ kind: "player", id });
const carte = (id: string): Target => ({ kind: "card", id });
const tirer = (g: GameState, id: string, t: Target) => act(g, "p1", { type: "activateAbility", cardId: id, index: 0, targets: [t] });

describe("Lien de vie et contact mortel hors combat (702.15b, 702.2b)", () => {
  it("une capacité activée fait gagner les points de vie, contre un joueur ou une créature", () => {
    let [g, id] = put(debut(), "p1", tireur("Lifelink"));
    const [p1, p2] = [vie(g, "p1"), vie(g, "p2")];
    const surJoueur = resolveAll(tirer(g, id, joueur("p2")));
    expect([vie(surJoueur, "p1"), vie(surJoueur, "p2")]).toEqual([p1 + 1, p2 - 1]);
    let ours: string;
    [g, ours] = put(g, "p2", creature("Ours", "", "2", "2"));
    g = resolveAll(tirer(g, id, carte(ours)));
    expect(vie(g, "p1")).toBe(p1 + 1);
    expect(g.cards[ours]!.damage).toBe(1);
  });

  it("sans lien de vie, aucun gain", () => {
    const [g, id] = put(debut(), "p1", tireur(""));
    expect(vie(resolveAll(tirer(g, id, joueur("p2"))), "p1")).toBe(vie(g, "p1"));
  });

  it("702.15c : la source partie avant la résolution garde son lien de vie", () => {
    let [g, id] = put(debut(), "p1", tireur("Lifelink"));
    const avant = vie(g, "p1");
    g = tirer(g, id, joueur("p2"));
    g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
    expect(vie(resolveAll(g), "p1")).toBe(avant + 1);
  });

  it("702.2b : le contact mortel d'une capacité activée détruit la créature", () => {
    let [g, id] = put(debut(), "p1", tireur("Deathtouch"));
    let geant: string;
    [g, geant] = put(g, "p2", creature("Géant", "", "5", "5"));
    g = resolveAll(tirer(g, id, carte(geant)));
    expect(g.cards[geant]!.zone).toBe("graveyard");
  });

  it("702.2e : le contact mortel vaut encore si la source est partie", () => {
    let [g, id] = put(debut(), "p1", tireur("Deathtouch"));
    let geant: string;
    [g, geant] = put(g, "p2", creature("Géant", "", "5", "5"));
    g = tirer(g, id, carte(geant));
    g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
    expect(resolveAll(g).cards[geant]!.zone).toBe("graveyard");
  });

  it("plusieurs créatures blessées à la fois : un seul gain (119.9)", () => {
    let [g, id] = put(debut(), "p1", creature("Volcan", "Lifelink\n{T}: Volcan deals 1 damage to each creature.", "1", "4"));
    [g] = put(g, "p1", fakeCard("Pridemate", { typeLine: "Creature — Cat", power: "2", toughness: "9", oracleText: "Whenever you gain life, put a +1/+1 counter on this creature." }));
    const chat = g.players["p1"]!.zones.battlefield.at(-1)!;
    [g] = put(g, "p2", creature("Ours", "", "2", "2"));
    const avant = vie(g, "p1");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: id, index: 0, targets: [] }));
    expect(vie(g, "p1")).toBe(avant + 3);
    expect(g.cards[chat]!.counters["+1/+1"]).toBe(1);
  });

  it("combat singulier : le gain n'est pas compté deux fois", () => {
    let [g, moi] = put(debut(), "p1", creature("Vampire", "Lifelink", "3", "5"));
    let ours: string;
    [g, ours] = put(g, "p2", creature("Ours", "", "2", "4"));
    const avant = vie(g, "p1");
    g = cast(g, sort("Bagarre", "Target creature you control fights target creature you don't control."), "R", [carte(moi), carte(ours)]);
    expect(g.cards[ours]!.damage).toBe(3);
    expect(vie(g, "p1")).toBe(avant + 3);
  });

  it("702.15d : un sort qui a le lien de vie en fait gagner ; celui qui le donne à une créature, non", () => {
    const g = debut();
    expect(vie(cast(g, sort("Drain", "Lifelink\nDrain deals 2 damage to any target."), "R", [joueur("p2")]), "p1")).toBe(vie(g, "p1") + 2);
    const cite = { ...sort("Trait", "Trait deals 2 damage to any target."), keywords: ["Lifelink"] };
    expect(vie(cast(g, cite, "R", [joueur("p2")]), "p1")).toBe(vie(g, "p1"));
  });
});

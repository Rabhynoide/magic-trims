import { describe, expect, it } from "vitest";
import { applyAction } from "./preparation.js";
import type { GameAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function put(g: GameState, playerId: string, card: CardData, to: "hand" | "battlefield"): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  if (to === "battlefield") {
    g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
    g = structuredClone(g);
    g.cards[id]!.summoningSick = false;
  }
  return [g, id];
}

const tower = fakeCard("Prismatic Vista", { typeLine: "Land", oracleText: "{T}: Add {W} or {U}.", manaCost: "" });
const engineer = fakeCard("Vedalken Engineer", {
  typeLine: "Creature — Vedalken Artificer",
  oracleText: "{T}: Add two mana of any one color. Spend this mana only to cast artifact spells or activate abilities of artifacts.",
  manaCost: "{4}{U}",
});
const myr = fakeCard("Silver Myr", { typeLine: "Artifact Creature — Myr", oracleText: "{T}: Add {U}.", manaCost: "{2}" });

describe("Paiement automatique : pas de mana gaspillé", () => {
  it("une source qui paie seule le coût passe avant un terrain qui en laisserait une partie perdue", () => {
    let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
    let towerId: string, engineerId: string, myrId: string;
    [g, towerId] = put(g, "p1", tower, "battlefield");
    [g, engineerId] = put(g, "p1", engineer, "battlefield");
    [g, myrId] = put(g, "p1", myr, "hand");
    const next = act(g, "p1", { type: "castSpell", cardId: myrId });
    expect(next.cards[myrId]!.zone).toBe("stack");
    expect(next.cards[engineerId]!.tapped).toBe(true);
    expect(next.cards[towerId]!.tapped).toBeFalsy();
    const pool = next.players.p1!.manaPool;
    expect(Object.values(pool).reduce((a, b) => a + b, 0) + (next.players.p1!.restrictedMana?.length ?? 0)).toBe(0);
  });
});

// ——— Véhicules animés pour rien (partie fd23bfc6, Kotori) ———
import { chooseBotAction } from "../src/bot.js";
import { chooseEvaluatedAction } from "../src/ia/bot-evalue.js";
import { evaluatePosition } from "../src/ia/evaluation.js";
import kotoriOracle from "./kotori-oracle.json" with { type: "json" };

const plains = fakeCard("Plains", { typeLine: "Basic Land — Plains", oracleText: "({T}: Add {W}.)", manaCost: "", manaValue: 0 });
const colossus = fakeCard("Peacewalker Colossus", {
  typeLine: "Artifact — Vehicle",
  oracleText: "{1}{W}: Another target Vehicle you control becomes an artifact creature until end of turn.\nCrew 1",
  manaCost: "{2}{W}",
  manaValue: 3,
  power: "6",
  toughness: "6",
});
const mech = fakeCard("Surgehacker Mech", { typeLine: "Artifact — Vehicle", oracleText: "Menace\nCrew 4", manaCost: "{4}", manaValue: 4, power: "5", toughness: "5" });
const wall = fakeCard("Giant Wall", { typeLine: "Creature — Wall", oracleText: "Deathtouch", manaCost: "{3}", manaValue: 3, power: "3", toughness: "8" });
const pilot = fakeCard("Pilot", { typeLine: "Creature — Human Pilot", oracleText: "", manaCost: "{1}", manaValue: 1, power: "4", toughness: "1" });

/** p1 en première phase principale : quatre plaines, le Colossus et un Véhicule ; `foe` sur le champ de bataille de p2. */
function vehicles(foe?: CardData, mine?: CardData): { g: GameState; colossusId: string; mechId: string; mineId?: string } {
  let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
  for (let i = 0; i < 4; i++) [g] = put(g, "p1", plains, "battlefield");
  let colossusId: string, mechId: string;
  [g, colossusId] = put(g, "p1", colossus, "battlefield");
  [g, mechId] = put(g, "p1", mech, "battlefield");
  if (foe) [g] = put(g, "p2", foe, "battlefield");
  let mineId: string | undefined;
  if (mine) {
    [g, mineId] = put(g, "p1", mine, "battlefield");
    g.cards[mineId]!.summoningSick = true;
  }
  // Plus rien à lancer : la main de p1 ne compte pas dans ces décisions.
  g = structuredClone(g);
  g.players.p1!.zones.hand = [];
  g.players.p1!.zones.command = [];
  g.players.p1!.landsPlayed = 1;
  return { g, colossusId, mechId, mineId };
}
const animates = (a: GameAction | null) => a?.type === "activateAbility";

describe("Bot évalué : n'anime un Véhicule que s'il attaque", () => {
  it("un Véhicule animé ne vaut rien de plus à la fin du tour s'il n'a pas attaqué", () => {
    const { g, colossusId, mechId } = vehicles();
    let after = act(g, "p1", { type: "activateAbility", cardId: colossusId, index: 0, targets: [{ kind: "card", id: mechId }] });
    while (after.stack.length > 0) after = act(after, after.priority!.playerId, { type: "passPriority" });
    expect(after.cards[mechId]!.animated).toBeTruthy();
    expect(evaluatePosition(after, "p1")).toBeCloseTo(evaluatePosition(g, "p1"), 6);
  });

  it("face à un bloqueur qui le tuerait sans mourir, il garde son mana", { timeout: 30_000 }, () => {
    const { g } = vehicles(wall);
    expect(animates(chooseEvaluatedAction(g, "p1", { timeMs: 20_000, seed: 1 }))).toBe(false);
  });

  it("face à un adversaire sans bloqueur, il anime le Véhicule et attaque", { timeout: 30_000 }, () => {
    const { g, mechId } = vehicles();
    const action = chooseEvaluatedAction(g, "p1", { timeMs: 20_000, seed: 1 });
    expect(action).toMatchObject({ type: "activateAbility", targets: [{ kind: "card", id: mechId }] });
  });

  it("seconde phase principale : plus d'attaque à venir, il n'anime rien", { timeout: 30_000 }, () => {
    let { g } = vehicles();
    g = structuredClone(g);
    g.turn.step = "main2";
    expect(animates(chooseEvaluatedAction(g, "p1", { timeMs: 20_000, seed: 1 }))).toBe(false);
  });

  it("n'anime pas une seconde fois un Véhicule déjà animé", { timeout: 30_000 }, () => {
    const { g: g0, colossusId, mechId } = vehicles();
    let g = act(g0, "p1", { type: "activateAbility", cardId: colossusId, index: 0, targets: [{ kind: "card", id: mechId }] });
    while (g.stack.length > 0) g = act(g, g.priority!.playerId, { type: "passPriority" });
    const action = chooseEvaluatedAction(g, "p1", { timeMs: 20_000, seed: 1 });
    expect(action?.type === "activateAbility" && action.targets?.[0]?.kind === "card" && action.targets[0].id === mechId).toBe(false);
  });
});

describe("Bot simple : ne pilote un Véhicule que s'il attaque", () => {
  it("garde ses pilotes face à un bloqueur qui tuerait le Véhicule", () => {
    const { g } = vehicles(wall, pilot);
    expect(chooseBotAction(g, "p1")).toMatchObject({ type: "nextStep" });
  });

  it("pilote le Véhicule quand l'attaque est sans risque", () => {
    const { g, mineId } = vehicles(undefined, pilot);
    expect(chooseBotAction(g, "p1")).toMatchObject({ type: "activateAbility", crew: [mineId] });
  });
});

// ——— Kotori : le bonus va au Véhicule équipé, pas au plus ancien permanent (partie 677a42b1, tours 8 à 18) ———
describe("Bot : cible d'un bonus de mot-clé « artifact creature you control »", () => {
  const ORACLE = kotoriOracle as { name: string; typeLine: string; oracleText?: string; manaCost?: string; manaValue?: number; power?: string; toughness?: string; keywords?: string[] }[];
  /** Texte Oracle exact (`kotori-oracle.json` n'a pas la force des Véhicules : 3/3 pour le Smuggler's Copter). */
  const real = (name: string): CardData => {
    const c = ORACLE.find((d) => d.name === name)!;
    const pt = name === "Smuggler's Copter" ? { power: "3", toughness: "3" } : c.power ? { power: c.power, toughness: c.toughness } : {};
    return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText ?? "", manaCost: c.manaCost ?? "", manaValue: c.manaValue ?? 0, keywords: c.keywords ?? [], ...pt });
  };
  const kotoriCard = real("Kotori, Pilot Prodigy");
  const sculptor = real("Etherium Sculptor");
  const copter = real("Smuggler's Copter");

  function atCombat(): { g: GameState; copterId: string } {
    let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
    let kotoriId: string, copterId: string;
    [g] = put(g, "p1", sculptor, "battlefield");
    [g, kotoriId] = put(g, "p1", kotoriCard, "battlefield");
    [g, copterId] = put(g, "p1", copter, "battlefield");
    g = act(g, "p1", { type: "activateAbility", cardId: copterId, index: 0, crew: [kotoriId] });
    while (g.stack.length) g = act(g, g.priority!.playerId, { type: "passPriority" });
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    return { g, copterId };
  }

  it("bot simple : la créature-artefact la plus forte (le Véhicule équipé de 3 de force)", () => {
    const { g, copterId } = atCombat();
    expect(chooseBotAction(g, "p1")).toMatchObject({ type: "chooseTargets", targets: [{ kind: "card", id: copterId }] });
  });

  it("bot évalué : de même", { timeout: 30_000 }, () => {
    const { g, copterId } = atCombat();
    expect(chooseEvaluatedAction(g, "p1", { timeMs: 5_000, seed: 1 })).toMatchObject({ type: "chooseTargets", targets: [{ kind: "card", id: copterId }] });
  });
});

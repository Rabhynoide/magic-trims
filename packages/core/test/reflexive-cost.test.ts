import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { creatureStats } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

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

/** Une carte avec son texte Oracle exact (fichier des préconstruits) ; le coût de mana est celui de la carte imprimée. */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, ...extra });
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
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
/** Passe la priorité jusqu'à ce que la pile ne contienne plus que des capacités (le sort lui-même est résolu). */
function resolveSpell(g: GameState, spellId: string): GameState {
  for (let i = 0; i < 20 && g.cards[spellId]!.zone === "stack"; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
  return g;
}
/** Résout la pile en choisissant, quand une recherche le demande, le maximum de cartes proposées. */
function resolveWithChoices(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.stack.length > 0; i++) {
    const asking = Object.values(g.cards).find((c) => c.cardChoice);
    if (asking) {
      const choice = asking.cardChoice!;
      g = act(g, "p1", { type: "chooseCards", cardId: asking.instanceId, cardIds: choice.options.slice(0, choice.max) });
    } else g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const abilitiesOnStack = (g: GameState) => g.stack.filter((id) => g.cards[id]!.ability);


describe("Capacité réflexe après un coût (603.12)", () => {
  it("les terrains « sacrifice it. When you do, search… » sont entièrement gérés", () => {
    for (const name of ["Brokers Hideout", "Cabaretti Courtyard", "Maestros Theater", "Obscura Storefront", "Riveteers Overlook"]) {
      expect(cardSupport(real(name)), name).toMatchObject({ level: "full", unknown: [] });
    }
  });

  it("Brokers Hideout : se sacrifie, cherche un terrain de base engagé et fait gagner 1 PV", () => {
    let g = toMain(newTestGame(2));
    let hideout: string;
    [g, hideout] = inHand(g, "p1", real("Brokers Hideout"));
    const forest = g.players.p1!.zones.library[0]!;
    g.cardData[g.cards[forest]!.cardId] = { ...fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" }), id: g.cards[forest]!.cardId };
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "playLand", cardId: hideout });
    g = resolveWithChoices(g);
    expect(g.cards[hideout]!.zone).toBe("graveyard");
    expect(g.cards[forest]!.zone).toBe("battlefield");
    expect(g.cards[forest]!.tapped).toBe(true);
    expect(g.players.p1!.life).toBe(life + 1);
  });

  it("Heart-Piercer Manticore : le sacrifice fixe les dégâts de la capacité réflexe (puissance de la créature sacrifiée)", () => {
    let g = toMain(newTestGame(2));
    let victim: string;
    [g, victim] = put(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "3", toughness: "3", oracleText: "" }));
    let manticore: string;
    [g, manticore] = inHand(g, "p1", real("Heart-Piercer Manticore", { manaCost: "{0}", manaValue: 0 }));
    const opponentLife = g.players.p2!.life;
    g = act(g, "p1", { type: "castSpell", cardId: manticore });
    g = resolveSpell(g, manticore);
    // Le déclencheur d'arrivée demande si le contrôleur sacrifie.
    for (let i = 0; i < 4 && !abilitiesOnStack(g).some((id) => g.cards[id]!.ability?.awaitingDecision); i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    const trig = abilitiesOnStack(g).find((id) => g.cards[id]!.ability?.awaitingDecision)!;
    expect(trig).toBeDefined();
    g = act(g, "p1", { type: "decideOptional", cardId: trig, accept: true, choice: victim });
    // 603.12 : la capacité réflexe est sur la pile, ses cibles se choisissent maintenant.
    const reflex = abilitiesOnStack(g).find((id) => g.cards[id]!.ability?.reflexive)!;
    expect(reflex).toBeDefined();
    g = act(g, "p1", { type: "chooseTargets", cardId: reflex, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g, 6);
    expect(g.cards[victim]!.zone).toBe("graveyard");
    expect(g.players.p2!.life).toBe(opponentLife - 3);
  });

  it("Heart-Piercer Manticore : sans sacrifice (refus), aucune capacité réflexe", () => {
    let g = toMain(newTestGame(2));
    let victim: string;
    [g, victim] = put(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "3", toughness: "3", oracleText: "" }));
    let manticore: string;
    [g, manticore] = inHand(g, "p1", real("Heart-Piercer Manticore", { manaCost: "{0}", manaValue: 0 }));
    const opponentLife = g.players.p2!.life;
    g = act(g, "p1", { type: "castSpell", cardId: manticore });
    g = resolveSpell(g, manticore);
    for (let i = 0; i < 4 && !abilitiesOnStack(g).some((id) => g.cards[id]!.ability?.awaitingDecision); i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    const trig = abilitiesOnStack(g).find((id) => g.cards[id]!.ability?.awaitingDecision)!;
    g = act(g, "p1", { type: "decideOptional", cardId: trig, accept: false });
    g = resolveAll(g, 6);
    expect(g.cards[victim]!.zone).toBe("battlefield");
    expect(abilitiesOnStack(g).some((id) => g.cards[id]!.ability?.reflexive)).toBe(false);
    expect(g.players.p2!.life).toBe(opponentLife);
  });
});

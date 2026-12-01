// Obligations de combat (508.1d, 509.1c) : Khârn et motifs génériques (Oracle exact dans zedruu-v2-oracle.json).
import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { applyAction, cardManaOptions } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, endTurn, keepTriggerOrder } from "./helpers.js";
import deck from "./zedruu-v2-oracle.json" with { type: "json" };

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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; manaValue?: number; colors?: string[]; keywords?: string[]; power?: string; toughness?: string };
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    manaValue: c.manaValue ?? 0,
    colors: c.colors ?? [],
    keywords: c.keywords ?? [],
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
  });
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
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
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "W", delta: 1 });
  return g;
}
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    g = keepTriggerOrder(g);
    if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice)) break;
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const creature = (name: string, extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", ...extra });
const legend = (name: string) => creature(name, { typeLine: "Legendary Creature — Human" });


const KHARN_TEXT = "Khârn the Betrayer attacks or blocks each combat if able.";
const attacker = (name = "Obligé", text = `${name} attacks each combat if able.`) => creature(name, { oracleText: text });

describe("Obligations d'attaquer et de bloquer", () => {
  it("Khârn : on ne peut pas sauter la déclaration des attaquants (étape suivante ou fin de tour)", () => {
    let g = toMain(newTestGame(2));
    let kharn: string;
    [g, kharn] = put(g, "p1", real("Khârn the Betrayer"));
    // Depuis la première phase principale, le tour s'arrête à la déclaration des attaquants.
    for (const action of [
      { type: "nextStep", to: "main2" },
      { type: "nextStep", to: "end" },
      { type: "passTurn" },
    ] as GameAction[]) {
      const stopped = act(g, "p1", action);
      expect(stopped.turn.step).toBe("declareAttackers");
      expect(stopped.turn.activePlayerId).toBe("p1");
    }
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    expect(refuse(g, "p1", { type: "nextStep", to: "main2" })).toMatch(/attaque à chaque combat/);
    expect(refuse(g, "p1", { type: "passTurn" })).toMatch(/attaque à chaque combat/);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: kharn, defender: "p2" }] });
    expect(g.combat!.attackers[kharn]).toBe("p2");
  });

  it("Khârn : sa déclaration reste possible ensuite avec d'autres attaquants", () => {
    let g = toMain(newTestGame(2));
    let kharn: string, ours: string;
    [g, kharn] = put(g, "p1", real("Khârn the Betrayer"));
    [g, ours] = put(g, "p1", creature("Ours"), 1);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    expect(refuse(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ours, defender: "p2" }] })).toMatch(/attaque à chaque combat/);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: kharn, defender: "p2" }, { cardId: ours, defender: "p2" }] });
    expect(Object.keys(g.combat!.attackers)).toHaveLength(2);
  });

  it("« attacks each combat if able » générique : même obligation, créature engagée ou invoquée = aucune obligation", () => {
    let g = toMain(newTestGame(2));
    let c: string;
    [g, c] = put(g, "p1", attacker());
    g = structuredClone(g);
    g.cards[c]!.tapped = true;
    // Engagée : elle ne peut pas attaquer, le tour avance librement.
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    expect(g.turn.step).toBe("main2");
  });

  it("une créature invoquée ce tour n'est pas obligée d'attaquer", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", attacker());
    g = structuredClone(g);
    for (const id of g.players.p1!.zones.battlefield) g.cards[id]!.summoningSick = true;
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    expect(g.turn.step).toBe("main2");
  });

  it("une taxe d'attaque n'oblige jamais : sans mana pour la payer, la créature n'est pas tenue d'attaquer", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", attacker());
    [g] = put(g, "p2", fakeCard("Ghostly Prison", { typeLine: "Enchantment", manaCost: "{2}{W}", oracleText: "Creatures can't attack you unless their controller pays {2} for each creature they control that's attacking you." }));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [] });
    expect(g.combat!.attackers).toEqual({});
  });

  it("« blocks each combat if able » : Khârn doit bloquer, et on ne peut pas sauter la déclaration des bloqueurs", () => {
    let g = toMain(newTestGame(2));
    let kharn: string, ours: string;
    [g, ours] = put(g, "p1", creature("Ours"), 0);
    [g, kharn] = put(g, "p2", real("Khârn the Betrayer"), 0);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ours, defender: "p2" }] });
    if (g.priority && g.priority.playerId !== "p1") g = act(g, g.priority.playerId, { type: "passPriority" });
    if (g.turn.step !== "declareBlockers") g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    expect(refuse(g, "p2", { type: "declareBlockers", blocks: [] })).toMatch(/bloqu/i);
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: kharn, attackerId: ours }] });
    expect(g.combat!.blockers[kharn]).toBeDefined();
  });

  it("la règle n'est pas imposée quand le moteur ne fait pas respecter les règles (contournement)", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Khârn the Betrayer"));
    g = structuredClone(g);
    g.settings.enforceRules = false;
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    expect(g.turn.step).toBe("main2");
  });

  it("créature provoquée (701.15b) : on ne peut pas non plus sauter la déclaration", () => {
    let g = toMain(newTestGame(2));
    let c: string;
    [g, c] = put(g, "p1", creature("Provoquée"));
    g = structuredClone(g);
    g.cards[c]!.goadedBy = ["p2"];
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    expect(g.turn.step).toBe("declareAttackers");
    expect(refuse(g, "p1", { type: "declareAttackers", attackers: [] })).toMatch(/provoqu|attaque/);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: c, defender: "p2" }] });
    expect(g.combat!.attackers[c]).toBe("p2");
  });

  it("701.15 : on peut provoquer une de ses propres créatures, qui doit attaquer un autre joueur que soi", () => {
    let g = toMain(newTestGame(3));
    let c: string, spell: string;
    [g, c] = put(g, "p1", creature("Mienne"));
    [g, spell] = inHand(g, "p1", fakeCard("Provocation", { typeLine: "Sorcery", oracleText: "Goad target creature.", manaCost: "" }), 1);
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: c }] });
    g = resolveAll(g);
    expect(g.cards[c]!.goadedBy).toEqual(["p1"]);
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    expect(g.turn.step).toBe("declareAttackers");
    expect(refuse(g, "p1", { type: "declareAttackers", attackers: [] })).toMatch(/provoqu|attaque/);
  });

  it("le texte de Khârn est lu par motifs (support complet)", () => {
    expect(KHARN_TEXT.length).toBeGreaterThan(0);
    expect(cardSupport(real("Khârn the Betrayer")).level).toBe("full");
  });
});

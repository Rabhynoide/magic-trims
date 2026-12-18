import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import { doesntUntap } from "../src/statics.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, keepTriggerOrder } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

const waiting = (g: GameState) =>
  g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice || g.cards[id]!.scry);

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !waiting(g); i++) g = act(keepTriggerOrder(g), g.priority!.playerId, { type: "passPriority" });
  return g;
}

function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

const CARTES: Record<string, { typeLine: string; oracleText: string; manaCost?: string }> = {
  "Ginger, Queen of Sweets": { typeLine: "Legendary Creature — Human Peasant", oracleText: "When Ginger enters, you become the monarch.\nAt the beginning of each upkeep, if you're the monarch, create a Gingerbrute token.\n{2}, {T}, Sacrifice Ginger: You gain 6 life." },
  "Archivist of Gondor": { typeLine: "Creature — Human Advisor", oracleText: "At the beginning of the monarch's end step, that player draws a card." },
  "Knights of the Black Rose": { typeLine: "Creature — Human Knight", oracleText: "Whenever an opponent becomes the monarch, if you were the monarch as the turn began, that player loses 2 life and you gain 2 life." },
  "Custodi Lich": { typeLine: "Creature — Zombie Wizard", oracleText: "When Custodi Lich enters, you become the monarch.\nWhenever you become the monarch, target player sacrifices a creature of their choice." },
  "Loot Dispute": { typeLine: "Enchantment", oracleText: "Whenever you attack the player who has the initiative, create a Treasure token." },
  "Forth Eorlingas!": { typeLine: "Sorcery", oracleText: "Create X 2/2 red Human Knight creature tokens with trample and haste. Whenever one or more creatures you control deal combat damage to one or more players this turn, you become the monarch." },
  "Fall from Favor": { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nWhen this Aura enters, tap enchanted creature and you become the monarch.\nEnchanted creature doesn't untap during its controller's untap step unless that player is the monarch." },
  "Regal Sliver": { typeLine: "Creature — Sliver", oracleText: "Sliver creatures you control have \"When this creature enters, Slivers you control get +1/+1 until end of turn if you're the monarch. Otherwise, you become the monarch.\"" },
};
const carte = (name: string) => fakeCard(name, { typeLine: CARTES[name]!.typeLine, oracleText: CARTES[name]!.oracleText });

describe("Monarque : cartes restantes des préconstruits", () => {
  it("les cartes sont entièrement lues (Forth Eorlingas! : seule la phrase du monarque est vérifiée)", () => {
    for (const name of Object.keys(CARTES)) {
      const unknown = cardSupport(carte(name)).unknown;
      expect(unknown.filter((u) => /monarch|Gingerbrute|initiative|untap/i.test(u)), name).toEqual([]);
    }
    for (const name of ["Ginger, Queen of Sweets", "Archivist of Gondor", "Knights of the Black Rose", "Custodi Lich", "Loot Dispute", "Fall from Favor", "Regal Sliver"]) {
      expect(cardSupport(carte(name)), name).toEqual({ level: "full", unknown: [] });
    }
  });

  it("Knights of the Black Rose : un adversaire devient le monarque alors que vous l'étiez au début du tour", () => {
    let g = newTestGame(2);
    [g] = put(g, "p2", carte("Knights of the Black Rose"));
    g = act(g, "p1", { type: "setMonarch", playerId: "p2" });
    g.turn.monarchAtStart = "p2";
    g = act(g, "p1", { type: "setMonarch", playerId: "p1" });
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(38);
    expect(g.players.p2!.life).toBe(42);
  });

  it("Knights of the Black Rose : rien si vous n'étiez pas le monarque au début du tour", () => {
    let g = newTestGame(2);
    [g] = put(g, "p2", carte("Knights of the Black Rose"));
    g = act(g, "p1", { type: "setMonarch", playerId: "p2" });
    g = act(g, "p1", { type: "setMonarch", playerId: "p1" });
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(40);
    expect(g.players.p2!.life).toBe(40);
  });

  it("Archivist of Gondor : le monarque pioche une carte de plus à son étape de fin", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", carte("Archivist of Gondor"));
    g = act(g, "p1", { type: "setMonarch", playerId: "p1" });
    const before = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(before + 2);
  });

  it("Archivist of Gondor : rien à l'étape de fin d'un joueur qui n'est pas le monarque", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", carte("Archivist of Gondor"));
    g = act(g, "p1", { type: "setMonarch", playerId: "p2" });
    const before = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(before);
  });

  it("Loot Dispute : un Trésor quand on attaque le joueur qui a l'initiative", () => {
    let g = newTestGame(2);
    let b: string;
    [g] = put(g, "p1", carte("Loot Dispute"), 0);
    [g, b] = put(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }), 0);
    g.initiative = "p2";
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: b, defender: "p2" }] });
    g = resolveAll(g);
    const treasures = g.players.p1!.zones.battlefield.filter((id) => /Treasure/.test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? ""));
    expect(treasures).toHaveLength(1);
  });

  it("Loot Dispute : rien si le défenseur n'a pas l'initiative", () => {
    let g = newTestGame(2);
    let b: string;
    [g] = put(g, "p1", carte("Loot Dispute"), 0);
    [g, b] = put(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }), 0);
    g.initiative = "p1";
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: b, defender: "p2" }] });
    g = resolveAll(g);
    const treasures = g.players.p1!.zones.battlefield.filter((id) => /Treasure/.test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? ""));
    expect(treasures).toHaveLength(0);
  });

  it("Fall from Favor : la créature ne se dégage pas, sauf si son contrôleur est le monarque", () => {
    let g = newTestGame(2);
    let victim: string;
    let aura: string;
    [g, victim] = put(g, "p2", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }));
    [g, aura] = put(g, "p1", carte("Fall from Favor"));
    g = structuredClone(g);
    g.cards[aura]!.attachedTo = victim;
    expect(doesntUntap(g, g.cards[victim]!)).toBe(true);
    g.monarch = "p1";
    expect(doesntUntap(g, g.cards[victim]!)).toBe(true);
    g.monarch = "p2";
    expect(doesntUntap(g, g.cards[victim]!)).toBe(false);
  });

  it("Ginger : le jeton Gingerbrute est un Golem Nourriture 1/1 avec célérité", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", carte("Ginger, Queen of Sweets"));
    g = resolveAll(g);
    expect(g.monarch).toBe("p1");
    g = act(g, "p1", { type: "passTurn" });
    g = resolveAll(g);
    const jeton = Object.values(g.cards).find((c) => c.zone === "battlefield" && g.cardData[c.cardId]?.name === "Gingerbrute");
    expect(jeton).toBeDefined();
    expect(g.cardData[jeton!.cardId]!.typeLine).toMatch(/Food Golem/);
  });
});

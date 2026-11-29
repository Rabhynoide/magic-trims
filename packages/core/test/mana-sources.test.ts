import { describe, expect, it } from "vitest";
import { applyAction } from "../src/reducer.js";
import { suggestPayment } from "../src/reducer.js";
import type { GameAction } from "../src/actions.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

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
function put(g: GameState, playerId: string, card: CardData, to: "hand" | "battlefield", n: number): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  if (to === "battlefield") g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  return [g, id];
}

const forest = fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)", manaCost: "" });
const island = fakeCard("Island", { typeLine: "Basic Land — Island", oracleText: "({T}: Add {U}.)", manaCost: "" });
const bear = fakeCard("Grizzly Bears", { typeLine: "Creature — Bear", manaCost: "{1}{G}" });
const mind = fakeCard("Mind Stone", { typeLine: "Artifact", oracleText: "{T}: Add {C}.\n{1}, {T}, Sacrifice ~: Draw a card.", manaCost: "{2}" });

/** Deux forêts, une île, la pierre d'esprit : le moteur choisirait l'île ou la forêt au hasard du score. */
function setup(): { g: GameState; ids: Record<string, string>; bearId: string } {
  let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
  const ids: Record<string, string> = {};
  [g, ids.f1!] = put(g, "p1", forest, "battlefield", 0);
  [g, ids.f2!] = put(g, "p1", forest, "battlefield", 0);
  [g, ids.i1!] = put(g, "p1", island, "battlefield", 0);
  [g, ids.m1!] = put(g, "p1", mind, "battlefield", 0);
  let bearId: string;
  [g, bearId] = put(g, "p1", bear, "hand", 0);
  return { g, ids, bearId };
}

describe("Choix des sources de mana (601.2g-h)", () => {
  it("n'engage que les sources choisies par le joueur", () => {
    const { g, ids, bearId } = setup();
    const next = act(g, "p1", { type: "castSpell", cardId: bearId, payWith: [{ cardId: ids.f1! }, { cardId: ids.m1! }] });
    expect(next.cards[ids.f1!]!.tapped).toBe(true);
    expect(next.cards[ids.m1!]!.tapped).toBe(true);
    expect(next.cards[ids.f2!]!.tapped).toBeFalsy();
    expect(next.cards[ids.i1!]!.tapped).toBeFalsy();
    expect(next.cards[bearId]!.zone).toBe("stack");
  });

  it("ne complète pas un choix insuffisant", () => {
    const { g, ids, bearId } = setup();
    const err = refuse(g, "p1", { type: "castSpell", cardId: bearId, payWith: [{ cardId: ids.i1! }, { cardId: ids.m1! }] });
    expect(err).toMatch(/il manque/);
  });

  it("garde le surplus dans la réserve", () => {
    const { g, ids, bearId } = setup();
    const next = act(g, "p1", { type: "castSpell", cardId: bearId, payWith: [{ cardId: ids.f1! }, { cardId: ids.f2! }, { cardId: ids.i1! }] });
    expect(next.players.p1!.manaPool.G + next.players.p1!.manaPool.U).toBe(1);
  });

  it("refuse une source déjà engagée, adverse ou invalide", () => {
    const { g, ids, bearId } = setup();
    const tapped = act(g, "p1", { type: "tapForMana", cardId: ids.f1! });
    expect(refuse(tapped, "p1", { type: "castSpell", cardId: bearId, payWith: [{ cardId: ids.f1! }, { cardId: ids.f2! }] })).toMatch(/déjà engagé/);
    expect(refuse(g, "p1", { type: "castSpell", cardId: bearId, payWith: [{ cardId: ids.f1!, choice: 3 }] })).toMatch(/ne produit pas/);
    expect(refuse(g, "p1", { type: "castSpell", cardId: bearId, payWith: [{ cardId: g.players.p2!.zones.hand[0]! }] })).toMatch(/propres permanents/);
  });

  it("sans liste, le paiement reste automatique", () => {
    const { g, bearId } = setup();
    const next = act(g, "p1", { type: "castSpell", cardId: bearId });
    expect(next.cards[bearId]!.zone).toBe("stack");
  });

  it("propose un paiement automatique, sans toucher à l'état", () => {
    const { g, bearId } = setup();
    const before = JSON.stringify(g);
    const plan = suggestPayment(g, "p1", { type: "castSpell", cardId: bearId });
    expect(plan!.sources).toHaveLength(2);
    expect(plan!.cost).toBe("{1}{G}");
    expect(JSON.stringify(g)).toBe(before);
  });

  it("la proposition tient compte des réductions, du coût alternatif et de la réserve", () => {
    const { g, ids, bearId } = setup();
    // Jet Medallion : {1} de moins pour les sorts noirs ; ici un ours vert n'est pas réduit, un sort noir l'est.
    const medallion = fakeCard("Jet Medallion", { typeLine: "Artifact", oracleText: "Black spells you cast cost {1} less to cast.", manaCost: "{2}" });
    let g2: GameState, mid: string;
    [g2, mid] = put(g, "p1", medallion, "battlefield", 0);
    void mid;
    const black = fakeCard("Black Bear", { typeLine: "Creature — Bear", manaCost: "{1}{B}", colors: ["B"] });
    let spellId: string;
    [g2, spellId] = put(g2, "p1", black, "hand", 0);
    const swamp = fakeCard("Swamp", { typeLine: "Basic Land — Swamp", oracleText: "({T}: Add {B}.)", manaCost: "" });
    [g2] = put(g2, "p1", swamp, "battlefield", 1);
    const plan = suggestPayment(g2, "p1", { type: "castSpell", cardId: spellId });
    expect(plan!.cost).toBe("{B}");
    expect(plan!.sources).toHaveLength(1);
    // Réserve suffisante : rien à engager.
    const floating = act(g, "p1", { type: "tapForMana", cardId: ids.f1! });
    const floating2 = act(floating, "p1", { type: "tapForMana", cardId: ids.f2! });
    expect(suggestPayment(floating2, "p1", { type: "castSpell", cardId: bearId })!.sources).toHaveLength(0);
    // Mana insuffisant : pas de proposition.
    expect(suggestPayment(g, "p1", { type: "castSpell", cardId: bearId, alternative: true })).toBeNull();
  });

  it("une capacité activée accepte aussi le choix des sources", () => {
    const { g, ids } = setup();
    // Mind Stone : {1}, {T}, sacrifice : piocher. On paie {1} avec l'île, pas avec une forêt.
    const next = act(g, "p1", { type: "activateAbility", cardId: ids.m1!, index: 0, payWith: [{ cardId: ids.i1! }] });
    expect(next.cards[ids.i1!]!.tapped).toBe(true);
    expect(next.cards[ids.f1!]!.tapped).toBeFalsy();
  });
});

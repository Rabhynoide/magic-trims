import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { applyAction, type GameAction } from "./preparation.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function put(g: GameState, playerId: string, card: CardData, to: "battlefield" | "graveyard" = "battlefield"): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  g.cardData[card.id] = card;
  g.cards[id]!.cardId = card.id;
  return [act(g, playerId, { type: "moveCard", cardId: id, to, force: true }), id];
}

/** Résout la pile en acceptant les « you may ». */
function resolveAll(g: GameState): GameState {
  for (let i = 0; i < 30 && g.stack.length > 0; i++) {
    const top = g.cards[g.stack.at(-1)!]!;
    g = top.ability?.awaitingDecision ? act(g, top.controllerId, { type: "decideOptional", cardId: top.instanceId, accept: true }) : act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}

const fangs = () => fakeCard("Dragon Fangs", { typeLine: "Enchantment — Aura", manaCost: "{G}", colors: ["G"], oracleText: "Enchant creature\nEnchanted creature gets +1/+1 and has trample.\nWhen a creature with mana value 6 or greater enters, you may return this card from your graveyard to the battlefield attached to that creature." });
const sword = () => fakeCard("Sword of the Meek", { typeLine: "Artifact — Equipment", oracleText: "Equipped creature gets +1/+2.\nEquip {2}\nWhenever a 1/1 creature you control enters, you may return this card from your graveyard to the battlefield, then attach it to that creature." });
const creature = (name: string, manaValue: number, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Beast", power: "1", toughness: "1", manaValue, ...extra });
const main = () => act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });

describe("retour du cimetière attaché à la créature qui arrive (#52)", () => {
  it("les cartes sont entièrement gérées", () => {
    for (const c of [fangs(), sword()]) expect(cardSupport(c), c.name).toEqual({ level: "full", unknown: [] });
  });

  it("Dragon Fangs revient attachée à une créature de coût 6, pas à une petite", () => {
    let g = main();
    let aura: string, petite: string, grosse: string;
    [g, aura] = put(g, "p1", fangs(), "graveyard");
    [g, petite] = put(g, "p1", creature("Petite", 2));
    expect(g.stack).toHaveLength(0);
    [g, grosse] = put(g, "p1", creature("Grosse", 6));
    g = resolveAll(g);
    expect(g.cards[aura]!.zone).toBe("battlefield");
    expect(g.cards[aura]!.attachedTo).toBe(grosse);
    expect(petite).toBeDefined();
  });

  it("303.4i : protégée contre le vert, la créature ne la reçoit pas et l'Aura reste au cimetière", () => {
    let g = main();
    let aura: string;
    [g, aura] = put(g, "p1", fangs(), "graveyard");
    [g] = put(g, "p1", creature("Protégée", 6, { oracleText: "Protection from green", keywords: ["Protection"] }));
    g = resolveAll(g);
    expect(g.cards[aura]!.zone).toBe("graveyard");
  });

  it("Sword of the Meek revient et s'équipe sur la créature 1/1", () => {
    let g = main();
    let epee: string, c: string;
    [g, epee] = put(g, "p1", sword(), "graveyard");
    [g, c] = put(g, "p1", creature("Saproling", 1));
    g = resolveAll(g);
    expect(g.cards[epee]!.zone).toBe("battlefield");
    expect(g.cards[epee]!.attachedTo).toBe(c);
  });
});

// Bot (#1167, #1240) : sorts du cimetière, cibles « another » / contrôleurs différents, nom et type de créature.
import { describe, expect, it } from "vitest";
import { applyAction, type GameAction } from "./preparation.js";
import { testBotExtras } from "../src/index.js";
import { defaultNameType } from "../src/bot.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, action: GameAction): GameState {
  const r = applyAction(g, { actorId: "p1", action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function poser(g: GameState, rang: number, card: CardData, to: "battlefield" | "graveyard"): [GameState, string] {
  g = structuredClone(g);
  const id = g.players.p1!.zones.hand[rang]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return [act(g, { type: "moveCard", cardId: id, to, force: true }), id];
}

const swamp = fakeCard("Swamp", { typeLine: "Basic Land — Swamp", oracleText: "({T}: Add {B}.)", manaCost: "" });

describe("Bot de test : sorts du cimetière", () => {
  it.each([
    ["Haakon, Stromgald Scourge", "Legendary Creature — Zombie Knight", "{1}{B}{B}", "You may cast this card from your graveyard, but not from anywhere else."],
    ["Essai de rétrospective", "Sorcery", "{B}", "Draw a card.\nFlashback {1}{B}"],
  ])("propose %s depuis le cimetière", (name, typeLine, manaCost, oracleText) => {
    let g = act(newTestGame(3), { type: "nextStep", to: "main1" });
    for (let i = 0; i < 3; i++) [g] = poser(g, 0, swamp, "battlefield");
    let id: string;
    [g, id] = poser(g, 0, fakeCard(name, { typeLine, manaCost, oracleText }), "graveyard");
    expect(testBotExtras(g, "p1").spells.some((a) => a.type === "castSpell" && a.cardId === id)).toBe(true);
  });
});

describe("Bot : nom et type de créature", () => {
  it.each([
    ["Legendary Creature — Time Lord Doctor", "Time Lord"],
    ["Artifact Creature — Equipment Golem", "Golem"],
    ["Legendary Artifact — Vehicle", "Human"],
  ])("%s → %s", (typeLine, attendu) => {
    let g = newTestGame(3);
    let hote: string;
    [g, hote] = poser(g, 0, fakeCard("Hôte", { typeLine, manaCost: "{1}" }), "battlefield");
    let papier: string;
    [g, papier] = poser(g, 0, fakeCard("Psychic Paper", { typeLine: "Artifact — Equipment", manaCost: "{1}" }), "battlefield");
    g = structuredClone(g);
    g.cards[papier]!.attachedTo = hote;
    g.nameTypeChoice = { playerId: "p1", cardId: papier };
    expect(defaultNameType(g)).toMatchObject({ creatureType: attendu });
  });
});

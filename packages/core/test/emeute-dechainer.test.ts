import { describe, expect, it } from "vitest";
import { hasKeyword } from "../src/combat.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, resolveAll, toMain } from "./argentum-helpers.js";
import type { CardData, GameState } from "../src/types.js";

// Émeute (702.136a), déchaîner (702.98a) : le choix se fait quand le permanent arrive, quelle que soit la façon dont il arrive
// (ici remis en jeu depuis le cimetière). Cartes fictives (seul le mot-clé compte).

const RIOTER = fakeCard("Rioting Goblin", { typeLine: "Creature — Goblin", manaCost: "{1}{R}", manaValue: 2, colors: ["R"], power: "2", toughness: "2", oracleText: "Riot (This creature enters with your choice of a +1/+1 counter or haste.)" });
const UNLEASHED = fakeCard("Unleashed Brute", { typeLine: "Creature — Ogre", manaCost: "{1}{R}", manaValue: 2, colors: ["R"], power: "2", toughness: "2", oracleText: "Unleash (You may have this creature enter with a +1/+1 counter on it. It can't block as long as it has a +1/+1 counter on it.)" });
const RAISE = fakeCard("Raise", { typeLine: "Sorcery", manaCost: "{B}", manaValue: 1, colors: ["B"], oracleText: "Return target creature card from your graveyard to the battlefield." });

function reanimate(card: CardData, answer: "counter" | "none"): [GameState, string] {
  let g = toMain(newTestGame(2));
  let dead: string, spell: string;
  [g, dead] = inHand(g, "p1", card, 1);
  g = act(g, "p1", { type: "moveCard", cardId: dead, to: "graveyard", force: true });
  [g, spell] = inHand(g, "p1", RAISE, 0);
  g = act(mana(g, "p1", "B"), "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: dead }] });
  g = resolveAll(g);
  expect(g.replacementChoice?.playerId).toBe("p1");
  g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: answer }));
  return [g, dead];
}

describe("Émeute et déchaîner hors lancement", () => {
  it("émeute : réanimée, avec la célérité si le joueur le choisit", () => {
    const [g, id] = reanimate(RIOTER, "none");
    expect(g.cards[id]!.zone).toBe("battlefield");
    expect(g.cards[id]!.counters["+1/+1"] ?? 0).toBe(0);
    expect(hasKeyword(g, g.cards[id]!, "Haste")).toBe(true);
  });

  it("émeute : réanimée, avec un marqueur +1/+1 si le joueur le choisit", () => {
    const [g, id] = reanimate(RIOTER, "counter");
    expect(g.cards[id]!.counters["+1/+1"]).toBe(1);
  });

  it("déchaîner : réanimée, avec un marqueur +1/+1 si le joueur le choisit", () => {
    const [g, id] = reanimate(UNLEASHED, "counter");
    expect(g.cards[id]!.counters["+1/+1"]).toBe(1);
  });
});

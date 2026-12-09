import { describe, expect, it } from "vitest";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, put, toMain } from "./argentum-helpers.js";
import { applyAction } from "./preparation.js";
import { abilitiesOfCard } from "../src/triggers-acces.js";
import { chooseBotAction } from "../src/bot.js";

// #506 : une capacité de mana non lue (Oracle exact) ne passe pas par `activateAbility` (605.3b).
const cartes: [string, string, string][] = [
  ["Exotic Orchard", "Land", "{T}: Add one mana of any color that a land an opponent controls could produce."],
  ["Fellwar Stone", "Artifact", "{T}: Add one mana of any color that a land an opponent controls could produce."],
  ["Thriving Isle", "Land", "Thriving Isle enters tapped.\nAs Thriving Isle enters, choose a color other than blue.\n{T}: Add {U} or one mana of the chosen color."],
];

describe("capacités de mana non lues (#506)", () => {
  for (const [nom, type, oracle] of cartes) {
    it(`${nom} : reconnue comme capacité de mana, activateAbility refusé, le bot ne la propose pas`, () => {
      let g = toMain(newTestGame(2));
      let id: string;
      [g, id] = put(g, "p1", fakeCard(nom, { typeLine: type, oracleText: oracle }));
      const index = 0;
      expect(abilitiesOfCard(g, g.cards[id]!).activated[index]!.mana).toBe(true);
      const avant = g.cards[id]!.tapped;
      const r = applyAction(g, { actorId: "p1", action: { type: "activateAbility", cardId: id, index } });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/capacité de mana/);
      expect(r.ok ? undefined : g.cards[id]!.tapped).toBe(avant);
      const bot = chooseBotAction(g, "p1");
      expect(bot?.type === "activateAbility" && bot.cardId === id).toBe(false);
      void act;
    });
  }
});

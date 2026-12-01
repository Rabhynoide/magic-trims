import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, real, resolveAll, toMain } from "./argentum-helpers.js";

const coin = fakeCard("Pari", { typeLine: "Sorcery", manaCost: "{R}", manaValue: 1, oracleText: "Flip a coin. If you win the flip, draw two cards. If you lose the flip, you lose 3 life." });

/** Lance le sort de pile ou face avec une graine donnée ; renvoie l'état final. */
function flipWith(seed: number): GameState {
  let g = toMain(newTestGame(2));
  g.rngState = seed;
  let spell: string;
  [g, spell] = inHand(g, "p1", coin);
  g = mana(g, "p1", "R");
  return resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
}

describe("Lot 3 (argentum) : pile ou face et dés", () => {
  it("les cartes sont gérées", () => {
    expect(cardSupport(coin)).toEqual({ level: "full", unknown: [] });
    for (const name of ["Djinni Windseer", "Herald of Hadar", "Goblin Morningstar"]) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("pile ou face : seul l'effet du résultat a lieu", () => {
    const outcomes = new Set<string>();
    for (let seed = 1; seed < 40 && outcomes.size < 2; seed++) {
      const g = flipWith(seed);
      const won = g.log.some((l) => /tire à pile ou face et gagne/.test(l.message));
      const lost = g.log.some((l) => /tire à pile ou face et perd/.test(l.message));
      expect(won !== lost).toBe(true);
      if (won) {
        expect(g.players.p1!.life).toBe(40);
        outcomes.add("win");
      } else {
        expect(g.players.p1!.life).toBe(37);
        outcomes.add("lose");
      }
    }
    expect(outcomes.size).toBe(2);
  });

  it("dé : la ligne de la table qui correspond au jet s'applique (Herald of Hadar)", () => {
    let g = toMain(newTestGame(2));
    let herald: string;
    [g, herald] = put(g, "p1", real("Herald of Hadar"));
    g = mana(g, "p1", "BBBBBB");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: herald, index: 0 }));
    const roll = g.log.map((l) => /lance un d20 : (\d+)/.exec(l.message)).find(Boolean);
    expect(roll).toBeTruthy();
    const n = parseInt(roll![1]!, 10);
    expect(g.players.p2!.life).toBe(38);
    expect(g.players.p1!.life).toBe(n >= 10 ? 42 : 40);
  });
});

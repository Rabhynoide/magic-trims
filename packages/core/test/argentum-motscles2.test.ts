import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { creatureStats } from "../src/combat.js";
import type { GameState } from "../src/types.js";
import { newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, put, real, resolveAll, toMain } from "./argentum-helpers.js";

/** Alice attaque Bruno avec ces créatures ; les déclencheurs d'attaque sont résolus. */
function attack(g: GameState, ids: string[]): GameState {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender: "p2" })) });
  return resolveAll(g);
}

describe("Mots-clés de combat et d'évolution (lot 7 argentum)", () => {
  it("les cartes sont gérées", () => {
    for (const name of ["Goblin Wardriver", "Merciless Eternal", "Crocanura", "Apprentice Sharpshooter", "Grenzo's Cutthroat"]) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("Cri de guerre : les autres attaquants gagnent +1/+0", () => {
    let g = toMain(newTestGame(2));
    let goblin: string, bear: string;
    [g, goblin] = put(g, "p1", real("Goblin Wardriver"));
    [g, bear] = put(g, "p1", creature("Ours", 2, 2), 1);
    g = attack(g, [goblin, bear]);
    expect(creatureStats(g, g.cards[bear]!).power).toBe(3);
    expect(creatureStats(g, g.cards[goblin]!).power).toBe(2);
  });

  it("Affliction 2 : bloquée, le joueur défenseur perd 2 PV", () => {
    let g = toMain(newTestGame(2));
    let eternal: string, wall: string;
    [g, eternal] = put(g, "p1", real("Merciless Eternal"));
    [g, wall] = put(g, "p2", creature("Mur", 0, 5));
    g = attack(g, [eternal]);
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = resolveAll(act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: wall, attackerId: eternal }] }));
    expect(g.players.p2!.life).toBe(38);
  });

  it("Détrôner : un marqueur en attaquant le joueur qui a le plus de PV", () => {
    let g = toMain(newTestGame(2));
    let grenzo: string;
    [g, grenzo] = put(g, "p1", real("Grenzo's Cutthroat"));
    g.players.p2!.life = 41;
    g = attack(g, [grenzo]);
    expect(g.cards[grenzo]!.counters["+1/+1"]).toBe(1);
  });

  it("Évolution : seulement si la créature arrivée est plus grande", () => {
    let g = toMain(newTestGame(2));
    let croc: string, small: string, big: string;
    [g, croc] = put(g, "p1", real("Crocanura"));
    [g, small] = inHand(g, "p1", creature("Petit", 1, 1), 1);
    [g, big] = inHand(g, "p1", creature("Gros", 2, 2), 2);
    g = mana(g, "p1", "CCCC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: small }));
    expect(g.cards[croc]!.counters["+1/+1"] ?? 0).toBe(0);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: big }));
    expect(g.cards[croc]!.counters["+1/+1"]).toBe(1);
  });

  it("Entraînement : attaquer avec une créature plus forte donne un marqueur", () => {
    let g = toMain(newTestGame(2));
    let archer: string, bear: string;
    [g, archer] = put(g, "p1", real("Apprentice Sharpshooter"));
    [g, bear] = put(g, "p1", creature("Ours", 2, 2), 1);
    g = attack(g, [archer, bear]);
    expect(g.cards[archer]!.counters["+1/+1"]).toBe(1);
  });
});

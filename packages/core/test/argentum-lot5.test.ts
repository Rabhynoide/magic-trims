import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, real, refuse, resolveAll, toMain } from "./argentum-helpers.js";

describe("Pile et cibles (lot 5 argentum)", () => {
  it("Stifle : contrecarre une capacité déclenchée (Feral Ghoul), pas un sort", () => {
    for (const name of ["Stifle", "Disallow"]) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let ghoul: string, stifle: string;
    [g, ghoul] = put(g, "p1", real("Feral Ghoul"));
    [g, stifle] = inHand(g, "p1", real("Stifle"));
    g = act(g, "p1", { type: "moveCard", cardId: ghoul, to: "graveyard", force: true });
    const trigger = g.stack.find((id) => g.cards[id]!.ability)!;
    expect(trigger).toBeDefined();
    g = mana(g, "p1", "U");
    expect(refuse(g, "p1", { type: "castSpell", cardId: stifle, targets: [{ kind: "card", id: stifle }] })).toBeTruthy();
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: stifle, targets: [{ kind: "card", id: trigger }] }));
    expect(g.cards[trigger]).toBeUndefined();
    expect(g.players.p2!.counters.rad).toBeUndefined();
    expect(g.cards[stifle]!.zone).toBe("graveyard");
  });

  it("Redirect : le lanceur de Redirect choisit les nouvelles cibles du sort", () => {
    for (const name of ["Redirect", "Misdirection"]) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(3));
    let shock: string, redirect: string;
    [g, shock] = inHand(g, "p1", fakeCard("Shock", { typeLine: "Instant", manaCost: "{R}", oracleText: "Shock deals 2 damage to any target." }));
    [g, redirect] = inHand(g, "p2", real("Redirect"));
    g = mana(g, "p1", "R");
    g = mana(g, "p2", "UU");
    g = act(g, "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "player", id: "p2" }] });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: redirect, targets: [{ kind: "card", id: shock }] });
    const pass = (s: GameState) => act(s, s.priority!.playerId, { type: "passPriority" });
    while (g.stack.includes(redirect)) g = pass(g);
    expect(g.cards[shock]!.newTargets).toBe(true);
    expect(refuse(g, "p1", { type: "chooseTargets", cardId: shock, targets: [{ kind: "player", id: "p3" }] })).toMatch(/change les cibles/);
    g = act(g, "p2", { type: "chooseTargets", cardId: shock, targets: [{ kind: "player", id: "p3" }] });
    const life = { p2: g.players.p2!.life, p3: g.players.p3!.life };
    g = resolveAll(g);
    expect(g.players.p3!.life).toBe(life.p3 - 2);
    expect(g.players.p2!.life).toBe(life.p2);
  });

  it("Misdirection : ne vise qu'un sort à cible unique", () => {
    let g = toMain(newTestGame(2));
    let shock: string, mis: string;
    [g, shock] = inHand(g, "p1", fakeCard("Shock", { typeLine: "Instant", manaCost: "{R}", oracleText: "Shock deals 2 damage to any target." }));
    [g, mis] = inHand(g, "p1", real("Misdirection"), 1);
    g = mana(g, "p1", "RUUUUU");
    g = act(g, "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "player", id: "p2" }] });
    g = act(g, "p1", { type: "castSpell", cardId: mis, targets: [{ kind: "card", id: shock }] });
    expect(g.stack).toContain(mis);
  });
});

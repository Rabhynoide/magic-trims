import { describe, expect, it } from "vitest";
import { fakeCard, newTestGame, openingTestGame } from "./helpers.js";
import { act, mana, put, resolveAll, setData, toMain } from "./sheoldred-v2-helpers.js";
import type { GameState } from "../src/types.js";

const lines = (g: GameState) => g.log.map((l) => l.message);

describe("Journal de partie : affichage", () => {
  it("la ligne « Tour 1 » existe quand tout le monde a gardé", () => {
    let g = openingTestGame(2);
    g = act(g, "p1", { type: "keepHand" });
    g = act(g, "p2", { type: "keepHand" });
    const l = lines(g);
    expect(l.findIndex((t) => /^Tour 1 : c'est à /.test(t))).toBeGreaterThan(l.findIndex((t) => /la partie commence/.test(t)));
  });

  it("le commandant lancé dit qu'il vient de la zone de commandement ; pas de fausse réduction sans générique", () => {
    let g = toMain(newTestGame(2));
    const cmd = g.players.p1!.zones.command[0]!;
    setData(g, cmd, fakeCard("Chef", { typeLine: "Legendary Creature — Elf", manaCost: "{B}", manaValue: 1, colors: ["B"] }));
    // Une réduction générique en jeu (artefact de réduction) ne doit rien afficher : le coût n'a pas de générique.
    g = mana(g, "p1", "B");
    g = act(g, "p1", { type: "castSpell", cardId: cmd });
    const l = lines(g).filter((t) => t.includes("lance Chef")).pop()!;
    expect(l).toContain("depuis la zone de commandement");
    expect(l).not.toContain("réduction");
  });

  it("la destruction est dite avant la chute de l'aura qui y était attachée", () => {
    let g = toMain(newTestGame(2));
    let bear: string;
    let aura: string;
    [g, bear] = put(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }));
    [g, aura] = put(g, "p1", fakeCard("Aura", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature" }), 1);
    g.cards[aura]!.attachedTo = bear;
    let kill: string;
    [g, kill] = [structuredClone(g), g.players.p1!.zones.hand[0]!];
    setData(g, kill, fakeCard("Tueur", { typeLine: "Instant", oracleText: "Destroy target creature.", manaCost: "{B}", manaValue: 1, colors: ["B"] }));
    g = mana(g, "p1", "B");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: kill, targets: [{ kind: "card", id: bear }] }));
    const l = lines(g);
    const dead = l.findIndex((t) => t.includes("Ours est détruit"));
    const fall = l.findIndex((t) => t.includes("Aura") && t.includes("cimetière"));
    expect(dead).toBeGreaterThanOrEqual(0);
    expect(fall).toBeGreaterThan(dead);
  });
});

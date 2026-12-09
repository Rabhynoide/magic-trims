import { describe, expect, it } from "vitest";
import { cloneState, editCard } from "../src/etat-copie.js";
import { applyAction } from "../src/reducer.js";
import { newTestGame } from "./helpers.js";

describe("copie de l'état avant une action", () => {
  it("partage les données des cartes (gelées) et copie le reste", () => {
    const g = newTestGame(2);
    const copy = cloneState(g);
    const id = Object.keys(g.cardData)[0]!;
    expect(copy.cardData[id]).toBe(g.cardData[id]);
    expect(Object.isFrozen(g.cardData[id])).toBe(true);
    expect(() => {
      (copy.cardData[id] as { name: string }).name = "Autre";
    }).toThrow();
    // Remplacer une donnée dans la copie ne touche pas l'original.
    copy.cardData[id] = { ...copy.cardData[id]!, name: "Autre" };
    expect(g.cardData[id]!.name).not.toBe("Autre");
    // Le reste est copié en profondeur (les cartes à la première écriture, `editCard`), le journal aussi (en tant que liste).
    const card = Object.keys(g.cards)[0]!;
    editCard(copy, card).tapped = !g.cards[card]!.tapped;
    expect(copy.cards[card]!.tapped).not.toBe(g.cards[card]!.tapped);
    copy.log.push({ seq: 999, actorId: null, message: "x" });
    expect(g.log.length).toBe(copy.log.length - 1);
  });

  it("copie en profondeur les joueurs, garde l'ordre des clés et les clés de valeur undefined (#469)", () => {
    const g = newTestGame(2);
    (g as unknown as Record<string, unknown>).essai = undefined;
    const copy = cloneState(g);
    expect(Object.keys(copy)).toEqual([...Object.keys(g).filter((k) => k !== "cardData" && k !== "log"), "cardData", "log"]);
    expect("essai" in copy).toBe(true);
    expect(JSON.stringify(copy)).toBe(JSON.stringify(cloneState(copy)));
    const p = g.turnOrder[0]!;
    copy.players[p]!.zones.hand.push("x");
    copy.players[p]!.life -= 3;
    expect(g.players[p]!.zones.hand).not.toContain("x");
    expect(g.players[p]!.life).toBe(copy.players[p]!.life + 3);
    expect(copy.turn).not.toBe(g.turn);
    expect(copy.turn).toEqual(g.turn);
  });

  it("une action ne modifie pas l'état reçu", () => {
    const g = newTestGame(2);
    const before = JSON.stringify(g);
    const r = applyAction(g, { actorId: g.turn.activePlayerId, action: { type: "passTurn" } });
    expect(r.ok).toBe(true);
    expect(JSON.stringify(g)).toBe(before);
  });
});

import { describe, expect, it } from "vitest";
import { performRestart } from "../src/reducer-restart.js";
import { fakeCard, newTestGame } from "./helpers.js";

describe("Redémarrage de la partie (727.2, Karn Liberated)", () => {
  it("une copie et une Classe montée de niveau reviennent en bibliothèque sous leur carte imprimée", () => {
    const g = newTestGame(2);
    const [copie, classe] = g.players.p1!.zones.hand.slice(0, 2) as [string, string];
    const esika = fakeCard("Esika, God of the Tree", { typeLine: "Legendary Creature — God", oracleText: "" });
    // Spark Double qui copie Esika : l'instance a les données copiées, sa vraie carte est dans `copyBaseId`.
    const sparkId = g.cards[copie]!.cardId;
    g.cardData[`${sparkId}#copie:0`] = { ...esika, id: `${sparkId}#copie:0` };
    g.cards[copie]!.copyBaseId = sparkId;
    g.cards[copie]!.cardId = `${sparkId}#copie:0`;
    // Artist's Talent au niveau 3.
    const classId = g.cards[classe]!.cardId;
    g.cardData[`${classId}#niveau:3`] = { ...g.cardData[classId]!, id: `${classId}#niveau:3` };
    g.cards[classe]!.copyBaseId = classId;
    g.cards[classe]!.cardId = `${classId}#niveau:3`;
    g.restartPending = { controllerId: "p1", keep: [], putOnBattlefield: false };
    performRestart(g);
    const ids = g.players.p1!.zones.library.map((id) => g.cards[id]!.cardId);
    expect(ids).toContain(sparkId);
    expect(ids).toContain(classId);
    expect(ids.some((id) => id.includes("#"))).toBe(false);
  });
});

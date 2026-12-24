import { describe, expect, it } from "vitest";
import { chooseBotAction } from "../src/bot.js";
import { applyAction } from "../src/reducer.js";
import { performRestart } from "../src/reducer-restart.js";
import type { GameState } from "../src/types.js";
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

  describe("cartes laissées en exil (727.4)", () => {
    /** Deux créatures d'Alice, aux capacités d'arrivée différentes, laissées en exil par Karn ; la partie vient d'être recommencée. */
    function recommencee(): { g: GameState; ids: string[] } {
      const g = newTestGame(2);
      const ids = g.players.p1!.zones.hand.slice(0, 2);
      const textes = ["When this creature enters, you gain 3 life.", "When this creature enters, draw a card."];
      ids.forEach((id, i) => {
        const data = fakeCard(`Revenant ${i}`, { typeLine: "Creature — Spirit", oracleText: textes[i]!, power: "2", toughness: "2" });
        g.cardData[data.id] = data;
        g.cards[id]!.cardId = data.id;
        g.cards[id]!.zone = "exile";
      });
      g.players.p1!.zones.hand = g.players.p1!.zones.hand.filter((id) => !ids.includes(id));
      g.players.p1!.zones.exile.push(...ids);
      g.restartPending = { controllerId: "p1", keep: ids, putOnBattlefield: true };
      performRestart(g);
      return { g, ids };
    }
    const joue = (g: GameState, actorId: string, action: Parameters<typeof applyAction>[1]["action"]): GameState => {
      const r = applyAction(g, { actorId, action });
      if (!r.ok) throw new Error(r.error);
      return r.state;
    };

    it("elles arrivent après les mulligans, puis leurs capacités vont sur la pile et la partie continue", () => {
      let { g, ids } = recommencee();
      g = joue(g, "p1", { type: "keepHand" });
      expect(ids.map((id) => g.cards[id]!.zone)).toEqual(["exile", "exile"]);
      expect(g.triggerOrder).toBeUndefined();
      g = joue(g, "p2", { type: "keepHand" });
      expect(ids.map((id) => g.cards[id]!.zone)).toEqual(["battlefield", "battlefield"]);
      expect(ids.map((id) => !!g.cards[id]!.summoningSick)).toEqual([false, false]);
      expect(g.stack).toHaveLength(2);
      expect(g.triggerOrder?.[0]?.playerId).toBe("p1");
      const vie = g.players.p1!.life;
      const main = g.players.p1!.zones.hand.length;
      // Les bots vont au bout de la pile : la partie n'est plus bloquée.
      for (let i = 0; i < 20 && g.stack.length > 0; i++) {
        const id = g.turnOrder.find((x) => chooseBotAction(g, x))!;
        g = joue(g, id, chooseBotAction(g, id)!);
      }
      expect(g.stack).toHaveLength(0);
      expect(g.players.p1!.life).toBe(vie + 3);
      expect(g.players.p1!.zones.hand).toHaveLength(main + 1);
    });

    it("rien n'arrive si le joueur qui a recommencé la partie la quitte pendant les mulligans", () => {
      let { g, ids } = recommencee();
      g = joue(g, "p2", { type: "keepHand" });
      g = joue(g, "p1", { type: "concede" });
      expect(ids.some((id) => g.cards[id]?.zone === "battlefield")).toBe(false);
    });
  });
});

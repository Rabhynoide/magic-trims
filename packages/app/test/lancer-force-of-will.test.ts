import { describe, expect, it } from "vitest";
import { playItems } from "../src/renderer/src/menus/jouer";

/** Force of Will : « 1 PV et exiler une carte bleue » : le menu doit demander la carte à exiler (#1217). */
describe("menu de lancement de Force of Will", () => {
  it("propose le coût alternatif avec les PV et l'exil d'une carte bleue", () => {
    const data = {
      id: "fow", name: "Force of Will", typeLine: "Instant", manaCost: "{3}{U}{U}", cmc: 5, colors: ["U"],
      oracleText: "You may pay 1 life and exile a blue card from your hand rather than pay this spell's mana cost.\nCounter target spell.",
    };
    const card = { instanceId: "c1", cardId: "fow", ownerId: "me", controllerId: "me", zone: "hand", hidden: false, faceIndex: 0 };
    const zones = { battlefield: [], graveyard: [], exile: [], library: [], command: [] };
    const view = {
      viewerId: "me", turn: { number: 3 }, stack: [], planarDeck: [], plane: [], cardData: { fow: data },
      players: { me: { id: "me", zones: { ...zones, hand: [card] } }, foe: { id: "foe", zones: { ...zones, hand: [] } } },
      turnOrder: ["me", "foe"], teams: [],
    } as never;
    const labels = playItems(view, card as never).map((i) => i.label);
    expect(labels).toContain("Lancer Force of Will en payant 1 PV et en exilant une carte de ta main (coût alternatif)");
    expect(labels.some((l) => l.includes("en payant 1 PV (coût alternatif)"))).toBe(false);
  });
});

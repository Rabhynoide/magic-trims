import { describe, expect, it } from "vitest";
import { playItems } from "../src/renderer/src/menus/jouer";

/** Pourfendre (702.148) : le menu propose le coût normal et le coût alternatif, sans le texte entre crochets. */
describe("menu de lancement d'un sort avec pourfendre", () => {
  it("propose les deux coûts", () => {
    const data = {
      id: "fierce", name: "Fierce Retribution", typeLine: "Instant", manaCost: "{1}{W}", cmc: 2, colors: ["W"],
      oracleText: "Cleave {5}{W} (You may cast this spell for its cleave cost. If you do, remove the words in square brackets.)\nDestroy target [attacking] creature.",
    };
    const card = { instanceId: "c1", cardId: "fierce", ownerId: "me", controllerId: "me", zone: "hand", hidden: false, faceIndex: 0 };
    const zones = { battlefield: [], graveyard: [], exile: [], library: [], command: [] };
    const view = {
      viewerId: "me", turn: { number: 3 }, stack: [], planarDeck: [], plane: [], cardData: { fierce: data },
      players: { me: { id: "me", zones: { ...zones, hand: [card] } }, foe: { id: "foe", zones: { ...zones, hand: [] } } },
      turnOrder: ["me", "foe"], teams: [],
    } as never;
    const labels = playItems(view, card as never).map((i) => i.label);
    expect(labels).toContain("Lancer Fierce Retribution en pourfendant {5}{W} (sans le texte entre crochets)");
    expect(labels.some((l) => l.startsWith("Lancer Fierce Retribution") && !l.includes("pourfendant"))).toBe(true);
  });
});

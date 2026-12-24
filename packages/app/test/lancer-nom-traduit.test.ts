import { describe, expect, it, vi } from "vitest";
import { ui } from "../src/renderer/src/ui-store";
import { playItems } from "../src/renderer/src/menus/jouer";

/** Jet (Fling) : le texte Oracle cite « Fling » ; la lecture doit recevoir le nom anglais, pas « Jet » (bug #650). */
describe("lancer un sort dont le nom est traduit", () => {
  it("choisit sacrifice puis cible, malgré le nom français", async () => {
    const data = {
      id: "fling", name: "Fling", typeLine: "Instant", manaCost: "{1}{R}",
      oracleText: "As an additional cost to cast this spell, sacrifice a creature.\nFling deals damage equal to the sacrificed creature's power to any target.",
      localized: { name: "Jet" },
    };
    const card = { instanceId: "c1", cardId: "fling", ownerId: "me", controllerId: "me", zone: "hand", hidden: false, faceIndex: 0 };
    const view = {
      viewerId: "me", turn: { number: 3 }, stack: [], planarDeck: [], plane: [], cardData: { fling: data },
      players: { me: { id: "me", zones: { hand: [card], battlefield: [], graveyard: [], exile: [], library: [], command: [] } }, foe: { id: "foe", zones: { hand: [], battlefield: [], graveyard: [], exile: [], library: [], command: [] } } },
      turnOrder: ["me", "foe"], teams: [],
    } as never;
    const specs: string[][] = [];
    vi.spyOn(ui, "chooseTargets").mockImplementation(async (_s, _i, sp) => {
      specs.push(sp.map((x) => x.label));
      return [{ kind: "card", id: "x" }];
    });
    const item = playItems(view, card as never).find((i) => i.label.includes("Jet"));
    expect(item).toBeDefined();
    // Le choix du paiement (hors sujet ici) échoue avec ce décor minimal : seuls les choix avant lui comptent.
    await Promise.resolve(item!.onClick!()).catch(() => undefined);
    expect(specs.length).toBe(2);
    expect(specs[1]).toEqual(["n'importe quelle cible"]);
  });
});

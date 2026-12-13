import { describe, expect, it } from "vitest";
import { deckSourceOf, diffDecks, fetchDeckFromLink, isDiffEmpty } from "../src/index.js";
import { fakeCard } from "./helpers.js";

const deck = (cmd: string, cards: [string, number][]) => ({
  commanders: [fakeCard(cmd)],
  cards: cards.map(([n, q]) => ({ card: fakeCard(n), quantity: q })),
});

describe("lien de deck", () => {
  it("reconnaît les sites", () => {
    expect(deckSourceOf("https://archidekt.com/decks/123/mon-deck")).toEqual({ site: "archidekt", url: "https://archidekt.com/decks/123" });
    expect(deckSourceOf("https://deckstats.net/decks/45/678-nom/en")?.url).toBe("https://deckstats.net/decks/45/678/");
    expect(deckSourceOf("https://www.moxfield.com/decks/AbC_d")?.site).toBe("moxfield");
    expect(deckSourceOf("1 Sol Ring")).toBeNull();
  });
  it("Moxfield : pas de lecture automatique", async () => {
    await expect(fetchDeckFromLink({ site: "moxfield", url: "https://moxfield.com/decks/x" })).rejects.toThrow(/Copy for Moxfield/);
  });
  it("deckstats : lit l'export texte", async () => {
    let asked = "";
    const r = await fetchDeckFromLink(
      { site: "deckstats", url: "https://deckstats.net/decks/45/678/" },
      async (url) => ((asked = url), new Response("1 Sol Ring")),
    );
    expect(asked).toContain("export_txt=1");
    expect(r.text).toBe("1 Sol Ring");
    await expect(
      fetchDeckFromLink({ site: "deckstats", url: "https://deckstats.net/decks/45/678/" }, async () => new Response("<html>")),
    ).rejects.toThrow(/page/);
  });
});

describe("différences", () => {
  it("ajouts, retraits, quantités", () => {
    const d = diffDecks(
      deck("Atraxa", [["Sol Ring", 1], ["Forest", 10], ["Dark Ritual", 1]]),
      deck("Atraxa", [["Sol Ring", 1], ["Forest", 12], ["Arcane Signet", 1]]),
    );
    expect(d.added).toEqual([{ name: "Arcane Signet", quantity: 1 }]);
    expect(d.removed).toEqual([{ name: "Dark Ritual", quantity: 1 }]);
    expect(d.changed).toEqual([{ name: "Forest", from: 10, to: 12 }]);
    expect(isDiffEmpty(diffDecks(deck("A", []), deck("A", [])))).toBe(true);
  });
});

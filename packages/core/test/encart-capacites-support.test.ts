import { describe, expect, it } from "vitest";
import { abilityReport, cardSupport } from "../src/effects.js";
import type { CardData } from "../src/types.js";

declare global {
  interface ImportMeta {
    glob(motif: string, options: { eager: true; import: "default" }): Record<string, unknown>;
  }
}

/** Tous les fichiers Oracle de deck des tests (`<deck>-oracle.json`). */
const decks = import.meta.glob("./*-oracle.json", { eager: true, import: "default" }) as Record<string, CardData[]>;
const deck = (fichier: string): CardData[] => decks[fichier] ?? [];
const faces = (c: CardData) => (c.faces && c.faces.length > 1 ? c.faces.length : 1);

describe("encart des capacités cohérent avec le « 100 % » (cardSupport)", () => {
  it("Beseech the Mirror : Bargain est automatique, pas « à la main »", () => {
    const c = deck("./sheoldred-v2-oracle.json").find((x) => x.name === "Beseech the Mirror")!;
    expect(cardSupport(c).level).toBe("full");
    expect(abilityReport(c).map((i) => [i.title, i.text, i.status])[0]).toEqual(["Marchandage", "Bargain", "auto"]);
  });

  it("aucune carte « full » des decks de test ne montre une capacité à la main ou en partie", () => {
    expect(Object.keys(decks).length).toBeGreaterThan(10);
    for (const c of Object.values(decks).flatMap((d) => (Array.isArray(d) ? d : []))) {
      if (!c?.name || typeof c.oracleText !== "string") continue;
      if (cardSupport(c).level !== "full") continue;
      for (let f = 0; f < faces(c); f++) expect(abilityReport(c, f).filter((i) => i.status !== "auto").map((i) => `${c.name} : ${i.text}`)).toEqual([]);
    }
}, 60_000);

  it("mots-clés lus hors de la ligne seule : titre français et texte d'origine", () => {
    const vg = { name: "Void Grafter", typeLine: "Creature — Eldrazi Drone", oracleText: "Devoid\nFlash" } as CardData;
    expect(cardSupport(vg).level).toBe("full");
    expect(abilityReport(vg)[0]).toEqual({ title: "Dépourvu", text: "Devoid", status: "auto" });
    const lw = { name: "Lay Waste", typeLine: "Sorcery", oracleText: "Destroy target land.\nCycling {2}" } as CardData;
    expect(cardSupport(lw).level).toBe("full");
    expect(abilityReport(lw).map((i) => [i.title, i.status])).toEqual([["Effet du sort", "auto"], ["Recyclage", "auto"]]);
  });

  it("une face non gérée montre ce qui manque même si chaque ligne paraît lue", () => {
    const c = { name: "Test", typeLine: "Creature — Bear", oracleText: "Flying\nWhenever ~ frobnicates, glorp the zarf." } as CardData;
    expect(cardSupport(c).level).not.toBe("full");
    expect(abilityReport(c).some((i) => i.status !== "auto")).toBe(true);
  });
});

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Recap } from "../src/renderer/src/components/EndScreen";
import { localizeLogMessage } from "../src/renderer/src/cards";
import { session } from "../src/renderer/src/session";

/** Le moteur écrit les noms de cartes en anglais ; ce que lit le joueur suit la langue choisie. */
const view = { viewerId: "me", outcome: { winners: null, eliminated: {} }, cardData: { fling: { id: "fling", name: "Fling", typeLine: "Instant", localized: { name: "Jeter" } } } };

describe("noms de cartes traduits hors du journal", () => {
  it("refus d'une action", async () => {
    const s = session as unknown as { client: unknown; state: { toasts: { text: string }[] }; set(p: object): void };
    s.client = { act: async () => ({ ok: false, error: "Pas assez de mana pour lancer Fling : il manque {R}." }) };
    s.set({ view, spectator: false, toasts: [] });
    await session.act({ type: "passPriority" });
    expect(s.state.toasts.map((t) => t.text)).toEqual(["Pas assez de mana pour lancer Jeter : il manque {R}."]);
  });
  it("écran de fin : source de l'élimination et carte MVP", () => {
    const recap = { eliminations: [{ player: "Bruno", by: "Alice", source: "Fling", reason: "points de vie" }], damage: [], mvp: { card: "Fling", player: "Alice", amount: 9 } };
    const html = renderToStaticMarkup(createElement(Recap, { view, recap } as never));
    expect(html).toContain("(Jeter)");
    expect(html).toContain("<strong>Jeter</strong>");
    expect(html).not.toContain("Fling");
  });
  it("journal : capacité citée dont le texte contient un rappel entre parenthèses", () => {
    const satya = {
      id: "satya",
      name: "Satya, Aetherflux Genius",
      typeLine: "Legendary Creature — Human Artificer",
      oracleText: "Menace, haste\nWhenever Satya attacks, you get {E}{E} (two energy counters). Draw a card.",
      localized: { name: "Satya, génie du flux éthérique", oracleText: "Menace, célérité\nÀ chaque fois que Satya attaque, vous gagnez {E}{E} (deux marqueurs « énergie »). Piochez une carte." },
    };
    const v = { cardData: { satya } } as never;
    const attendu = "Capacité de Satya, génie du flux éthérique : « À chaque fois que Satya attaque, vous gagnez {E}{E}. Piochez une carte. ».";
    // Selon le déclencheur, le moteur garde ou non l'espace qui précédait le rappel.
    for (const espace of ["", " "]) expect(localizeLogMessage(v, `Capacité de Satya, Aetherflux Genius : « Whenever Satya attacks, you get {E}{E}${espace}. Draw a card. ».`)).toBe(attendu);
  });
});

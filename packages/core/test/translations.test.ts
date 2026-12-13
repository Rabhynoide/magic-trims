import { describe, expect, it } from "vitest";
import {
  chunkTranslations,
  cleanTranslations,
  TranslationPool,
  TRANSLATIONS_PER_MESSAGE,
  type SharedTranslations,
} from "../src/translations.js";

const image = (id: string) => ({
  small: `https://cards.scryfall.io/small/front/a/b/${id}.jpg?1700000000`,
  normal: `https://cards.scryfall.io/normal/front/a/b/${id}.jpg?1700000000`,
  large: `https://cards.scryfall.io/large/front/a/b/${id}.jpg?1700000000`,
});

describe("traductions partagées entre joueurs", () => {
  it("accepte les images des hébergeurs connus en https et refuse les autres", () => {
    const img = (u: string) => ({ small: u, normal: u, large: u });
    const carte = (u: string) => cleanTranslations("fr", { a: { lang: "fr", name: "A", image: img(u) } })!.cards.a;
    expect(carte("https://i.imgur.com/x.png")).toHaveProperty("image");
    expect(carte("https://cdn.discordapp.com/attachments/1/2/x.png?ex=3&is=4")).toHaveProperty("image");
    expect(carte("https://www.magic-ville.com/fr/scans/a/b.jpg")).toHaveProperty("image");
    expect(carte("https://smfcorp.net/cartes/a.png")).toHaveProperty("image");
    expect(carte("data:image/png;base64,iVBORw0KGgo=")).toHaveProperty("image");
    expect(carte("data:image/svg+xml;base64,PHN2Zz4=")).not.toHaveProperty("image");
    expect(carte("data:image/png;base64," + "A".repeat(400_001))).not.toHaveProperty("image");
    expect(carte("http://i.imgur.com/x.png")).not.toHaveProperty("image");
    expect(carte("https://exemple.org/x.png")).not.toHaveProperty("image");
  });

  it("garde une traduction bien formée, y compris les faces et l'absence de traduction", () => {
    const cards = {
      "abc-1": { lang: "fr", name: "Anneau solaire", typeLine: "Artefact", oracleText: "{T} : Ajoutez {C}{C}.", image: image("abc-1") },
      "abc-2": null,
      "abc-3": {
        lang: "fr",
        name: "Recto // Verso",
        faces: [
          { name: "Recto", oracleText: "Texte", image: image("abc-3") },
          { name: "Verso", typeLine: "Créature" },
        ],
      },
    };
    expect(cleanTranslations("fr", cards)).toEqual({ lang: "fr", cards });
  });

  it("écarte les entrées mal formées et les images hors de Scryfall", () => {
    const result = cleanTranslations("fr", {
      ok: { lang: "fr", name: "Nom", image: { small: "https://exemple.com/a.jpg", normal: "x", large: "y" }, extra: "ignoré" },
      autreLangue: { lang: "de", name: "Name" },
      sansNom: { lang: "fr" },
      "id avec espace": { lang: "fr", name: "Nom" },
      texteTropLong: { lang: "fr", name: "Nom", oracleText: "a".repeat(5000) },
    });
    expect(result).toEqual({ lang: "fr", cards: { ok: { lang: "fr", name: "Nom" }, texteTropLong: { lang: "fr", name: "Nom" } } });
  });

  it("refuse une langue inconnue ou un lot trop gros", () => {
    expect(cleanTranslations("français", {})).toBeNull();
    expect(cleanTranslations("fr", [])).toBeNull();
    const big = Object.fromEntries(Array.from({ length: TRANSLATIONS_PER_MESSAGE + 1 }, (_, i) => [`c${i}`, null]));
    expect(cleanTranslations("fr", big)).toBeNull();
  });

  it("découpe en lots", () => {
    const cards: SharedTranslations = Object.fromEntries(Array.from({ length: 120 }, (_, i) => [`c${i}`, null]));
    expect(chunkTranslations(cards).map((c) => Object.keys(c).length)).toEqual([50, 50, 20]);
    expect(chunkTranslations({})).toEqual([]);
  });

  it("la réserve ne renvoie que les nouveautés, et une traduction remplace « pas de traduction »", () => {
    const pool = new TranslationPool(3);
    const nom = { lang: "fr", name: "Nom" };
    expect(pool.add("fr", { a: null, b: nom })).toEqual({ a: null, b: nom });
    expect(pool.add("fr", { a: null, b: nom })).toEqual({});
    expect(pool.add("fr", { a: nom })).toEqual({ a: nom });
    expect(pool.add("fr", { a: null })).toEqual({});
    expect(pool.add("de", { a: null, b: null })).toEqual({ a: null });
    expect(pool.size).toBe(3);
    expect(pool.byLang()).toEqual(new Map([["fr", { a: nom, b: nom }], ["de", { a: null }]]));
  });
});

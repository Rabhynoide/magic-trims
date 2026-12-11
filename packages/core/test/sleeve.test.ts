import { describe, expect, it } from "vitest";
import { cleanSleeve, SLEEVE_MAX_LENGTH } from "../src/sleeve.js";

describe("sleeve", () => {
  it("accepte un motif prédéfini", () => {
    expect(cleanSleeve("bleu")).toBe("bleu");
  });
  it("accepte une petite image en data URL", () => {
    expect(cleanSleeve("data:image/jpeg;base64,AAAA")).toBe("data:image/jpeg;base64,AAAA");
  });
  it("refuse le reste : motif inconnu, URL distante, SVG, trop gros, pas du texte", () => {
    expect(cleanSleeve("inconnu")).toBeUndefined();
    expect(cleanSleeve("https://x/y.png")).toBeUndefined();
    expect(cleanSleeve("data:image/svg+xml;base64,AAAA")).toBeUndefined();
    expect(cleanSleeve(`data:image/png;base64,${"A".repeat(SLEEVE_MAX_LENGTH)}`)).toBeUndefined();
    expect(cleanSleeve(42)).toBeUndefined();
    expect(cleanSleeve(null)).toBeUndefined();
  });
});

import { describe, expect, it } from "vitest";
import { cleanSleeve, defaultSleeve, identitySleeve, SLEEVE_IDENTITIES, SLEEVE_MAX_LENGTH } from "../src/sleeve.js";
import type { CardData } from "../src/types.js";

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
  it("32 identités de couleur, lettres dans l'ordre WUBRG", () => {
    expect(SLEEVE_IDENTITIES).toHaveLength(32);
    expect(new Set(SLEEVE_IDENTITIES).size).toBe(32);
    expect(SLEEVE_IDENTITIES.slice(0, 6)).toEqual(["C", "W", "U", "B", "R", "G"]);
    expect(SLEEVE_IDENTITIES.at(-1)).toBe("WUBRG");
    for (const id of SLEEVE_IDENTITIES) expect(cleanSleeve(`couleurs-${id}`)).toBe(`couleurs-${id}`);
  });
  it("normalise l'ordre des couleurs ; sans couleur : incolore", () => {
    expect(identitySleeve(["G", "U", "w"])).toBe("couleurs-WUG");
    expect(identitySleeve("RBW")).toBe("couleurs-WBR");
    expect(identitySleeve([])).toBe("couleurs-C");
    expect(cleanSleeve("couleurs-UW")).toBeUndefined(); // ordre non normalisé
    expect(cleanSleeve("couleurs-")).toBeUndefined();
    expect(cleanSleeve("couleurs-X")).toBeUndefined();
  });
  it("sleeve par défaut : union des identités des commandants (partenaires)", () => {
    const cmd = (colorIdentity: string[]) => ({ colorIdentity }) as CardData;
    expect(defaultSleeve({ commanders: [cmd(["R"]), cmd(["W", "B"])] })).toBe("couleurs-WBR");
    expect(defaultSleeve({ commanders: [cmd([])] })).toBe("couleurs-C");
  });
});

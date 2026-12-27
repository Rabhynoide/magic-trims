import { describe, expect, it } from "vitest";
import { questionAbandon, questionQuitterPartie, questionQuitterSalon } from "../src/renderer/src/sortie";

describe("questions avant de quitter", () => {
  it("partie finie : rien à demander", () => {
    expect(questionQuitterPartie({ enLigne: true, campagne: true, finie: true })).toBeNull();
  });
  it("en ligne, la table reste ouverte : jamais « fermera la partie » ni de code", () => {
    const q = questionQuitterPartie({ enLigne: true, campagne: true })!;
    expect(q).toContain("Ta place est gardée");
    expect(q).toContain("aucune pièce");
    expect(questionQuitterPartie({ enLigne: true, campagne: false })).not.toContain("pièce");
    expect(questionQuitterSalon({ enLigne: true, hote: true })).toBeNull();
  });
  it("sur ce PC : partie sauvegardée, salon fermé", () => {
    expect(questionQuitterPartie({ enLigne: false, campagne: false })).toContain("reprendre");
    expect(questionQuitterSalon({ enLigne: false, hote: true })).toContain("fermera");
  });
  it("l'abandon en Campagne dit ce qu'il coûte", () => {
    expect(questionAbandon(true)).toContain("aucune pièce");
    expect(questionAbandon(false)).toBe("Abandonner la partie ?");
  });
});

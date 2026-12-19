import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MOTS_CLES_RAPPEL, rappelsMotsCles, type CardData } from "../src/index.js";

const carte = (oracleText: string, keywords: string[] = []) => ({ name: "Test", oracleText, keywords }) as unknown as CardData;

describe("rappel des mots-clés au survol", () => {
  it("chaque mot-clé vient du glossaire officiel (docs/cr)", () => {
    const glossaire = readFileSync(new URL("../../../docs/cr/glossaire.md", import.meta.url), "utf8").split("\n").map((l) => l.toLowerCase());
    for (const nom of Object.keys(MOTS_CLES_RAPPEL)) {
      expect(glossaire.some((l) => l === nom.toLowerCase() || l.startsWith(nom.toLowerCase() + ",")), nom).toBe(true);
    }
  });

  it("repère Ward et Myriad avec leur définition française", () => {
    const r = rappelsMotsCles(carte("Flying\nWard {2} (Whenever this becomes the target...)\nMyriad", ["Flying", "Ward", "Myriad"]));
    expect(r.map((x) => x.motCle).sort()).toEqual(["Flying", "Myriad", "Ward"]);
    expect(r.find((x) => x.motCle === "Ward")!.definition).toContain("contré");
  });

  it("ignore le texte de rappel et les mots collés à d'autres", () => {
    expect(rappelsMotsCles(carte("Target creature gains flying until end of turn. (It can't be blocked except by flyers.)"))).toEqual([]);
    expect(rappelsMotsCles(carte("Lifelinker"))).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { faceTexts, otherFaceIndex, type CardData } from "../src/index.js";

const base = { id: "x", oracleId: "x", name: "A // B", typeLine: "Creature", oracleText: "", manaCost: "" } as unknown as CardData;

describe("zoom : faces et textes", () => {
  it("donne l'autre face d'une carte double face, rien pour une carte simple", () => {
    const dfc = { ...base, faces: [{ name: "A", typeLine: "Creature", oracleText: "a", manaCost: "" }, { name: "B", typeLine: "Land", oracleText: "b", manaCost: "" }] } as CardData;
    expect(otherFaceIndex(dfc, 0)).toBe(1);
    expect(otherFaceIndex(dfc, 1)).toBe(0);
    expect(otherFaceIndex(base, 0)).toBeNull();
  });

  it("garde l'anglais seul quand l'impression traduite n'a pas de texte", () => {
    const d = { ...base, oracleText: "Flying", localized: { lang: "fr", name: "Vol" } } as CardData;
    expect(faceTexts(d, 0).translated).toBeNull();
    expect(faceTexts(d, 0).english.oracleText).toBe("Flying");
  });

  it("donne l'anglais et la traduction côte à côte", () => {
    const d = { ...base, oracleText: "Flying", localized: { lang: "fr", name: "Aigle", oracleText: "Vol" } } as CardData;
    const t = faceTexts(d, 0);
    expect(t.translated?.oracleText).toBe("Vol");
    expect(t.translated?.name).toBe("Aigle");
  });
});

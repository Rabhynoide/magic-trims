import { describe, expect, it } from "vitest";
import { cardSupport, parsePermanentAbilities, parseSpellEffects } from "../src/index.js";
import { rewriteLine, rewriteSentence, LINE_SYNONYMS, SENTENCE_SYNONYMS } from "../src/effects-synonyms.js";

// Un test par synonyme : l'exemple Oracle exact doit se lire (aucune phrase non reconnue) après réécriture.

describe("synonymes de ligne", () => {
  it("« enters or dies » : deux déclencheurs, un par évènement (603.2)", () => {
    const a = parsePermanentAbilities("When this creature enters or dies, surveil 1.", "Exemple", "Creature — Bird");
    expect(a.unknown).toEqual([]);
    expect(a.triggers).toHaveLength(2);
    expect(a.triggers.map((t) => t.condition.on).sort()).toEqual(["dies", "enters"]);
  });
  it("ne change pas une ligne déjà lue telle quelle", () => {
    const a = parsePermanentAbilities("Whenever this creature attacks or blocks, you gain 1 life.", "Exemple", "Creature — Bird");
    expect(a.unknown).toEqual([]);
    expect(a.triggers.length).toBeGreaterThan(0);
  });
  it("garde la ligne telle quelle si la réécriture ne se lit pas entière", () => {
    const line = "When this creature enters or dies, frobnicate the widget.";
    expect(parsePermanentAbilities(line, "Exemple", "Creature — Bird").unknown).toEqual([line]);
  });
  it("rewriteLine : une seule ligne quand rien ne s'applique", () => {
    expect(rewriteLine("Flying")).toEqual(["Flying"]);
  });
});

describe("synonymes de phrase", () => {
  const read = (text: string) => {
    const p = parseSpellEffects(text, "Exemple");
    return p.unknown.length === 0 && p.effects.length > 0;
  };
  it("« one or two » = « up to two »", () => {
    expect(read("Tap one or two target creatures.")).toBe(true);
  });
  it("« that card » = « it »", () => {
    expect(rewriteSentence("Return that card to its owner's hand.")).toBe("Return it to its owner's hand.");
  });
  it("« target X other than ~ » = « another target X »", () => {
    expect(rewriteSentence("You may exile target nonland permanent other than ~.")).toBe("You may exile another target nonland permanent.");
    expect(rewriteSentence("Exile up to one target creature other than ~.")).toBe("Exile up to one other target creature.");
  });
  it("une phrase sans synonyme n'est pas réécrite", () => {
    expect(rewriteSentence("Draw a card.")).toBeNull();
  });
  it("chaque synonyme a un exemple et une forme valide", () => {
    for (const s of [...LINE_SYNONYMS, ...SENTENCE_SYNONYMS]) {
      expect(s.id).toMatch(/^[a-z-]+$/);
      expect(s.example.length).toBeGreaterThan(10);
    }
  });
  it("l'exemple de chaque synonyme est lu entier (aucune phrase non reconnue)", () => {
    for (const s of [...LINE_SYNONYMS, ...SENTENCE_SYNONYMS]) {
      const text = s.example;
      const unknown = /^(?:When|Whenever|At|Enchanted|Equipped) /.test(text) || /^[^.]*: /.test(text)
        ? parsePermanentAbilities(text, "Exemple", "Enchantment").unknown
        : parseSpellEffects(text, "Exemple").unknown;
      expect(unknown, s.id).toEqual([]);
    }
  });
  it("niveau de support : une carte à deux évènements est « full »", () => {
    expect(cardSupport({ name: "Exemple", typeLine: "Creature — Bird", oracleText: "When this creature enters or dies, surveil 1." } as any).level).toBe("full");
  });
});

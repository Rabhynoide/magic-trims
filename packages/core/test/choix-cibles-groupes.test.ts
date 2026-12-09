import { describe, expect, it } from "vitest";
import { multiTargetSpecs, parseSpellEffects, targetGroup, type TargetSpec } from "../src/index.js";

const carte: TargetSpec = { label: "carte de ton cimetière à exiler", graveyard: { types: [], whose: "you" }, choice: true };

describe("choix groupé de plusieurs cibles dans une même fenêtre", () => {
  it("six cartes à exiler : un seul groupe de six, toutes obligatoires", () => {
    const specs = multiTargetSpecs(carte, 6, 6);
    expect(specs.every((s) => s.distinct && !s.upTo)).toBe(true);
    expect(targetGroup(specs, 0)).toEqual({ count: 6, min: 6 });
    // Après deux choix, le reste du groupe.
    expect(targetGroup(specs, 2)).toEqual({ count: 4, min: 4 });
  });

  it("fouille : de 0 à N cartes", () => {
    expect(targetGroup(multiTargetSpecs(carte, 0, 5), 0)).toEqual({ count: 5, min: 0 });
    expect(targetGroup(multiTargetSpecs(carte, 2, 5), 0)).toEqual({ count: 5, min: 2 });
  });

  it("« up to two target creature cards » (Oracle lu) : deux cibles différentes, facultatives", () => {
    const parsed = parseSpellEffects("Return up to two target creature cards from your graveyard to your hand.", "Test");
    expect(parsed.targets).toHaveLength(2);
    expect(targetGroup(parsed.targets, 0)).toEqual({ count: 2, min: 0 });
  });

  it("une seule cible, ou des cibles de mots « target » différents : pas de groupe", () => {
    expect(targetGroup([carte], 0)).toBeNull();
    expect(targetGroup(multiTargetSpecs(carte, 1, 1), 0)).toBeNull();
    const autre: TargetSpec = { label: "créature", permanent: { types: ["creature"], notTypes: [] } };
    expect(targetGroup([{ ...carte, distinct: true }, autre], 0)).toBeNull();
  });

  it("un groupe facultatif suivi d'une autre cible : choix un par un (les rangs suivants doivent rester en place)", () => {
    const autre: TargetSpec = { label: "créature", permanent: { types: ["creature"], notTypes: [] } };
    expect(targetGroup([...multiTargetSpecs(carte, 0, 3), autre], 0)).toBeNull();
    // Un groupe obligatoire peut être suivi d'autres cibles.
    expect(targetGroup([...multiTargetSpecs(carte, 3, 3), autre], 0)).toEqual({ count: 3, min: 3 });
  });
});

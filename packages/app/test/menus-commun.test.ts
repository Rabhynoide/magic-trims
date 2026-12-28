import { describe, expect, it } from "vitest";
import { costLabel, extraCostLabel, extraCostSpec, giftLabel } from "../src/renderer/src/menus/commun";

describe("menus/commun : libellés français", () => {
  it("giftLabel traduit les cadeaux connus et garde le reste", () => {
    expect(giftLabel("a card")).toBe("une carte");
    expect(giftLabel(" A Treasure ")).toBe("un Trésor");
    expect(giftLabel("an extra turn")).toBe("un tour supplémentaire");
    expect(giftLabel("something else")).toBe("something else");
  });

  it("extraCostLabel : PV et défausse", () => {
    expect(extraCostLabel({ kind: "payLife", amount: 3 } as never)).toBe("Payer 3 PV");
    expect(extraCostLabel({ kind: "discard", count: 1 } as never)).toBe("Défausser une carte");
    expect(extraCostLabel({ kind: "discard", count: 2, random: true } as never)).toBe("Défausser 2 cartes au hasard");
  });

  it("extraCostSpec : rien à choisir pour les PV ni la défausse au hasard", () => {
    expect(extraCostSpec({ kind: "payLife", amount: 2 } as never)).toBeNull();
    expect(extraCostSpec({ kind: "discard", count: 1, random: true } as never)).toBeNull();
    expect(extraCostSpec({ kind: "discard", count: 1 } as never)?.hand).toBe(true);
  });

  it("costLabel : coût composé, et « gratuit » sans coût", () => {
    expect(costLabel({ mana: "{2}{B}", tap: true, life: 1 } as never)).toBe("{2}{B}, engager, 1 PV");
    expect(costLabel({ mana: "", tap: false, life: 0, discardCards: 1, discardSameName: true } as never)).toBe("défausser une carte du même nom");
    expect(costLabel({ mana: "", tap: false, life: 0 } as never)).toBe("gratuit");
    expect(costLabel({ mana: "{B}{B}", tap: false, life: 0, lifeHalf: "up" } as never)).toBe("{B}{B}, la moitié de tes PV, arrondie au supérieur");
    expect(costLabel({ mana: "{U}", tap: false, life: 0, removeCountersAmong: { count: 2, filter: { types: [], notTypes: [] }, soi: true } } as never)).toBe("{U}, retirer 2 marqueurs");
    expect(costLabel({ mana: "", tap: false, life: 0, loyalty: -2 } as never)).toBe("−2 loyauté");
  });
});

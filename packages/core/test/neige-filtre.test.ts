import { describe, expect, it } from "vitest";
import { cardSupport, parsePermanentFilterText } from "../src/effects.js";
import { parsePermanentGroup } from "../src/statics-filtres.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, mana, put, refuse, toMain } from "./argentum-helpers.js";

// Supertype neige (205.4a) dans les filtres de permanents : « snow land », « snow permanents », « nonsnow creatures ».

const SUNSTONE = fakeCard("Sunstone", { typeLine: "Artifact", manaCost: "{3}", manaValue: 3, colors: [], oracleText: "{2}, Sacrifice a snow land: Prevent all combat damage that would be dealt this turn." });
const SNOW_FOREST = fakeCard("Snow-Covered Forest", { typeLine: "Basic Snow Land — Forest", manaCost: "", manaValue: 0, colors: [], oracleText: "({T}: Add {G}.)" });
const FOREST = fakeCard("Forest", { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0, colors: [], oracleText: "({T}: Add {G}.)" });

describe("Filtre neige", () => {
  it("lecture des filtres", () => {
    expect(parsePermanentFilterText("snow land")).toMatchObject({ types: ["land"], snow: true });
    expect(parsePermanentFilterText("nonsnow creature")).toMatchObject({ types: ["creature"], notTypes: ["snow"] });
    expect(parsePermanentGroup("snow permanents", "you")).toMatchObject({ snow: true });
    expect(parsePermanentGroup("nonsnow creatures", "any")).toMatchObject({ types: ["creature"], nonsnow: true });
  });

  it("Sunstone : gérée, sacrifie seulement un terrain neige", () => {
    expect(cardSupport(SUNSTONE)).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let sun: string, snow: string, forest: string;
    [g, sun] = put(g, "p1", SUNSTONE);
    [g, forest] = put(g, "p1", FOREST);
    [g, snow] = put(g, "p1", SNOW_FOREST);
    g = mana(g, "p1", "CC");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: sun, index: 0, sacrifice: forest })).toBeTruthy();
    g = act(g, "p1", { type: "activateAbility", cardId: sun, index: 0, sacrifice: snow });
    expect(g.cards[snow]!.zone).toBe("graveyard");
    expect(g.cards[forest]!.zone).toBe("battlefield");
  });
});

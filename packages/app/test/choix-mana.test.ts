import { describe, expect, it } from "vitest";
import { bilanDuChoix, choixInitiaux, sourcesChoisies } from "../src/renderer/src/choix-mana";
import type { ManaPick } from "../src/renderer/src/ui-store";

const pick: Pick<ManaPick, "sources" | "initial"> = {
  sources: [
    { cardId: "marais", name: "Marais", options: [{ mana: ["B"], source: { cardId: "marais", choice: 0 } }] },
    { cardId: "passage", name: "Rogue's Passage", options: [{ mana: ["C"], source: { cardId: "passage", choice: 0 } }] },
    { cardId: "signet", name: "Dimir Signet", options: [{ mana: ["U", "B"], cout: "{1}", source: { cardId: "signet", ability: 0, mana: ["U", "B"] } }] },
  ],
  initial: [{ cardId: "passage", choice: 0 }, { cardId: "signet", ability: 0, mana: ["U", "B"] }],
};

describe("fenêtre « Payer » avec un Signet", () => {
  it("la proposition inchangée repart telle quelle", () => {
    expect(choixInitiaux(pick)).toEqual({ passage: 0, signet: 0 });
    expect(sourcesChoisies(pick, choixInitiaux(pick))).toEqual(pick.initial);
  });
  it("un choix modifié met les sources ordinaires avant le Signet", () => {
    expect(sourcesChoisies(pick, { signet: 0, marais: 0 }).map((s) => s.cardId)).toEqual(["marais", "signet"]);
  });
  it("le bilan compte le mana qui paie le Signet", () => {
    expect(bilanDuChoix(pick, { signet: 0, marais: 0 })).toEqual({ produced: ["B", "U", "B"], aPayer: 1 });
  });
});

import { describe, expect, it } from "vitest";
import { abilityText } from "../src/renderer/src/cards";

/** La capacité d'un emblème sur la pile suit la langue du client (passage entre guillemets de la carte source). */
describe("texte d'une capacité d'emblème sur la pile", () => {
  const vraska = {
    id: "v", name: "Vraska", typeLine: "Planeswalker", manaCost: "",
    oracleText: '−9: You get an emblem with "Whenever a creature you control deals combat damage to a player, that player loses the game."',
    localized: { name: "Vraska", oracleText: "−9 : Vous obtenez un emblème avec « Chaque fois qu'une créature que vous contrôlez inflige des blessures de combat à un joueur, ce joueur perd la partie. »" },
  };
  const emblem = { id: "emblem-V-1", name: "Emblème de Vraska", typeLine: "Emblem", manaCost: "", oracleText: "Whenever a creature you control deals combat damage to a player, that player loses the game." };
  const view = { cardData: { v: vraska, "emblem-V-1": emblem } } as never;
  const card = { cardId: "emblem-V-1", faceIndex: 0, ability: { sourceName: "Emblème de Vraska", text: "Whenever a creature you control deals combat damage to a player, that player loses the game." } } as never;

  it("traduit le passage entre guillemets", () => {
    expect(abilityText(view, card)).toBe("Chaque fois qu'une créature que vous contrôlez inflige des blessures de combat à un joueur, ce joueur perd la partie.");
  });
});

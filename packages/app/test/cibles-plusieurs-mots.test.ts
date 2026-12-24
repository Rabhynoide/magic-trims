import { describe, expect, it } from "vitest";
import { expandTargetSpecs, parseSpellEffects } from "@magic-trims/core";
import { ui } from "../src/renderer/src/ui-store";

/** Cease : « up to two target cards … », puis « target player » : le premier groupe peut recevoir zéro, une ou deux cartes. */
describe("choix des cibles : un groupe suivi d'une autre cible", () => {
  const specs = expandTargetSpecs(parseSpellEffects("Exile up to two target cards from a single graveyard. Target player gains 2 life and draws a card.", "Cease").targets, 1, 9);
  const carte = (id: string) => ({ kind: "card" as const, id });
  const joueur = { kind: "player" as const, id: "me" };

  it("deux cartes, puis le joueur", async () => {
    const choix = ui.chooseTargets("Cease", "s", specs);
    ui.pickTargets([carte("a"), carte("b")], true);
    ui.pickTarget(joueur);
    expect(await choix).toEqual([carte("a"), { ...carte("b"), slot: 0 }, { ...joueur, slot: 1 }]);
  });
  it("une seule carte, puis le joueur", async () => {
    const choix = ui.chooseTargets("Cease", "s", specs);
    ui.pickTargets([carte("a")], true);
    ui.pickTarget(joueur);
    expect(await choix).toEqual([carte("a"), joueur]);
  });
  it("aucune carte : « Passer cette cible » mène au joueur", async () => {
    const choix = ui.chooseTargets("Cease", "s", specs);
    ui.skipTargets();
    ui.pickTarget(joueur);
    expect(await choix).toEqual([{ ...joueur, slot: 1 }]);
  });
});

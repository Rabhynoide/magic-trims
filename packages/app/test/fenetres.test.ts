import { expect, it } from "vitest";
import { empilerFenetre, fermerDessus } from "../src/renderer/src/components/useEchap";

it("Échap ferme seulement la fenêtre du dessus, puis celle d'en dessous", () => {
  const ferme: string[] = [];
  const retirer: Record<string, () => void> = {};
  for (const n of ["fiche", "ouverture"]) retirer[n] = empilerFenetre(() => (ferme.push(n), retirer[n]!()));
  expect(fermerDessus()).toBe(true);
  expect(ferme).toEqual(["ouverture"]);
  expect(fermerDessus()).toBe(true);
  expect(ferme).toEqual(["ouverture", "fiche"]);
  expect(fermerDessus()).toBe(false);
});

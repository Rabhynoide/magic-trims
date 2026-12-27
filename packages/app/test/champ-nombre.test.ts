import { expect, it } from "vitest";
import { lireNombre } from "../src/renderer/src/components/ChampNombre";

it("un champ vidé ou illisible garde l'ancienne valeur ; le reste est ramené entre les bornes", () => {
  expect(lireNombre("", 1, 999)).toBeNull();
  expect(lireNombre("abc", 1, 999)).toBeNull();
  expect(lireNombre("30", 1, 999)).toBe(30);
  expect(lireNombre("0", 1, 999)).toBe(1);
  expect(lireNombre("5000", 1, 999)).toBe(999);
  expect(lireNombre("12.4", 1, 999)).toBe(12);
});

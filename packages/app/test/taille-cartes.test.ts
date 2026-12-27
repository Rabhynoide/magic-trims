import { describe, expect, it } from "vitest";
import { largeurCartesAdversaire } from "../src/renderer/src/screens/table/taille-cartes";

const r = (count: number, tapped = 0) => ({ count, tapped });

describe("taille des cartes d'un adversaire", () => {
  it("une ligne par rangée tant que les cartes restent lisibles", () => {
    expect(largeurCartesAdversaire(600, 300, [r(5), r(0), r(6)])).toBe(95);
  });
  it("zone étroite et haute : les rangées se replient au lieu de rapetisser les cartes", () => {
    expect(largeurCartesAdversaire(200, 260, [r(5), r(0), r(6)])).toBe(40);
  });
  it("plus rien ne tient : la taille minimale, et la zone défile", () => {
    expect(largeurCartesAdversaire(110, 80, [r(9), r(3), r(12, 6)])).toBe(28);
  });
  it("champ vide : la plus grande taille", () => {
    expect(largeurCartesAdversaire(200, 200, [r(0), r(0), r(0)])).toBe(130);
  });
});

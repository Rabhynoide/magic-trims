import { expect, it } from "vitest";
import { texteErreur } from "../src/renderer/src/erreurs";

it("panne de réseau : dite en français, sans le jargon d'Electron", () => {
  expect(texteErreur(new Error("Error invoking remote method 'deck:import': TypeError: fetch failed"))).toBe("pas de réponse, vérifie ta connexion à Internet.");
});

it("autre erreur : seul son message est gardé", () => {
  expect(texteErreur(new Error("Error invoking remote method 'deck:import': Error: Ce deck Archidekt est privé."))).toBe("Ce deck Archidekt est privé.");
  expect(texteErreur(new Error("Scryfall (500) : panne"))).toBe("Scryfall (500) : panne");
  expect(texteErreur("simple texte")).toBe("simple texte");
});

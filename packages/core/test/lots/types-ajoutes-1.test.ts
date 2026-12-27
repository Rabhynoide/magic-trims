// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « types-ajoutes-1 » (cartes et lectures dans types-ajoutes-1.json).
import lot from "./types-ajoutes-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);

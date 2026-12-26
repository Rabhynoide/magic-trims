// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « any-number-4 » (cartes et lectures dans any-number-4.json).
import lot from "./any-number-4.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);

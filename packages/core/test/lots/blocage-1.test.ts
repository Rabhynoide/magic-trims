// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « blocage-1 » (cartes et lectures dans blocage-1.json).
import lot from "./blocage-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);

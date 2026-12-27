// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « deck-ashling-v2 » (cartes et lectures dans deck-ashling-v2.json).
import lot from "./deck-ashling-v2.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);

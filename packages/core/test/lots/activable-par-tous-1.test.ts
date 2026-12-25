// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « activable-par-tous-1 » (cartes et lectures dans activable-par-tous-1.json).
import lot from "./activable-par-tous-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);

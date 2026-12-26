// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « degats-lie-1 » (cartes et lectures dans degats-lie-1.json).
import lot from "./degats-lie-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);

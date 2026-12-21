// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « archenemy-8 » (cartes et lectures dans archenemy-8.json).
import lot from "./archenemy-8.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);

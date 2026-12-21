// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « archenemy-5 » (cartes et lectures dans archenemy-5.json).
import lot from "./archenemy-5.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);

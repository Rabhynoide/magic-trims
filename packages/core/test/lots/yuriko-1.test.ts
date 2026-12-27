// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « yuriko-1 » (cartes et lectures dans yuriko-1.json).
import lot from "./yuriko-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);

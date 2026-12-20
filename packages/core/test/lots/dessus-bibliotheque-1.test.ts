// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « dessus-bibliotheque-1 » (cartes et lectures dans dessus-bibliotheque-1.json).
import lot from "./dessus-bibliotheque-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);

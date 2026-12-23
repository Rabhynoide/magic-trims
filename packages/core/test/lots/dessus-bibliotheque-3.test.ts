// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « dessus-bibliotheque-3 » (cartes et lectures dans dessus-bibliotheque-3.json).
import lot from "./dessus-bibliotheque-3.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);

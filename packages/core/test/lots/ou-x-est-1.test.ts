// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « ou-x-est-1 » (cartes et lectures dans ou-x-est-1.json).
import lot from "./ou-x-est-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);

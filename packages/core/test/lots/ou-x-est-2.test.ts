// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « ou-x-est-2 » (cartes et lectures dans ou-x-est-2.json).
import lot from "./ou-x-est-2.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);

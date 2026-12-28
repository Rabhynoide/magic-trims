// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « copies-cartes-1 » (cartes et lectures dans copies-cartes-1.json).
import lot from "./copies-cartes-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
